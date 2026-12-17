import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  clearLocalAccountDataForSwitch,
  db,
  getOrCreateDeviceId,
  getSyncMetaValue,
  mergeEntryNotes,
  mergeTrackersForSyncOrImport,
  setSyncMetaValues,
  subscribeLocalMutations,
  SYNCABLE_PREFERENCE_KEYS,
  SYNC_META_LAST_ERROR,
  SYNC_META_LAST_SYNCED_AT,
  SYNC_META_OWNER_EMAIL,
  SYNC_META_OWNER_UID,
} from '../db/database';
import {
  HabitEntry,
  SyncBaselineRecord,
  SyncConflict,
  SyncEntityType,
  SyncQueueItem,
  SyncStatusSnapshot,
  SyncStatusState,
  SyncTombstone,
  Tracker,
} from '../types/etcha';
import { isValidDateKey, normalizeFrequencyType } from '../utils/habits';
import {
  firebaseAuth,
  firestoreDb,
  formatSyncErrorMessage,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';

export interface CloudSyncUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export interface CloudUserProfileDoc {
  ownerId: string;
  email: string | null;
  displayName: string | null;
  deviceId: string;
  lastSyncAt: number;
  appVersion: number;
}

export interface CloudTrackerRecord {
  docId: string;
  id: string;
  deleted: boolean;
  deletedAt: number | null;
  updatedAt: number;
  deviceId: string;
  tracker: Tracker | null;
}

export interface CloudEntryRecord {
  docId: string;
  key: string; // `${trackerId}__${dateString}`
  trackerId: string;
  dateString: string;
  deleted: boolean;
  deletedAt: number | null;
  updatedAt: number;
  deviceId: string;
  entry: HabitEntry | null;
}

export interface CloudPreferenceRecord {
  key: string;
  value: string;
  deleted: boolean;
  deletedAt: number | null;
  updatedAt: number;
  deviceId: string;
}

export interface CloudPullResult {
  profile: CloudUserProfileDoc | null;
  trackers: CloudTrackerRecord[];
  entries: CloudEntryRecord[];
  preferences: CloudPreferenceRecord[];
}

export interface CloudSyncTransport {
  ensureUserProfile(
    user: CloudSyncUser,
    profile: Omit<CloudUserProfileDoc, 'ownerId'>
  ): Promise<void>;
  pullAll(user: CloudSyncUser): Promise<CloudPullResult>;
  upsertTracker(
    user: CloudSyncUser,
    tracker: Tracker,
    updatedAt: number,
    deviceId: string,
    existsInCloud: boolean
  ): Promise<void>;
  deleteTracker(
    user: CloudSyncUser,
    trackerId: string,
    deletedAt: number,
    deviceId: string,
    existsInCloud: boolean
  ): Promise<void>;
  upsertEntry(
    user: CloudSyncUser,
    entry: HabitEntry,
    updatedAt: number,
    deviceId: string,
    existsInCloud: boolean
  ): Promise<void>;
  deleteEntry(
    user: CloudSyncUser,
    trackerId: string,
    dateString: string,
    deletedAt: number,
    deviceId: string,
    existsInCloud: boolean
  ): Promise<void>;
  upsertPreference(
    user: CloudSyncUser,
    key: string,
    value: string,
    updatedAt: number,
    deviceId: string,
    existsInCloud: boolean
  ): Promise<void>;
  subscribeToUserProfile?(
    user: CloudSyncUser,
    onRemoteChange: (profile: CloudUserProfileDoc | null) => void,
    onError: (err: unknown) => void
  ): () => void;
}

function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function toSafeFirestoreId(raw: string, prefix: string): string {
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) {
    return raw;
  }
  const cleanSlug = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 90) || prefix;
  return `${cleanSlug}_${fnv1aHash(raw)}`.slice(0, 128);
}

export function toSafeCloudTrackerDocId(trackerId: string): string {
  return toSafeFirestoreId(trackerId, 'habit');
}

export function toSafeCloudEntryDocId(trackerId: string, dateString: string): string {
  return toSafeFirestoreId(`${trackerId}__${dateString}`, 'entry');
}

function toSafeDeviceId(deviceId: string): string {
  return toSafeFirestoreId(deviceId || 'web_device', 'dev');
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8CodePointByteLength(cp: number): number {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

export function truncateUtf8Bytes(input: string, maxBytes: number): string {
  if (!input || maxBytes <= 0) return '';
  if (utf8Encoder && input.length * 4 <= maxBytes) {
    return input;
  }
  let bytes = 0;
  let endIdx = 0;
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i) ?? 0;
    const step = cp > 0xffff ? 2 : 1;
    const cpBytes = utf8CodePointByteLength(cp);
    if (bytes + cpBytes > maxBytes) {
      break;
    }
    bytes += cpBytes;
    i += step;
    endIdx = i;
  }
  return input.slice(0, endIdx);
}

export async function collectPaginatedDocs<TDoc>(
  fetchPage: (cursor: TDoc | null, pageSize: number) => Promise<TDoc[]>,
  pageSize: number,
  maxPages = 100
): Promise<TDoc[]> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const all: TDoc[] = [];
  let cursor: TDoc | null = null;
  for (let page = 0; page < maxPages; page++) {
    const batch = await fetchPage(cursor, safePageSize);
    if (batch.length === 0) break;
    all.push(...batch);
    if (batch.length < safePageSize) break;
    const nextCursor = batch[batch.length - 1];
    if (nextCursor === cursor) break;
    cursor = nextCursor;
  }
  return all;
}

export function sanitizeTrackerForCloud(tracker: Tracker, updatedAt: number, deviceId: string) {
  const pausedRanges = (tracker.pausedRanges ?? [])
    .filter((r) => isValidDateKey(r.start) && isValidDateKey(r.end))
    .slice(0, 500);
  const pausedDates = (tracker.pausedDates ?? [])
    .filter((d) => isValidDateKey(d))
    .slice(0, 1000);

  return {
    id: truncateUtf8Bytes(tracker.id, 128) || toSafeCloudTrackerDocId(tracker.id),
    title: truncateUtf8Bytes(tracker.title || 'Untitled Habit', 200) || 'Untitled Habit',
    icon: truncateUtf8Bytes(tracker.icon || '✨', 32) || '✨',
    sortOrder: Math.max(0, Math.min(100000, Math.floor(tracker.sortOrder || 0))),
    accentColor: tracker.accentColor ? truncateUtf8Bytes(tracker.accentColor, 32) : null,
    type:
      tracker.type === 'bad' || tracker.type === 'misc' || tracker.type === 'good'
        ? tracker.type
        : 'good',
    frequencyType: normalizeFrequencyType(tracker.frequencyType),
    targetDays:
      truncateUtf8Bytes(tracker.targetDays || 'MON,TUE,WED,THU,FRI,SAT,SUN', 64) ||
      'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: Math.max(1, Math.min(1000, Math.floor(tracker.targetCount || 1))),
    timeOfDay:
      tracker.timeOfDay === 'morning' ||
      tracker.timeOfDay === 'afternoon' ||
      tracker.timeOfDay === 'evening' ||
      tracker.timeOfDay === 'anytime'
        ? tracker.timeOfDay
        : 'anytime',
    weeklyTarget: Math.max(0, Math.min(7, Math.floor(tracker.weeklyTarget ?? 7))),
    isArchived: Boolean(tracker.isArchived),
    reminderEnabled: Boolean(tracker.reminderEnabled),
    reminderTime: truncateUtf8Bytes(tracker.reminderTime || '21:00', 16) || '21:00',
    pausedUntilDate:
      tracker.pausedUntilDate && isValidDateKey(tracker.pausedUntilDate)
        ? tracker.pausedUntilDate
        : null,
    pausedFromDate:
      tracker.pausedFromDate && isValidDateKey(tracker.pausedFromDate)
        ? tracker.pausedFromDate
        : null,
    pausedRanges,
    pausedDates,
    createdDate:
      tracker.createdDate && isValidDateKey(tracker.createdDate)
        ? tracker.createdDate
        : null,
    defaultFocusMinutes: Math.max(
      5,
      Math.min(180, Math.floor(tracker.defaultFocusMinutes || 25))
    ),
    deleted: false,
    deletedAt: null,
    updatedAt,
    deviceId: toSafeDeviceId(deviceId),
  };
}

function cloudDataToTracker(data: Record<string, unknown>, docId: string): Tracker {
  const pausedRanges = Array.isArray(data.pausedRanges)
    ? data.pausedRanges.filter(
        (r): r is { start: string; end: string } =>
          Boolean(
            r &&
              typeof r === 'object' &&
              isValidDateKey((r as { start?: string }).start) &&
              isValidDateKey((r as { end?: string }).end)
          )
      )
    : undefined;
  const pausedDates = Array.isArray(data.pausedDates)
    ? data.pausedDates.filter((d): d is string => typeof d === 'string' && isValidDateKey(d))
    : undefined;

  return {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    title: typeof data.title === 'string' ? data.title : 'Untitled Habit',
    icon: typeof data.icon === 'string' ? data.icon : '✨',
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    accentColor: typeof data.accentColor === 'string' ? data.accentColor : null,
    type:
      data.type === 'bad' || data.type === 'misc' || data.type === 'good'
        ? data.type
        : 'good',
    frequencyType: normalizeFrequencyType(String(data.frequencyType || 'daily')),
    targetDays:
      typeof data.targetDays === 'string'
        ? data.targetDays
        : 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: typeof data.targetCount === 'number' ? data.targetCount : 1,
    timeOfDay:
      data.timeOfDay === 'morning' ||
      data.timeOfDay === 'afternoon' ||
      data.timeOfDay === 'evening' ||
      data.timeOfDay === 'anytime'
        ? data.timeOfDay
        : 'anytime',
    weeklyTarget: typeof data.weeklyTarget === 'number' ? data.weeklyTarget : 7,
    isArchived: Boolean(data.isArchived),
    reminderEnabled: Boolean(data.reminderEnabled),
    reminderTime: typeof data.reminderTime === 'string' ? data.reminderTime : '21:00',
    pausedUntilDate:
      typeof data.pausedUntilDate === 'string' && isValidDateKey(data.pausedUntilDate)
        ? data.pausedUntilDate
        : null,
    ...(typeof data.pausedFromDate === 'string' && isValidDateKey(data.pausedFromDate)
      ? { pausedFromDate: data.pausedFromDate }
      : {}),
    ...(pausedRanges && pausedRanges.length > 0 ? { pausedRanges } : {}),
    ...(pausedDates && pausedDates.length > 0 ? { pausedDates } : {}),
    ...(typeof data.createdDate === 'string' && isValidDateKey(data.createdDate)
      ? { createdDate: data.createdDate }
      : {}),
    defaultFocusMinutes:
      typeof data.defaultFocusMinutes === 'number' ? data.defaultFocusMinutes : 25,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    deviceId: typeof data.deviceId === 'string' ? data.deviceId : undefined,
  };
}

export function createFirestoreSyncTransport(): CloudSyncTransport {
  return {
    async ensureUserProfile(user, profile) {
      const userPath = `users/${user.uid}`;
      const userRef = doc(firestoreDb, 'users', user.uid);
      try {
        const snap = await getDoc(userRef);
        const safeDevice = toSafeDeviceId(profile.deviceId);
        const safeEmail = profile.email ? truncateUtf8Bytes(profile.email, 320) : null;
        const safeDisplayName = profile.displayName
          ? truncateUtf8Bytes(profile.displayName, 120)
          : null;
        if (!snap.exists()) {
          await setDoc(userRef, {
            ownerId: user.uid,
            email: safeEmail,
            displayName: safeDisplayName,
            deviceId: safeDevice,
            lastSyncAt: profile.lastSyncAt,
            appVersion: 3,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            email: safeEmail,
            displayName: safeDisplayName,
            deviceId: safeDevice,
            lastSyncAt: profile.lastSyncAt,
            appVersion: 3,
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, userPath);
      }
    },

    async pullAll(user) {
      const uid = user.uid;
      let profile: CloudUserProfileDoc | null = null;
      const trackers: CloudTrackerRecord[] = [];
      const entries: CloudEntryRecord[] = [];
      const preferences: CloudPreferenceRecord[] = [];

      try {
        const profileSnap = await getDoc(doc(firestoreDb, 'users', uid));
        if (profileSnap.exists()) {
          const d = profileSnap.data();
          profile = {
            ownerId: String(d.ownerId || uid),
            email: typeof d.email === 'string' ? d.email : null,
            displayName: typeof d.displayName === 'string' ? d.displayName : null,
            deviceId: String(d.deviceId || ''),
            lastSyncAt: typeof d.lastSyncAt === 'number' ? d.lastSyncAt : 0,
            appVersion: typeof d.appVersion === 'number' ? d.appVersion : 3,
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }

      const fetchCollectionDocs = (subcollection: string, pageSize: number) =>
        collectPaginatedDocs<QueryDocumentSnapshot<DocumentData>>(
          async (cursor, size) => {
            const colRef = collection(firestoreDb, 'users', uid, subcollection);
            const q = cursor
              ? query(colRef, where('ownerId', '==', uid), startAfter(cursor), limit(size))
              : query(colRef, where('ownerId', '==', uid), limit(size));
            const snap = await getDocs(q);
            return snap.docs;
          },
          pageSize
        );

      try {
        const docs = await fetchCollectionDocs('trackers', 1000);
        for (const docSnap of docs) {
          const d = docSnap.data();
          const deleted = Boolean(d.deleted);
          const id = typeof d.id === 'string' && d.id ? d.id : docSnap.id;
          trackers.push({
            docId: docSnap.id,
            id,
            deleted,
            deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
            updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
            deviceId: typeof d.deviceId === 'string' ? d.deviceId : '',
            tracker: deleted ? null : cloudDataToTracker(d, docSnap.id),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/trackers`);
      }

      try {
        const docs = await fetchCollectionDocs('entries', 2000);
        for (const docSnap of docs) {
          const d = docSnap.data();
          const deleted = Boolean(d.deleted);
          const trackerId = typeof d.trackerId === 'string' ? d.trackerId : '';
          const dateString = typeof d.dateString === 'string' ? d.dateString : '';
          if (!trackerId || !isValidDateKey(dateString)) continue;
          const key = `${trackerId}__${dateString}`;
          entries.push({
            docId: docSnap.id,
            key,
            trackerId,
            dateString,
            deleted,
            deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
            updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
            deviceId: typeof d.deviceId === 'string' ? d.deviceId : '',
            entry: deleted
              ? null
              : {
                  trackerId,
                  dateString,
                  count: typeof d.count === 'number' ? d.count : 0,
                  timestamp:
                    typeof d.timestamp === 'number'
                      ? d.timestamp
                      : new Date(`${dateString}T12:00:00`).getTime(),
                  notes: typeof d.notes === 'string' ? d.notes : null,
                  updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
                  deviceId: typeof d.deviceId === 'string' ? d.deviceId : undefined,
                },
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/entries`);
      }

      try {
        const docs = await fetchCollectionDocs('preferences', 500);
        for (const docSnap of docs) {
          const d = docSnap.data();
          const key = typeof d.key === 'string' ? d.key : docSnap.id;
          preferences.push({
            key,
            value: typeof d.value === 'string' ? d.value : '',
            deleted: Boolean(d.deleted),
            deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
            updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
            deviceId: typeof d.deviceId === 'string' ? d.deviceId : '',
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/preferences`);
      }

      return { profile, trackers, entries, preferences };
    },

    async upsertTracker(user, tracker, updatedAt, deviceId, existsInCloud) {
      const docId = toSafeCloudTrackerDocId(tracker.id);
      const path = `users/${user.uid}/trackers/${docId}`;
      const docRef = doc(firestoreDb, 'users', user.uid, 'trackers', docId);
      const payload = sanitizeTrackerForCloud(tracker, updatedAt, deviceId);
      try {
        let shouldUpdate = existsInCloud;
        if (!shouldUpdate) {
          const existing = await getDoc(docRef);
          shouldUpdate = existing.exists();
        }
        if (shouldUpdate) {
          const { id: _id, ...updatePayload } = payload;
          await updateDoc(docRef, {
            ...updatePayload,
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            ...payload,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },

    async deleteTracker(user, trackerId, deletedAt, deviceId, existsInCloud) {
      const docId = toSafeCloudTrackerDocId(trackerId);
      const path = `users/${user.uid}/trackers/${docId}`;
      const docRef = doc(firestoreDb, 'users', user.uid, 'trackers', docId);
      const safeDevice = toSafeDeviceId(deviceId);
      try {
        let shouldUpdate = existsInCloud;
        if (!shouldUpdate) {
          const existing = await getDoc(docRef);
          shouldUpdate = existing.exists();
        }
        if (shouldUpdate) {
          await updateDoc(docRef, {
            deleted: true,
            deletedAt,
            updatedAt: deletedAt,
            deviceId: safeDevice,
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            id: truncateUtf8Bytes(trackerId, 128) || docId,
            title: 'Deleted Habit',
            icon: '🗑️',
            sortOrder: 0,
            accentColor: null,
            type: 'good',
            frequencyType: 'daily',
            targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
            targetCount: 1,
            timeOfDay: 'anytime',
            weeklyTarget: 7,
            isArchived: true,
            reminderEnabled: false,
            reminderTime: '21:00',
            pausedUntilDate: null,
            pausedFromDate: null,
            pausedRanges: [],
            pausedDates: [],
            createdDate: null,
            defaultFocusMinutes: 25,
            deleted: true,
            deletedAt,
            updatedAt: deletedAt,
            deviceId: safeDevice,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },

    async upsertEntry(user, entry, updatedAt, deviceId, existsInCloud) {
      const docId = toSafeCloudEntryDocId(entry.trackerId, entry.dateString);
      const path = `users/${user.uid}/entries/${docId}`;
      const docRef = doc(firestoreDb, 'users', user.uid, 'entries', docId);
      const safeDevice = toSafeDeviceId(deviceId);
      const notes =
        entry.notes !== null && entry.notes !== undefined
          ? truncateUtf8Bytes(entry.notes, 20000)
          : null;
      const count = Math.max(0, Math.min(10000, Math.floor(entry.count || 0)));
      const timestamp = Number.isFinite(entry.timestamp) ? entry.timestamp : updatedAt;
      try {
        let shouldUpdate = existsInCloud;
        if (!shouldUpdate) {
          const existing = await getDoc(docRef);
          shouldUpdate = existing.exists();
        }
        if (shouldUpdate) {
          await updateDoc(docRef, {
            count,
            timestamp,
            notes,
            deleted: false,
            deletedAt: null,
            updatedAt,
            deviceId: safeDevice,
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            trackerId:
              truncateUtf8Bytes(entry.trackerId, 128) ||
              toSafeCloudTrackerDocId(entry.trackerId),
            dateString: entry.dateString,
            count,
            timestamp,
            notes,
            deleted: false,
            deletedAt: null,
            updatedAt,
            deviceId: safeDevice,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },

    async deleteEntry(user, trackerId, dateString, deletedAt, deviceId, existsInCloud) {
      const docId = toSafeCloudEntryDocId(trackerId, dateString);
      const path = `users/${user.uid}/entries/${docId}`;
      const docRef = doc(firestoreDb, 'users', user.uid, 'entries', docId);
      const safeDevice = toSafeDeviceId(deviceId);
      try {
        let shouldUpdate = existsInCloud;
        if (!shouldUpdate) {
          const existing = await getDoc(docRef);
          shouldUpdate = existing.exists();
        }
        if (shouldUpdate) {
          await updateDoc(docRef, {
            count: 0,
            timestamp: deletedAt,
            notes: null,
            deleted: true,
            deletedAt,
            updatedAt: deletedAt,
            deviceId: safeDevice,
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            trackerId:
              truncateUtf8Bytes(trackerId, 128) || toSafeCloudTrackerDocId(trackerId),
            dateString,
            count: 0,
            timestamp: deletedAt,
            notes: null,
            deleted: true,
            deletedAt,
            updatedAt: deletedAt,
            deviceId: safeDevice,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },

    async upsertPreference(user, key, value, updatedAt, deviceId, existsInCloud) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key)) return;
      const path = `users/${user.uid}/preferences/${key}`;
      const docRef = doc(firestoreDb, 'users', user.uid, 'preferences', key);
      const safeDevice = toSafeDeviceId(deviceId);
      const safeVal = truncateUtf8Bytes(String(value ?? ''), 5000);
      try {
        let shouldUpdate = existsInCloud;
        if (!shouldUpdate) {
          const existing = await getDoc(docRef);
          shouldUpdate = existing.exists();
        }
        if (shouldUpdate) {
          await updateDoc(docRef, {
            value: safeVal,
            deleted: false,
            deletedAt: null,
            updatedAt,
            deviceId: safeDevice,
            serverUpdatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            key,
            value: safeVal,
            deleted: false,
            deletedAt: null,
            updatedAt,
            deviceId: safeDevice,
            createdAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    },

    subscribeToUserProfile(user, onRemoteChange, onError) {
      const userRef = doc(firestoreDb, 'users', user.uid);
      return onSnapshot(
        userRef,
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          if (!snap.exists()) {
            onRemoteChange(null);
            return;
          }
          const d = snap.data();
          onRemoteChange({
            ownerId: String(d.ownerId || user.uid),
            email: typeof d.email === 'string' ? d.email : null,
            displayName: typeof d.displayName === 'string' ? d.displayName : null,
            deviceId: String(d.deviceId || ''),
            lastSyncAt: typeof d.lastSyncAt === 'number' ? d.lastSyncAt : 0,
            appVersion: typeof d.appVersion === 'number' ? d.appVersion : 3,
          });
        },
        (err) => {
          onError(err);
        }
      );
    },
  };
}

function stableTrackerScalarSnapshot(t: Tracker) {
  return {
    id: t.id,
    title: t.title,
    icon: t.icon,
    sortOrder: t.sortOrder,
    accentColor: t.accentColor ?? null,
    type: t.type,
    frequencyType: t.frequencyType,
    targetDays: t.targetDays,
    targetCount: t.targetCount,
    timeOfDay: t.timeOfDay,
    weeklyTarget: t.weeklyTarget,
    isArchived: t.isArchived,
    reminderEnabled: t.reminderEnabled,
    reminderTime: t.reminderTime,
    pausedUntilDate: t.pausedUntilDate ?? null,
    pausedFromDate: t.pausedFromDate ?? null,
    pausedRanges: t.pausedRanges ?? [],
    pausedDates: t.pausedDates ?? [],
    createdDate: t.createdDate ?? null,
    defaultFocusMinutes: t.defaultFocusMinutes,
  };
}

function areTrackersSemanticallyEqual(a: Tracker, b: Tracker): boolean {
  return (
    JSON.stringify(stableTrackerScalarSnapshot(a)) ===
    JSON.stringify(stableTrackerScalarSnapshot(b))
  );
}

const TRACKER_SCALAR_FIELDS: (keyof Tracker)[] = [
  'title',
  'icon',
  'sortOrder',
  'accentColor',
  'type',
  'frequencyType',
  'targetDays',
  'targetCount',
  'timeOfDay',
  'weeklyTarget',
  'isArchived',
  'reminderEnabled',
  'reminderTime',
  'pausedUntilDate',
  'pausedFromDate',
  'defaultFocusMinutes',
];

function tryThreeWayMergeTrackers(
  baseline: Tracker | null,
  local: Tracker,
  remote: Tracker
): Tracker | null {
  if (areTrackersSemanticallyEqual(local, remote)) {
    return mergeTrackersForSyncOrImport(local, remote);
  }
  if (!baseline) {
    return null;
  }

  const baseNorm = stableTrackerScalarSnapshot(baseline);
  const localNorm = stableTrackerScalarSnapshot(local);
  const remoteNorm = stableTrackerScalarSnapshot(remote);

  const mergedScalars: Record<string, unknown> = { ...baseNorm };
  for (const field of TRACKER_SCALAR_FIELDS) {
    const bv = baseNorm[field as keyof typeof baseNorm];
    const lv = localNorm[field as keyof typeof localNorm];
    const rv = remoteNorm[field as keyof typeof remoteNorm];
    const localChanged = JSON.stringify(bv) !== JSON.stringify(lv);
    const remoteChanged = JSON.stringify(bv) !== JSON.stringify(rv);
    if (localChanged && remoteChanged && JSON.stringify(lv) !== JSON.stringify(rv)) {
      return null; // true scalar conflict
    }
    if (localChanged) mergedScalars[field] = lv;
    else if (remoteChanged) mergedScalars[field] = rv;
  }

  const combined = mergeTrackersForSyncOrImport(local, remote);
  return {
    ...combined,
    ...(mergedScalars as Partial<Tracker>),
    createdDate: combined.createdDate,
    pausedRanges: combined.pausedRanges,
    pausedDates: combined.pausedDates,
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0, Date.now()),
  };
}

function areEntriesSemanticallyEqual(a: HabitEntry, b: HabitEntry): boolean {
  return (
    a.trackerId === b.trackerId &&
    a.dateString === b.dateString &&
    a.count === b.count &&
    (a.notes ?? null) === (b.notes ?? null)
  );
}

function tryThreeWayMergeEntries(
  baseline: HabitEntry | null,
  local: HabitEntry,
  remote: HabitEntry
): HabitEntry | null {
  if (areEntriesSemanticallyEqual(local, remote)) {
    return {
      ...local,
      timestamp: Math.max(local.timestamp, remote.timestamp),
      updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0),
    };
  }
  if (!baseline) {
    return null;
  }

  const localCountChanged = local.count !== baseline.count;
  const remoteCountChanged = remote.count !== baseline.count;
  const localNotesChanged = (local.notes ?? null) !== (baseline.notes ?? null);
  const remoteNotesChanged = (remote.notes ?? null) !== (baseline.notes ?? null);

  if (localCountChanged && remoteCountChanged && local.count !== remote.count) {
    return null;
  }
  if (
    localNotesChanged &&
    remoteNotesChanged &&
    (local.notes ?? null) !== (remote.notes ?? null)
  ) {
    return null;
  }

  return {
    ...local,
    count: localCountChanged
      ? local.count
      : remoteCountChanged
      ? remote.count
      : local.count,
    notes: localNotesChanged
      ? local.notes ?? null
      : remoteNotesChanged
      ? remote.notes ?? null
      : local.notes ?? null,
    timestamp: Math.max(local.timestamp, remote.timestamp),
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0, Date.now()),
  };
}

function keyStr(type: SyncEntityType, id: string): string {
  return `${type}:${id}`;
}

function computeBackoffMs(retryCount: number): number {
  const clamped = Math.max(1, Math.min(8, retryCount));
  return Math.min(5 * 60_000, 1500 * Math.pow(2, clamped - 1));
}

export interface CloudSyncManagerOptions {
  transport: CloudSyncTransport;
  autoConnectAuth?: boolean;
  onDataApplied?: () => void | Promise<void>;
  getOnlineStatus?: () => boolean;
}

export function createCloudSyncManager(options: CloudSyncManagerOptions) {
  const { transport, onDataApplied } = options;
  const getOnlineStatus =
    options.getOnlineStatus ??
    (() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  let currentUser: CloudSyncUser | null = null;
  let isOnline = getOnlineStatus();
  let isSyncing = false;
  let lastError: string | null = null;
  let lastSyncedAt: number | null = null;
  let pendingCount = 0;
  let conflictCount = 0;
  let accountMismatch: SyncStatusSnapshot['accountMismatch'] = null;
  let inFlightSync: Promise<SyncStatusSnapshot> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubSnapshot: (() => void) | null = null;
  let unsubMutations: (() => void) | null = null;
  let unsubAuth: (() => void) | null = null;
  let started = false;

  const listeners = new Set<(snap: SyncStatusSnapshot) => void>();

  function deriveState(): SyncStatusState {
    if (accountMismatch) return 'account_mismatch';
    if (!currentUser) return 'signed_out';
    if (conflictCount > 0) return 'conflict';
    if (isSyncing) return 'syncing';
    if (!isOnline) return pendingCount > 0 ? 'offline_queued' : 'idle';
    if (lastError) return 'error';
    if (pendingCount > 0) return 'idle';
    return 'synced';
  }

  function getSnapshot(): SyncStatusSnapshot {
    return {
      state: deriveState(),
      uid: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      displayName: currentUser?.displayName ?? null,
      isOnline,
      pendingCount,
      conflictCount,
      lastSyncedAt,
      lastError,
      accountMismatch,
    };
  }

  function emit() {
    const snap = getSnapshot();
    for (const listener of listeners) {
      try {
        listener(snap);
      } catch {
        // isolate subscriber failures
      }
    }
  }

  async function refreshCountsFromDb() {
    pendingCount = await db.syncQueue.count();
    conflictCount = await db.syncConflicts.count();
    const metaSynced = await getSyncMetaValue(SYNC_META_LAST_SYNCED_AT);
    if (metaSynced) {
      const parsed = Number(metaSynced);
      if (Number.isFinite(parsed) && parsed > 0) {
        lastSyncedAt = parsed;
      }
    }
    const metaErr = await getSyncMetaValue(SYNC_META_LAST_ERROR);
    if (metaErr && !lastError) {
      lastError = metaErr;
    }
    emit();
  }

  function scheduleRetryFromQueue(queueItems: SyncQueueItem[]) {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (!currentUser || !isOnline || accountMismatch || queueItems.length === 0) return;
    const now = Date.now();
    const soonest = queueItems.reduce(
      (min, q) => Math.min(min, Math.max(now + 1000, q.nextRetryAt)),
      Infinity
    );
    if (!Number.isFinite(soonest)) return;
    const delay = Math.max(1000, Math.min(60_000, soonest - now));
    retryTimer = setTimeout(() => {
      void syncNow();
    }, delay);
  }

  function attachProfileListener(user: CloudSyncUser) {
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
    if (!transport.subscribeToUserProfile || !isOnline || accountMismatch) return;
    unsubSnapshot = transport.subscribeToUserProfile(
      user,
      (remoteProfile) => {
        void (async () => {
          if (!remoteProfile) return;
          const localDevice = await getOrCreateDeviceId();
          if (remoteProfile.deviceId && remoteProfile.deviceId === toSafeDeviceId(localDevice)) {
            return;
          }
          if (lastSyncedAt && remoteProfile.lastSyncAt <= lastSyncedAt) {
            return;
          }
          await syncNow();
        })();
      },
      (err) => {
        const msg = formatSyncErrorMessage(err);
        lastError = msg;
        emit();
      }
    );
  }

  async function evaluateUserBinding(user: CloudSyncUser | null) {
    currentUser = user;
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    if (!user) {
      accountMismatch = null;
      lastError = null;
      await refreshCountsFromDb();
      return;
    }

    const previousUid = await getSyncMetaValue(SYNC_META_OWNER_UID);
    const previousEmail = await getSyncMetaValue(SYNC_META_OWNER_EMAIL);
    const [trackerCount, entryCount, queueCount] = await Promise.all([
      db.trackers.count(),
      db.entries.count(),
      db.syncQueue.count(),
    ]);

    if (
      previousUid &&
      previousUid !== user.uid &&
      (trackerCount > 0 || entryCount > 0 || queueCount > 0)
    ) {
      accountMismatch = {
        previousUid,
        previousEmail,
        incomingUid: user.uid,
        incomingEmail: user.email,
      };
      await refreshCountsFromDb();
      return;
    }

    accountMismatch = null;
    await setSyncMetaValues({
      [SYNC_META_OWNER_UID]: user.uid,
      [SYNC_META_OWNER_EMAIL]: user.email,
    });
    await refreshCountsFromDb();
    attachProfileListener(user);
    if (isOnline) {
      await syncNow({ force: true });
    }
  }

  async function syncNow(opts?: { force?: boolean }): Promise<SyncStatusSnapshot> {
    if (inFlightSync) return inFlightSync;

    inFlightSync = (async () => {
      await refreshCountsFromDb();

      if (!currentUser || accountMismatch) {
        return getSnapshot();
      }

      if (!isOnline) {
        emit();
        return getSnapshot();
      }

      const activeUser = currentUser;
      isSyncing = true;
      emit();

      try {
        const deviceId = await getOrCreateDeviceId();
        const now = Date.now();
        const uid = activeUser.uid;

        // 1. Pull remote state
        const remote = await transport.pullAll(activeUser);

        // 2. Load local state
        const [
          localTrackers,
          localEntries,
          localPrefRows,
          localQueue,
          localTombstones,
          localBaselines,
          existingConflicts,
        ] = await Promise.all([
          db.trackers.toArray(),
          db.entries.toArray(),
          db.preferences.toArray(),
          db.syncQueue.toArray(),
          db.tombstones.toArray(),
          db.syncBaselines.toArray(),
          db.syncConflicts.toArray(),
        ]);

        const localTrackerMap = new Map(localTrackers.map((t) => [t.id, t]));
        const localEntryMap = new Map(
          localEntries.map((e) => [`${e.trackerId}__${e.dateString}`, e])
        );
        const localPrefMap = new Map(
          localPrefRows
            .filter((r) => SYNCABLE_PREFERENCE_KEYS.has(r.key))
            .map((r) => [r.key, r.value])
        );
        const queueMap = new Map(localQueue.map((q) => [q.opKey, q]));
        const tombstoneMap = new Map(localTombstones.map((t) => [t.key, t]));
        const baselineMap = new Map(
          localBaselines
            .filter((b) => b.ownerUid === uid)
            .map((b) => [b.key, b])
        );
        const conflictMap = new Map(existingConflicts.map((c) => [c.id, c]));

        const remoteTrackerMap = new Map(remote.trackers.map((r) => [r.id, r]));
        const remoteEntryMap = new Map(remote.entries.map((r) => [r.key, r]));
        const remotePrefMap = new Map(remote.preferences.map((r) => [r.key, r]));

        let localDataModified = false;
        const trackersToPut: Tracker[] = [];
        const trackerIdsToDelete: string[] = [];
        const entriesToPut: HabitEntry[] = [];
        const entriesToAdd: HabitEntry[] = [];
        const entryIdsToDelete: number[] = [];
        const prefsToPut: { key: string; value: string }[] = [];
        const baselinesToPut: SyncBaselineRecord[] = [];
        const tombstonesToPut: SyncTombstone[] = [];
        const tombstonesToDelete: string[] = [];
        const conflictsToPut: SyncConflict[] = [];
        const conflictsToDelete: string[] = [];
        const queueOpsToEnqueue: SyncQueueItem[] = [];
        const queueOpsToDelete: string[] = [];

        const makeQueueItem = (
          entityType: SyncEntityType,
          entityId: string,
          action: 'upsert' | 'delete',
          updatedAt: number
        ): SyncQueueItem => ({
          opKey: keyStr(entityType, entityId),
          entityType,
          entityId,
          action,
          updatedAt,
          deviceId,
          retryCount: 0,
          nextRetryAt: 0,
          lastError: null,
          ownerUid: uid,
        });

        // 3. Reconcile Trackers
        const allTrackerIds = new Set<string>([
          ...localTrackerMap.keys(),
          ...remoteTrackerMap.keys(),
          ...localTombstones
            .filter((t) => t.entityType === 'tracker')
            .map((t) => t.entityId),
          ...localBaselines
            .filter((b) => b.entityType === 'tracker' && b.ownerUid === uid)
            .map((b) => b.entityId),
        ]);

        const deletedTrackerResolved = new Set<string>();

        for (const trackerId of allTrackerIds) {
          const k = keyStr('tracker', trackerId);
          const localT = localTrackerMap.get(trackerId) ?? null;
          const localTomb = tombstoneMap.get(k) ?? null;
          const remoteT = remoteTrackerMap.get(trackerId) ?? null;
          const base = baselineMap.get(k) ?? null;
          const qItem = queueMap.get(k) ?? null;

          const baseTracker: Tracker | null =
            base && !base.deleted && base.snapshotJson
              ? (JSON.parse(base.snapshotJson) as Tracker)
              : null;

          const localDeleted = !localT && Boolean(localTomb);
          const localExists = Boolean(localT || localTomb);
          const remoteExists = Boolean(remoteT);
          const remoteDeleted = Boolean(remoteT?.deleted);
          const localUpdatedAt = Math.max(
            localT?.updatedAt ?? 0,
            localTomb?.updatedAt ?? 0,
            qItem?.updatedAt ?? 0
          );

          const isUntouchedSeed = Boolean(
            localT && !localT.updatedAt && !qItem && remote.profile && remoteExists
          );
          const localChanged =
            !isUntouchedSeed &&
            (Boolean(qItem) ||
              (localExists &&
                (!base ||
                  localDeleted !== base.deleted ||
                  (!localDeleted &&
                    Boolean(localT) &&
                    (localUpdatedAt > base.lastSyncedUpdatedAt ||
                      !baseTracker ||
                      !areTrackersSemanticallyEqual(baseTracker, localT!))))));

          const remoteChanged =
            remoteExists &&
            (!base ||
              remoteDeleted !== base.deleted ||
              (!remoteDeleted &&
                Boolean(remoteT?.tracker) &&
                (remoteT!.updatedAt > base.lastSyncedUpdatedAt ||
                  !baseTracker ||
                  !areTrackersSemanticallyEqual(baseTracker, remoteT!.tracker!))));

          if (localChanged && !remoteChanged) {
            if (localExists && !qItem) {
              const item = makeQueueItem(
                'tracker',
                trackerId,
                localDeleted ? 'delete' : 'upsert',
                localUpdatedAt || now
              );
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
            }
            if (localDeleted) deletedTrackerResolved.add(trackerId);
            continue;
          }

          if (!localChanged && remoteChanged && remoteT) {
            if (remoteT.deleted) {
              if (localT) {
                trackerIdsToDelete.push(trackerId);
                localDataModified = true;
              }
              tombstonesToPut.push({
                key: k,
                entityType: 'tracker',
                entityId: trackerId,
                deletedAt: remoteT.deletedAt ?? remoteT.updatedAt,
                updatedAt: remoteT.updatedAt,
                deviceId: remoteT.deviceId || 'cloud',
              });
              baselinesToPut.push({
                key: k,
                entityType: 'tracker',
                entityId: trackerId,
                ownerUid: uid,
                lastSyncedUpdatedAt: remoteT.updatedAt,
                deleted: true,
                snapshotJson: '',
              });
              deletedTrackerResolved.add(trackerId);
            } else if (remoteT.tracker) {
              if (!localT || !areTrackersSemanticallyEqual(localT, remoteT.tracker)) {
                trackersToPut.push(remoteT.tracker);
                localDataModified = true;
              }
              if (localTomb) tombstonesToDelete.push(k);
              baselinesToPut.push({
                key: k,
                entityType: 'tracker',
                entityId: trackerId,
                ownerUid: uid,
                lastSyncedUpdatedAt: remoteT.updatedAt,
                deleted: false,
                snapshotJson: JSON.stringify(remoteT.tracker),
              });
            }
            if (qItem) {
              queueOpsToDelete.push(k);
              queueMap.delete(k);
            }
            if (conflictMap.has(k)) conflictsToDelete.push(k);
            continue;
          }

          if (!localChanged && !remoteChanged) {
            if (localDeleted) deletedTrackerResolved.add(trackerId);
            continue;
          }

          // Both changed (or both exist on first sync without baseline)
          if (localDeleted && remoteDeleted) {
            if (qItem) {
              queueOpsToDelete.push(k);
              queueMap.delete(k);
            }
            baselinesToPut.push({
              key: k,
              entityType: 'tracker',
              entityId: trackerId,
              ownerUid: uid,
              lastSyncedUpdatedAt: Math.max(localUpdatedAt, remoteT?.updatedAt ?? 0),
              deleted: true,
              snapshotJson: '',
            });
            deletedTrackerResolved.add(trackerId);
            if (conflictMap.has(k)) conflictsToDelete.push(k);
            continue;
          }

          if (localDeleted || remoteDeleted) {
            // Edit vs Delete conflict
            conflictsToPut.push({
              id: k,
              entityType: 'tracker',
              entityId: trackerId,
              title: localT?.title ?? remoteT?.tracker?.title ?? trackerId,
              reason: localDeleted
                ? 'Deleted on this device while edited on another device.'
                : 'Edited on this device while deleted on another device.',
              localUpdatedAt,
              remoteUpdatedAt: remoteT?.updatedAt ?? 0,
              localDeleted,
              remoteDeleted,
              localData: localT,
              remoteData: remoteT?.tracker ?? null,
              detectedAt: now,
            });
            continue;
          }

          if (localT && remoteT?.tracker) {
            if (areTrackersSemanticallyEqual(localT, remoteT.tracker)) {
              baselinesToPut.push({
                key: k,
                entityType: 'tracker',
                entityId: trackerId,
                ownerUid: uid,
                lastSyncedUpdatedAt: Math.max(localUpdatedAt, remoteT.updatedAt),
                deleted: false,
                snapshotJson: JSON.stringify(remoteT.tracker),
              });
              if (qItem) {
                queueOpsToDelete.push(k);
                queueMap.delete(k);
              }
              if (conflictMap.has(k)) conflictsToDelete.push(k);
              continue;
            }

            const merged = tryThreeWayMergeTrackers(baseTracker, localT, remoteT.tracker);
            if (merged) {
              const stamped: Tracker = { ...merged, updatedAt: now, deviceId };
              trackersToPut.push(stamped);
              localDataModified = true;
              const item = makeQueueItem('tracker', trackerId, 'upsert', now);
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
              if (conflictMap.has(k)) conflictsToDelete.push(k);
            } else {
              conflictsToPut.push({
                id: k,
                entityType: 'tracker',
                entityId: trackerId,
                title: localT.title || remoteT.tracker.title || trackerId,
                reason: 'Habit settings were modified differently on two devices.',
                localUpdatedAt,
                remoteUpdatedAt: remoteT.updatedAt,
                localDeleted: false,
                remoteDeleted: false,
                localData: localT,
                remoteData: remoteT.tracker,
                detectedAt: now,
              });
            }
          }
        }

        // 4. Reconcile Entries
        const allEntryKeys = new Set<string>([
          ...localEntryMap.keys(),
          ...remoteEntryMap.keys(),
          ...localTombstones
            .filter((t) => t.entityType === 'entry')
            .map((t) => t.entityId),
          ...localBaselines
            .filter((b) => b.entityType === 'entry' && b.ownerUid === uid)
            .map((b) => b.entityId),
        ]);

        for (const entryKey of allEntryKeys) {
          const sepIdx = entryKey.lastIndexOf('__');
          if (sepIdx <= 0) continue;
          const trackerId = entryKey.slice(0, sepIdx);
          const dateString = entryKey.slice(sepIdx + 2);
          if (!isValidDateKey(dateString)) continue;

          if (deletedTrackerResolved.has(trackerId)) {
            const le = localEntryMap.get(entryKey);
            if (le?.id !== undefined) {
              entryIdsToDelete.push(le.id);
              localDataModified = true;
            }
            continue;
          }

          const k = keyStr('entry', entryKey);
          const localE = localEntryMap.get(entryKey) ?? null;
          const localTomb = tombstoneMap.get(k) ?? null;
          const remoteE = remoteEntryMap.get(entryKey) ?? null;
          const base = baselineMap.get(k) ?? null;
          const qItem = queueMap.get(k) ?? null;

          const baseEntry: HabitEntry | null =
            base && !base.deleted && base.snapshotJson
              ? (JSON.parse(base.snapshotJson) as HabitEntry)
              : null;

          const localDeleted = !localE && Boolean(localTomb);
          const localExists = Boolean(localE || localTomb);
          const localUpdatedAt = Math.max(
            localE?.updatedAt ?? 0,
            localTomb?.updatedAt ?? 0,
            qItem?.updatedAt ?? 0
          );

          const remoteExists = Boolean(remoteE);
          const remoteDeleted = Boolean(remoteE?.deleted);
          const isUntouchedSeedEntry = Boolean(
            localE && !localE.updatedAt && !qItem && remote.profile && remoteExists
          );

          const localChanged =
            !isUntouchedSeedEntry &&
            (Boolean(qItem) ||
              (localExists &&
                (!base ||
                  localDeleted !== base.deleted ||
                  (!localDeleted &&
                    Boolean(localE) &&
                    (localUpdatedAt > base.lastSyncedUpdatedAt ||
                      !baseEntry ||
                      !areEntriesSemanticallyEqual(baseEntry, localE!))))));

          const remoteChanged =
            remoteExists &&
            (!base ||
              remoteDeleted !== base.deleted ||
              (!remoteDeleted &&
                Boolean(remoteE?.entry) &&
                (remoteE!.updatedAt > base.lastSyncedUpdatedAt ||
                  !baseEntry ||
                  !areEntriesSemanticallyEqual(baseEntry, remoteE!.entry!))));

          if (localChanged && !remoteChanged) {
            if (localExists && !qItem) {
              const item = makeQueueItem(
                'entry',
                entryKey,
                localDeleted ? 'delete' : 'upsert',
                localUpdatedAt || now
              );
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
            }
            continue;
          }

          if (!localChanged && remoteChanged && remoteE) {
            if (remoteE.deleted) {
              if (localE?.id !== undefined) {
                entryIdsToDelete.push(localE.id);
                localDataModified = true;
              }
              tombstonesToPut.push({
                key: k,
                entityType: 'entry',
                entityId: entryKey,
                deletedAt: remoteE.deletedAt ?? remoteE.updatedAt,
                updatedAt: remoteE.updatedAt,
                deviceId: remoteE.deviceId || 'cloud',
              });
              baselinesToPut.push({
                key: k,
                entityType: 'entry',
                entityId: entryKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: remoteE.updatedAt,
                deleted: true,
                snapshotJson: '',
              });
            } else if (remoteE.entry) {
              if (localE) {
                if (!areEntriesSemanticallyEqual(localE, remoteE.entry)) {
                  entriesToPut.push({ ...remoteE.entry, id: localE.id });
                  localDataModified = true;
                }
              } else {
                entriesToAdd.push(remoteE.entry);
                localDataModified = true;
              }
              if (localTomb) tombstonesToDelete.push(k);
              baselinesToPut.push({
                key: k,
                entityType: 'entry',
                entityId: entryKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: remoteE.updatedAt,
                deleted: false,
                snapshotJson: JSON.stringify(remoteE.entry),
              });
            }
            if (qItem) {
              queueOpsToDelete.push(k);
              queueMap.delete(k);
            }
            if (conflictMap.has(k)) conflictsToDelete.push(k);
            continue;
          }

          if (!localChanged && !remoteChanged) {
            continue;
          }

          if (localDeleted && remoteDeleted) {
            if (qItem) {
              queueOpsToDelete.push(k);
              queueMap.delete(k);
            }
            baselinesToPut.push({
              key: k,
              entityType: 'entry',
              entityId: entryKey,
              ownerUid: uid,
              lastSyncedUpdatedAt: Math.max(localUpdatedAt, remoteE?.updatedAt ?? 0),
              deleted: true,
              snapshotJson: '',
            });
            if (conflictMap.has(k)) conflictsToDelete.push(k);
            continue;
          }

          const trackerTitle =
            localTrackerMap.get(trackerId)?.title ??
            remoteTrackerMap.get(trackerId)?.tracker?.title ??
            trackerId;

          if (localDeleted || remoteDeleted) {
            conflictsToPut.push({
              id: k,
              entityType: 'entry',
              entityId: entryKey,
              title: `${trackerTitle} (${dateString})`,
              reason: localDeleted
                ? 'Log entry deleted on this device while edited on another device.'
                : 'Log entry edited on this device while deleted on another device.',
              localUpdatedAt,
              remoteUpdatedAt: remoteE?.updatedAt ?? 0,
              localDeleted,
              remoteDeleted,
              localData: localE,
              remoteData: remoteE?.entry ?? null,
              detectedAt: now,
            });
            continue;
          }

          if (localE && remoteE?.entry) {
            if (areEntriesSemanticallyEqual(localE, remoteE.entry)) {
              baselinesToPut.push({
                key: k,
                entityType: 'entry',
                entityId: entryKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: Math.max(localUpdatedAt, remoteE.updatedAt),
                deleted: false,
                snapshotJson: JSON.stringify(remoteE.entry),
              });
              if (qItem) {
                queueOpsToDelete.push(k);
                queueMap.delete(k);
              }
              if (conflictMap.has(k)) conflictsToDelete.push(k);
              continue;
            }

            const merged = tryThreeWayMergeEntries(baseEntry, localE, remoteE.entry);
            if (merged) {
              entriesToPut.push({ ...merged, id: localE.id, updatedAt: now, deviceId });
              localDataModified = true;
              const item = makeQueueItem('entry', entryKey, 'upsert', now);
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
              if (conflictMap.has(k)) conflictsToDelete.push(k);
            } else {
              conflictsToPut.push({
                id: k,
                entityType: 'entry',
                entityId: entryKey,
                title: `${trackerTitle} (${dateString})`,
                reason: 'Check-in count or journal notes changed differently on two devices.',
                localUpdatedAt,
                remoteUpdatedAt: remoteE.updatedAt,
                localDeleted: false,
                remoteDeleted: false,
                localData: localE,
                remoteData: remoteE.entry,
                detectedAt: now,
              });
            }
          }
        }

        // 5. Reconcile Preferences
        const allPrefKeys = new Set<string>([
          ...localPrefMap.keys(),
          ...remotePrefMap.keys(),
        ]);
        for (const prefKey of allPrefKeys) {
          if (!SYNCABLE_PREFERENCE_KEYS.has(prefKey)) continue;
          const k = keyStr('preference', prefKey);
          const localVal = localPrefMap.get(prefKey);
          const remotePref = remotePrefMap.get(prefKey);
          const base = baselineMap.get(k);
          const qItem = queueMap.get(k);
          const baseVal = base && !base.deleted ? base.snapshotJson : undefined;

          const localChanged =
            Boolean(qItem) || (localVal !== undefined && localVal !== baseVal);
          const remoteChanged =
            Boolean(remotePref && !remotePref.deleted) &&
            remotePref!.value !== baseVal &&
            (remotePref!.updatedAt > (base?.lastSyncedUpdatedAt ?? 0) ||
              remotePref!.value !== localVal);

          if (localChanged && !remoteChanged) {
            if (localVal !== undefined && !qItem) {
              const item = makeQueueItem('preference', prefKey, 'upsert', now);
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
            }
          } else if (!localChanged && remoteChanged && remotePref) {
            if (remotePref.value !== localVal) {
              prefsToPut.push({ key: prefKey, value: remotePref.value });
              localDataModified = true;
            }
            baselinesToPut.push({
              key: k,
              entityType: 'preference',
              entityId: prefKey,
              ownerUid: uid,
              lastSyncedUpdatedAt: remotePref.updatedAt,
              deleted: false,
              snapshotJson: remotePref.value,
            });
          } else if (localChanged && remoteChanged && remotePref && localVal !== undefined) {
            if (localVal === remotePref.value) {
              baselinesToPut.push({
                key: k,
                entityType: 'preference',
                entityId: prefKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: remotePref.updatedAt,
                deleted: false,
                snapshotJson: remotePref.value,
              });
              if (qItem) {
                queueOpsToDelete.push(k);
                queueMap.delete(k);
              }
            } else if (
              prefKey === 'streak_freeze_history' ||
              prefKey === 'favorite_themes'
            ) {
              const unionVal = Array.from(
                new Set([
                  ...localVal.split(',').map((s) => s.trim()).filter(Boolean),
                  ...remotePref.value.split(',').map((s) => s.trim()).filter(Boolean),
                ])
              ).join(',');
              prefsToPut.push({ key: prefKey, value: unionVal });
              localDataModified = true;
              const item = makeQueueItem('preference', prefKey, 'upsert', now);
              queueOpsToEnqueue.push(item);
              queueMap.set(k, item);
            } else {
              const localTs = qItem?.updatedAt ?? 0;
              if (remotePref.updatedAt > localTs) {
                prefsToPut.push({ key: prefKey, value: remotePref.value });
                localDataModified = true;
                baselinesToPut.push({
                  key: k,
                  entityType: 'preference',
                  entityId: prefKey,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: remotePref.updatedAt,
                  deleted: false,
                  snapshotJson: remotePref.value,
                });
                if (qItem) {
                  queueOpsToDelete.push(k);
                  queueMap.delete(k);
                }
              } else if (!qItem) {
                const item = makeQueueItem('preference', prefKey, 'upsert', now);
                queueOpsToEnqueue.push(item);
                queueMap.set(k, item);
              }
            }
          }
        }

        // 6. Apply reconciled local updates atomically
        await db.transaction(
          'rw',
          [
            db.trackers,
            db.entries,
            db.preferences,
            db.syncQueue,
            db.tombstones,
            db.syncBaselines,
            db.syncConflicts,
          ],
          async () => {
            if (trackersToPut.length > 0) await db.trackers.bulkPut(trackersToPut);
            if (trackerIdsToDelete.length > 0) {
              await db.trackers.bulkDelete(trackerIdsToDelete);
            }
            if (entriesToPut.length > 0) await db.entries.bulkPut(entriesToPut);
            if (entriesToAdd.length > 0) {
              // Ensure no duplicate (trackerId, dateString) collides
              for (const candidate of entriesToAdd) {
                const existing = await db.entries
                  .where('[trackerId+dateString]')
                  .equals([candidate.trackerId, candidate.dateString])
                  .first();
                if (existing?.id !== undefined) {
                  await db.entries.put({ ...candidate, id: existing.id });
                } else {
                  await db.entries.add(candidate);
                }
              }
            }
            if (entryIdsToDelete.length > 0) {
              await db.entries.bulkDelete(entryIdsToDelete);
            }
            if (prefsToPut.length > 0) await db.preferences.bulkPut(prefsToPut);
            if (baselinesToPut.length > 0) {
              await db.syncBaselines.bulkPut(baselinesToPut);
            }
            if (tombstonesToPut.length > 0) {
              await db.tombstones.bulkPut(tombstonesToPut);
            }
            if (tombstonesToDelete.length > 0) {
              await db.tombstones.bulkDelete(tombstonesToDelete);
            }
            if (conflictsToPut.length > 0) {
              await db.syncConflicts.bulkPut(conflictsToPut);
            }
            if (conflictsToDelete.length > 0) {
              await db.syncConflicts.bulkDelete(conflictsToDelete);
            }
            if (queueOpsToDelete.length > 0) {
              await db.syncQueue.bulkDelete(queueOpsToDelete);
            }
            if (queueOpsToEnqueue.length > 0) {
              await db.syncQueue.bulkPut(queueOpsToEnqueue);
            }
          }
        );

        // Refresh conflict IDs so we don't push conflicted entities
        const activeConflicts = await db.syncConflicts.toArray();
        const activeConflictSet = new Set(activeConflicts.map((c) => c.id));

        // 7. Flush pending queue to Firestore
        const pendingItems = await db.syncQueue.toArray();
        const readyItems = pendingItems.filter(
          (item) =>
            !activeConflictSet.has(item.opKey) &&
            (opts?.force || item.nextRetryAt <= Date.now())
        );

        let pushedAny = false;
        if (!remote.profile && (readyItems.length > 0 || !lastSyncedAt)) {
          await transport.ensureUserProfile(activeUser, {
            email: activeUser.email,
            displayName: activeUser.displayName,
            deviceId: toSafeDeviceId(deviceId),
            lastSyncAt: now,
            appVersion: 3,
          });
        }

        // Push trackers first, then entries, then preferences
        const orderedItems = [...readyItems].sort((a, b) => {
          const rank = (t: SyncEntityType) =>
            t === 'tracker' ? 0 : t === 'entry' ? 1 : 2;
          return rank(a.entityType) - rank(b.entityType);
        });

        let pushFailureMessage: string | null = null;

        for (const item of orderedItems) {
          try {
            if (item.entityType === 'tracker') {
              const cloudExists = remoteTrackerMap.has(item.entityId);
              if (item.action === 'delete') {
                await transport.deleteTracker(
                  activeUser,
                  item.entityId,
                  item.updatedAt,
                  deviceId,
                  cloudExists
                );
                await db.syncBaselines.put({
                  key: item.opKey,
                  entityType: 'tracker',
                  entityId: item.entityId,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: item.updatedAt,
                  deleted: true,
                  snapshotJson: '',
                });
              } else {
                const currentTracker = await db.trackers.get(item.entityId);
                if (currentTracker) {
                  await transport.upsertTracker(
                    activeUser,
                    currentTracker,
                    item.updatedAt,
                    deviceId,
                    cloudExists
                  );
                  await db.syncBaselines.put({
                    key: item.opKey,
                    entityType: 'tracker',
                    entityId: item.entityId,
                    ownerUid: uid,
                    lastSyncedUpdatedAt: item.updatedAt,
                    deleted: false,
                    snapshotJson: JSON.stringify(currentTracker),
                  });
                }
              }
            } else if (item.entityType === 'entry') {
              const sepIdx = item.entityId.lastIndexOf('__');
              const trackerId = item.entityId.slice(0, sepIdx);
              const dateString = item.entityId.slice(sepIdx + 2);
              const cloudExists = remoteEntryMap.has(item.entityId);
              if (item.action === 'delete') {
                await transport.deleteEntry(
                  activeUser,
                  trackerId,
                  dateString,
                  item.updatedAt,
                  deviceId,
                  cloudExists
                );
                await db.syncBaselines.put({
                  key: item.opKey,
                  entityType: 'entry',
                  entityId: item.entityId,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: item.updatedAt,
                  deleted: true,
                  snapshotJson: '',
                });
              } else {
                const currentEntry = await db.entries
                  .where('[trackerId+dateString]')
                  .equals([trackerId, dateString])
                  .first();
                if (currentEntry) {
                  await transport.upsertEntry(
                    activeUser,
                    currentEntry,
                    item.updatedAt,
                    deviceId,
                    cloudExists
                  );
                  await db.syncBaselines.put({
                    key: item.opKey,
                    entityType: 'entry',
                    entityId: item.entityId,
                    ownerUid: uid,
                    lastSyncedUpdatedAt: item.updatedAt,
                    deleted: false,
                    snapshotJson: JSON.stringify(currentEntry),
                  });
                }
              }
            } else if (item.entityType === 'preference') {
              const prefRow = await db.preferences.get(item.entityId);
              if (prefRow) {
                const cloudExists = remotePrefMap.has(item.entityId);
                await transport.upsertPreference(
                  activeUser,
                  item.entityId,
                  prefRow.value,
                  item.updatedAt,
                  deviceId,
                  cloudExists
                );
                await db.syncBaselines.put({
                  key: item.opKey,
                  entityType: 'preference',
                  entityId: item.entityId,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: item.updatedAt,
                  deleted: false,
                  snapshotJson: prefRow.value,
                });
              }
            }
            await db.syncQueue.delete(item.opKey);
            pushedAny = true;
          } catch (pushErr) {
            const msg = formatSyncErrorMessage(pushErr);
            const nextRetry = item.retryCount + 1;
            await db.syncQueue.put({
              ...item,
              retryCount: nextRetry,
              nextRetryAt: Date.now() + computeBackoffMs(nextRetry),
              lastError: msg,
            });
            pushFailureMessage = msg;
          }
        }

        if (pushedAny) {
          const syncStamp = Date.now();
          await transport.ensureUserProfile(activeUser, {
            email: activeUser.email,
            displayName: activeUser.displayName,
            deviceId: toSafeDeviceId(deviceId),
            lastSyncAt: syncStamp,
            appVersion: 3,
          });
          lastSyncedAt = syncStamp;
          await setSyncMetaValues({
            [SYNC_META_LAST_SYNCED_AT]: String(syncStamp),
            [SYNC_META_LAST_ERROR]: pushFailureMessage,
          });
        } else if (pushFailureMessage) {
          await setSyncMetaValues({ [SYNC_META_LAST_ERROR]: pushFailureMessage });
        } else {
          const remainingQueue = await db.syncQueue.toArray();
          if (remainingQueue.length === 0) {
            const syncStamp = Date.now();
            lastSyncedAt = syncStamp;
            await setSyncMetaValues({
              [SYNC_META_LAST_SYNCED_AT]: String(syncStamp),
              [SYNC_META_LAST_ERROR]: null,
            });
          }
        }

        const remainingQueue = await db.syncQueue.toArray();
        lastError =
          pushFailureMessage ??
          remainingQueue.find((q) => q.lastError)?.lastError ??
          null;

        if (localDataModified && onDataApplied) {
          await onDataApplied();
        }

        if (remainingQueue.length > 0) {
          scheduleRetryFromQueue(remainingQueue);
        }
      } catch (err) {
        lastError = formatSyncErrorMessage(err);
        await setSyncMetaValues({ [SYNC_META_LAST_ERROR]: lastError });
        const q = await db.syncQueue.toArray();
        if (q.length > 0) {
          scheduleRetryFromQueue(q);
        }
      } finally {
        isSyncing = false;
        inFlightSync = null;
        await refreshCountsFromDb();
      }

      return getSnapshot();
    })();

    return inFlightSync;
  }

  async function resolveConflict(
    conflictId: string,
    choice: 'local' | 'remote' | 'merge'
  ): Promise<void> {
    const conflict = await db.syncConflicts.get(conflictId);
    if (!conflict) return;
    const deviceId = await getOrCreateDeviceId();
    const now = Date.now();
    const uid = currentUser?.uid ?? (await getSyncMetaValue(SYNC_META_OWNER_UID)) ?? '';

    await db.transaction(
      'rw',
      [
        db.trackers,
        db.entries,
        db.syncQueue,
        db.tombstones,
        db.syncBaselines,
        db.syncConflicts,
      ],
      async () => {
        if (conflict.entityType === 'tracker') {
          const trackerId = conflict.entityId;
          const localT = conflict.localData as Tracker | null;
          const remoteT = conflict.remoteData as Tracker | null;

          if (choice === 'local') {
            if (uid) {
              await db.syncBaselines.put({
                key: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                ownerUid: uid,
                lastSyncedUpdatedAt: conflict.remoteUpdatedAt || 0,
                deleted: conflict.remoteDeleted,
                snapshotJson: remoteT ? JSON.stringify(remoteT) : '',
              });
            }
            if (conflict.localDeleted) {
              await db.entries.where('trackerId').equals(trackerId).delete();
              await db.trackers.delete(trackerId);
              await db.tombstones.put({
                key: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                deletedAt: now,
                updatedAt: now,
                deviceId,
              });
              await db.syncQueue.put({
                opKey: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                action: 'delete',
                updatedAt: now,
                deviceId,
                retryCount: 0,
                nextRetryAt: 0,
                lastError: null,
                ownerUid: uid || null,
              });
            } else if (localT) {
              const stamped: Tracker = { ...localT, updatedAt: now, deviceId };
              await db.trackers.put(stamped);
              await db.tombstones.delete(conflictId);
              await db.syncQueue.put({
                opKey: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                action: 'upsert',
                updatedAt: now,
                deviceId,
                retryCount: 0,
                nextRetryAt: 0,
                lastError: null,
                ownerUid: uid || null,
              });
            }
          } else if (choice === 'remote') {
            if (conflict.remoteDeleted) {
              await db.entries.where('trackerId').equals(trackerId).delete();
              await db.trackers.delete(trackerId);
              await db.tombstones.put({
                key: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                deletedAt: conflict.remoteUpdatedAt || now,
                updatedAt: conflict.remoteUpdatedAt || now,
                deviceId: 'cloud',
              });
              await db.syncQueue.delete(conflictId);
              if (uid) {
                await db.syncBaselines.put({
                  key: conflictId,
                  entityType: 'tracker',
                  entityId: trackerId,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: conflict.remoteUpdatedAt || now,
                  deleted: true,
                  snapshotJson: '',
                });
              }
            } else if (remoteT) {
              await db.trackers.put(remoteT);
              await db.tombstones.delete(conflictId);
              await db.syncQueue.delete(conflictId);
              if (uid) {
                await db.syncBaselines.put({
                  key: conflictId,
                  entityType: 'tracker',
                  entityId: trackerId,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: conflict.remoteUpdatedAt || now,
                  deleted: false,
                  snapshotJson: JSON.stringify(remoteT),
                });
              }
            }
          } else if (choice === 'merge' && localT && remoteT) {
            if (uid) {
              await db.syncBaselines.put({
                key: conflictId,
                entityType: 'tracker',
                entityId: trackerId,
                ownerUid: uid,
                lastSyncedUpdatedAt: conflict.remoteUpdatedAt || 0,
                deleted: conflict.remoteDeleted,
                snapshotJson: JSON.stringify(remoteT),
              });
            }
            const merged: Tracker = {
              ...mergeTrackersForSyncOrImport(localT, remoteT),
              updatedAt: now,
              deviceId,
            };
            await db.trackers.put(merged);
            await db.tombstones.delete(conflictId);
            await db.syncQueue.put({
              opKey: conflictId,
              entityType: 'tracker',
              entityId: trackerId,
              action: 'upsert',
              updatedAt: now,
              deviceId,
              retryCount: 0,
              nextRetryAt: 0,
              lastError: null,
              ownerUid: uid || null,
            });
          }
        } else {
          // Entry conflict
          const entryKey = conflict.entityId;
          const sepIdx = entryKey.lastIndexOf('__');
          const trackerId = entryKey.slice(0, sepIdx);
          const dateString = entryKey.slice(sepIdx + 2);
          const localE = conflict.localData as HabitEntry | null;
          const remoteE = conflict.remoteData as HabitEntry | null;
          const existingLocal = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();

          if (choice === 'local') {
            if (uid) {
              await db.syncBaselines.put({
                key: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: conflict.remoteUpdatedAt || 0,
                deleted: conflict.remoteDeleted,
                snapshotJson: remoteE ? JSON.stringify(remoteE) : '',
              });
            }
            if (conflict.localDeleted) {
              if (existingLocal?.id !== undefined) {
                await db.entries.delete(existingLocal.id);
              }
              await db.tombstones.put({
                key: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                deletedAt: now,
                updatedAt: now,
                deviceId,
              });
              await db.syncQueue.put({
                opKey: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                action: 'delete',
                updatedAt: now,
                deviceId,
                retryCount: 0,
                nextRetryAt: 0,
                lastError: null,
                ownerUid: uid || null,
              });
            } else if (localE) {
              const stamped: HabitEntry = {
                ...localE,
                ...(existingLocal?.id !== undefined ? { id: existingLocal.id } : {}),
                updatedAt: now,
                deviceId,
              };
              await db.entries.put(stamped);
              await db.tombstones.delete(conflictId);
              await db.syncQueue.put({
                opKey: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                action: 'upsert',
                updatedAt: now,
                deviceId,
                retryCount: 0,
                nextRetryAt: 0,
                lastError: null,
                ownerUid: uid || null,
              });
            }
          } else if (choice === 'remote') {
            if (conflict.remoteDeleted) {
              if (existingLocal?.id !== undefined) {
                await db.entries.delete(existingLocal.id);
              }
              await db.tombstones.put({
                key: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                deletedAt: conflict.remoteUpdatedAt || now,
                updatedAt: conflict.remoteUpdatedAt || now,
                deviceId: 'cloud',
              });
              await db.syncQueue.delete(conflictId);
              if (uid) {
                await db.syncBaselines.put({
                  key: conflictId,
                  entityType: 'entry',
                  entityId: entryKey,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: conflict.remoteUpdatedAt || now,
                  deleted: true,
                  snapshotJson: '',
                });
              }
            } else if (remoteE) {
              const toPut: HabitEntry = {
                ...remoteE,
                ...(existingLocal?.id !== undefined ? { id: existingLocal.id } : {}),
              };
              await db.entries.put(toPut);
              await db.tombstones.delete(conflictId);
              await db.syncQueue.delete(conflictId);
              if (uid) {
                await db.syncBaselines.put({
                  key: conflictId,
                  entityType: 'entry',
                  entityId: entryKey,
                  ownerUid: uid,
                  lastSyncedUpdatedAt: conflict.remoteUpdatedAt || now,
                  deleted: false,
                  snapshotJson: JSON.stringify(remoteE),
                });
              }
            }
          } else if (choice === 'merge' && (localE || remoteE)) {
            if (uid) {
              await db.syncBaselines.put({
                key: conflictId,
                entityType: 'entry',
                entityId: entryKey,
                ownerUid: uid,
                lastSyncedUpdatedAt: conflict.remoteUpdatedAt || 0,
                deleted: conflict.remoteDeleted,
                snapshotJson: remoteE ? JSON.stringify(remoteE) : '',
              });
            }
            const base = localE ?? remoteE!;
            const merged: HabitEntry = {
              ...base,
              ...(existingLocal?.id !== undefined ? { id: existingLocal.id } : {}),
              count: Math.max(localE?.count ?? 0, remoteE?.count ?? 0),
              notes: mergeEntryNotes(localE?.notes, remoteE?.notes),
              timestamp: Math.max(localE?.timestamp ?? 0, remoteE?.timestamp ?? 0),
              updatedAt: now,
              deviceId,
            };
            await db.entries.put(merged);
            await db.tombstones.delete(conflictId);
            await db.syncQueue.put({
              opKey: conflictId,
              entityType: 'entry',
              entityId: entryKey,
              action: 'upsert',
              updatedAt: now,
              deviceId,
              retryCount: 0,
              nextRetryAt: 0,
              lastError: null,
              ownerUid: uid || null,
            });
          }
        }
        await db.syncConflicts.delete(conflictId);
      }
    );

    if (onDataApplied) await onDataApplied();
    await refreshCountsFromDb();
    if (isOnline && currentUser && !accountMismatch) {
      await syncNow({ force: true });
    }
  }

  async function confirmAccountSwitch(): Promise<void> {
    if (!currentUser || !accountMismatch) return;
    await clearLocalAccountDataForSwitch(
      `Before switching from ${accountMismatch.previousEmail || accountMismatch.previousUid}`
    );
    await setSyncMetaValues({
      [SYNC_META_OWNER_UID]: currentUser.uid,
      [SYNC_META_OWNER_EMAIL]: currentUser.email,
      [SYNC_META_LAST_SYNCED_AT]: null,
      [SYNC_META_LAST_ERROR]: null,
    });
    accountMismatch = null;
    lastSyncedAt = null;
    lastError = null;
    if (onDataApplied) await onDataApplied();
    await refreshCountsFromDb();
    attachProfileListener(currentUser);
    if (isOnline) {
      await syncNow({ force: true });
    }
  }

  async function cancelAccountSwitch(): Promise<void> {
    accountMismatch = null;
    if (options.autoConnectAuth) {
      await signOut(firebaseAuth);
    } else {
      await evaluateUserBinding(null);
    }
    await refreshCountsFromDb();
  }

  function setOnlineStatus(online: boolean) {
    if (isOnline === online) return;
    isOnline = online;
    emit();
    if (online && currentUser && !accountMismatch) {
      attachProfileListener(currentUser);
      void syncNow({ force: true });
    } else if (!online && unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
  }

  function handleLocalMutation() {
    void refreshCountsFromDb();
    if (!currentUser || !isOnline || accountMismatch) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void syncNow();
    }, 650);
  }

  function handleWindowOnline() {
    setOnlineStatus(true);
  }

  function handleWindowOffline() {
    setOnlineStatus(false);
  }

  function start() {
    if (started) return;
    started = true;
    unsubMutations = subscribeLocalMutations(handleLocalMutation);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleWindowOnline);
      window.addEventListener('offline', handleWindowOffline);
    }

    if (options.autoConnectAuth) {
      unsubAuth = onAuthStateChanged(firebaseAuth, (fbUser: User | null) => {
        const mapped: CloudSyncUser | null = fbUser
          ? {
              uid: fbUser.uid,
              email: fbUser.email,
              displayName: fbUser.displayName,
              emailVerified: fbUser.emailVerified,
            }
          : null;
        void evaluateUserBinding(mapped);
      });
    } else {
      void refreshCountsFromDb();
    }
  }

  function stop() {
    started = false;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
    if (unsubMutations) {
      unsubMutations();
      unsubMutations = null;
    }
    if (unsubAuth) {
      unsubAuth();
      unsubAuth = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleWindowOnline);
      window.removeEventListener('offline', handleWindowOffline);
    }
  }

  async function listConflicts(): Promise<SyncConflict[]> {
    return db.syncConflicts.orderBy('detectedAt').reverse().toArray();
  }

  return {
    start,
    stop,
    getSnapshot,
    subscribe(listener: (snap: SyncStatusSnapshot) => void): () => void {
      listeners.add(listener);
      listener(getSnapshot());
      return () => {
        listeners.delete(listener);
      };
    },
    setUser: evaluateUserBinding,
    setOnlineStatus,
    syncNow,
    resolveConflict,
    confirmAccountSwitch,
    cancelAccountSwitch,
    listConflicts,
    refreshCounts: refreshCountsFromDb,
  };
}

let singletonListener: (() => void) | null = null;

export function setCloudSyncDataAppliedListener(
  cb: (() => void | Promise<unknown>) | null
) {
  singletonListener = cb
    ? () => {
        void cb();
      }
    : null;
}

export const cloudSyncManager = createCloudSyncManager({
  transport: createFirestoreSyncTransport(),
  autoConnectAuth: true,
  onDataApplied: () => {
    singletonListener?.();
  },
});
