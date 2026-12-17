import Dexie, { Table } from 'dexie';
import {
  BackupPayload,
  FocusSessionState,
  HabitEntry,
  LocalSnapshot,
  ParsedBackupPreview,
  PreferencesMap,
  SyncBaselineRecord,
  SyncConflict,
  SyncEntityType,
  SyncQueueItem,
  SyncTombstone,
  Tracker,
} from '../types/etcha';
import {
  addDays,
  formatNotesWithMood,
  getEffectiveTodayDate,
  isValidDateKey,
  mergePauseRanges,
  normalizeFrequencyType,
  parseMoodFromNotes,
} from '../utils/habits';
import {
  filterSafeStarterInsertions,
  OnboardingSelection,
} from '../utils/onboarding';

export const DEFAULT_PREFERENCES: PreferencesMap = {
  selected_tracker_id: 'sample_mindful',
  selected_theme: 'revolutionary_cream',
  favorite_themes: 'revolutionary_cream,frosted_glacier,revolutionary',
  custom_primary_color: '#C32021',
  custom_background_color: '#EBE4D3',
  selected_font: 'space_grotesk',
  calendar_cell_shape: 'rounded_square',
  checkmark_style: 'tick',
  day_rollover_hour: '0',
  celebrations_enabled: 'true',
  ambient_motion_enabled: 'false',
  reminders_enabled: 'false',
  reminder_time: '21:00',
  streak_freeze_date: '',
  streak_freeze_history: '',
  is_supporter: 'false',
  supporter_tier: '',
  supporter_vault_freezes: '3',
  supporter_badge_enabled: 'true',
  vacation_enabled: 'false',
  vacation_start_date: '',
  vacation_end_date: '',
  demo_banner_dismissed: 'false',
  has_seen_onboarding: 'true',
  glass_render_mode: 'auto',
  animation_refresh_rate: '120',
  theme_tab_order: 'all,aizens_touch,favorites,custom,light,dark,glass,elemental,retro,vip',
  active_focus_session_json: '',
};

export const SYNCABLE_PREFERENCE_KEYS = new Set<string>([
  'selected_tracker_id',
  'selected_theme',
  'favorite_themes',
  'custom_primary_color',
  'custom_background_color',
  'selected_font',
  'calendar_cell_shape',
  'checkmark_style',
  'day_rollover_hour',
  'celebrations_enabled',
  'ambient_motion_enabled',
  'reminders_enabled',
  'reminder_time',
  'streak_freeze_date',
  'streak_freeze_history',
  'is_supporter',
  'supporter_tier',
  'supporter_vault_freezes',
  'supporter_badge_enabled',
  'vacation_enabled',
  'vacation_start_date',
  'vacation_end_date',
  'demo_banner_dismissed',
  'glass_render_mode',
  'animation_refresh_rate',
  'theme_tab_order',
]);

export const SYNC_META_DEVICE_ID = '__sync_device_id';
export const SYNC_META_OWNER_UID = '__sync_owner_uid';
export const SYNC_META_OWNER_EMAIL = '__sync_owner_email';
export const SYNC_META_LAST_SYNCED_AT = '__sync_last_synced_at';
export const SYNC_META_LAST_ERROR = '__sync_last_error';

interface PrefRecord {
  key: string;
  value: string;
}

class EtchaDatabase extends Dexie {
  trackers!: Table<Tracker, string>;
  entries!: Table<HabitEntry, number>;
  preferences!: Table<PrefRecord, string>;
  snapshots!: Table<LocalSnapshot, number>;
  syncQueue!: Table<SyncQueueItem, string>;
  tombstones!: Table<SyncTombstone, string>;
  syncBaselines!: Table<SyncBaselineRecord, string>;
  syncConflicts!: Table<SyncConflict, string>;

  constructor() {
    super('etcha_local_db');
    this.version(1).stores({
      trackers: 'id, sortOrder, isArchived',
      entries: '++id, trackerId, dateString, [trackerId+dateString]',
      preferences: 'key',
      snapshots: '++id, createdAt',
    });
    this.version(2).stores({
      trackers: 'id, sortOrder, isArchived',
      entries: '++id, trackerId, dateString, [trackerId+dateString]',
      preferences: 'key',
      snapshots: '++id, createdAt',
      syncQueue: 'opKey, entityType, nextRetryAt',
      tombstones: 'key, entityType, deletedAt',
      syncBaselines: 'key, ownerUid',
      syncConflicts: 'id, entityType, detectedAt',
    });
  }
}

export const db = new EtchaDatabase();

const mutationListeners = new Set<() => void>();

export function subscribeLocalMutations(listener: () => void): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

function notifyLocalMutation(): void {
  for (const listener of mutationListeners) {
    try {
      listener();
    } catch {
      // keep listener errors isolated
    }
  }
}

export function formatDatabaseError(err: unknown, fallback: string): Error {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const lower = `${name} ${rawMsg}`.toLowerCase();

  if (name === 'QuotaExceededError' || lower.includes('quota')) {
    return new Error(
      'Browser storage is full. Export a backup and remove unused snapshots or data, then try again.'
    );
  }
  if (name === 'DatabaseClosedError' || lower.includes('databaseclosed')) {
    return new Error(
      'Local database connection closed unexpectedly. Reload Etcha to reconnect safely.'
    );
  }
  if (name === 'AbortError' || lower.includes('transaction was aborted')) {
    return new Error(
      'Storage write was interrupted before completing. Previous saved data was preserved.'
    );
  }
  if (
    name === 'SecurityError' ||
    name === 'InvalidStateError' ||
    lower.includes('indexeddb') && lower.includes('denied')
  ) {
    return new Error(
      'Browser storage is blocked or unavailable in this context (for example, strict private mode).'
    );
  }
  if (err instanceof Error && err.message) {
    return err;
  }
  return new Error(fallback);
}

function validateEntryKey(trackerId: string, dateString: string): void {
  if (!trackerId || !trackerId.trim()) {
    throw new Error('Cannot save entry without a valid habit ID.');
  }
  if (!isValidDateKey(dateString)) {
    throw new Error(`Invalid entry date "${dateString}".`);
  }
}

function normalizeTrackerForWrite(tracker: Tracker, now: number, deviceId: string): Tracker {
  const title = (tracker.title ?? '').trim().slice(0, 200);
  if (!title) {
    throw new Error('Habit title cannot be empty.');
  }
  const id = (tracker.id ?? '').trim();
  if (!id) {
    throw new Error('Habit ID cannot be empty.');
  }
  const reminderTime = /^\d{2}:\d{2}$/.test(tracker.reminderTime || '')
    ? tracker.reminderTime
    : '21:00';
  return {
    ...tracker,
    id,
    title,
    icon: (tracker.icon ?? '').trim().slice(0, 32) || '✨',
    sortOrder:
      Number.isFinite(tracker.sortOrder) && tracker.sortOrder >= 0
        ? Math.floor(tracker.sortOrder)
        : 0,
    targetCount:
      Number.isFinite(tracker.targetCount) && tracker.targetCount >= 1
        ? Math.min(1000, Math.floor(tracker.targetCount))
        : 1,
    weeklyTarget: Number.isFinite(tracker.weeklyTarget)
      ? Math.max(0, Math.min(7, Math.floor(tracker.weeklyTarget)))
      : 7,
    defaultFocusMinutes: Number.isFinite(tracker.defaultFocusMinutes)
      ? Math.max(5, Math.min(180, Math.floor(tracker.defaultFocusMinutes)))
      : 25,
    reminderEnabled: Boolean(tracker.reminderEnabled),
    reminderTime,
    isArchived: Boolean(tracker.isArchived),
    updatedAt: now,
    deviceId,
  };
}

export async function getOrCreateDeviceIdInsideTx(): Promise<string> {
  const existing = await db.preferences.get(SYNC_META_DEVICE_ID);
  if (existing?.value && /^[a-zA-Z0-9_-]{4,128}$/.test(existing.value)) {
    return existing.value;
  }
  const generated = `dev_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  await db.preferences.put({ key: SYNC_META_DEVICE_ID, value: generated });
  return generated;
}

export async function getOrCreateDeviceId(): Promise<string> {
  return db.transaction('rw', db.preferences, () => getOrCreateDeviceIdInsideTx());
}

export async function getSyncMetaValue(key: string): Promise<string | null> {
  const row = await db.preferences.get(key);
  return row ? row.value : null;
}

export async function setSyncMetaValues(values: Record<string, string | null>): Promise<void> {
  const puts: PrefRecord[] = [];
  const deletes: string[] = [];
  for (const [key, val] of Object.entries(values)) {
    if (val === null) deletes.push(key);
    else puts.push({ key, value: val });
  }
  await db.transaction('rw', db.preferences, async () => {
    if (puts.length > 0) await db.preferences.bulkPut(puts);
    if (deletes.length > 0) await db.preferences.bulkDelete(deletes);
  });
}

function syncKey(entityType: SyncEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

async function enqueueSyncMutationInsideTx(
  entityType: SyncEntityType,
  entityId: string,
  action: 'upsert' | 'delete',
  updatedAt: number,
  deviceId: string
): Promise<void> {
  const opKey = syncKey(entityType, entityId);
  const ownerRow = await db.preferences.get(SYNC_META_OWNER_UID);
  const ownerUid = ownerRow?.value || null;

  if (action === 'delete') {
    await db.tombstones.put({
      key: opKey,
      entityType,
      entityId,
      deletedAt: updatedAt,
      updatedAt,
      deviceId,
    });
  } else {
    await db.tombstones.delete(opKey);
  }

  await db.syncQueue.put({
    opKey,
    entityType,
    entityId,
    action,
    updatedAt,
    deviceId,
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    ownerUid,
  });
}

export function buildStarterTrackers(): Tracker[] {
  return [
    {
      id: 'sample_mindful',
      title: 'Morning Walk',
      icon: '🌱',
      sortOrder: 0,
      accentColor: null,
      type: 'good',
      frequencyType: 'daily',
      targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
      targetCount: 1,
      timeOfDay: 'morning',
      weeklyTarget: 7,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '08:00',
      pausedUntilDate: null,
      defaultFocusMinutes: 25,
    },
    {
      id: 'sobriety',
      title: 'Smoke-Free',
      icon: '🚭',
      sortOrder: 1,
      accentColor: null,
      type: 'bad',
      frequencyType: 'daily',
      targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
      targetCount: 1,
      timeOfDay: 'anytime',
      weeklyTarget: 7,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '21:00',
      pausedUntilDate: null,
      defaultFocusMinutes: 15,
    },
    {
      id: 'gym',
      title: 'Strength Training',
      icon: '🏋️‍♂️',
      sortOrder: 2,
      accentColor: null,
      type: 'good',
      frequencyType: 'weekly_quota',
      targetDays: 'MON,WED,FRI',
      targetCount: 1,
      timeOfDay: 'afternoon',
      weeklyTarget: 3,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '17:30',
      pausedUntilDate: null,
      defaultFocusMinutes: 45,
    },
    {
      id: 'gardening',
      title: 'Tend Garden',
      icon: '🌿',
      sortOrder: 3,
      accentColor: null,
      type: 'misc',
      frequencyType: 'custom_days',
      targetDays: 'WED,SAT,SUN',
      targetCount: 1,
      timeOfDay: 'afternoon',
      weeklyTarget: 3,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '16:00',
      pausedUntilDate: null,
      defaultFocusMinutes: 20,
    },
    {
      id: 'reading',
      title: 'Evening Reading',
      icon: '📚',
      sortOrder: 4,
      accentColor: null,
      type: 'good',
      frequencyType: 'daily',
      targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
      targetCount: 1,
      timeOfDay: 'evening',
      weeklyTarget: 7,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '21:00',
      pausedUntilDate: null,
      defaultFocusMinutes: 30,
    },
    {
      id: 'water',
      title: 'Hydration',
      icon: '💧',
      sortOrder: 5,
      accentColor: null,
      type: 'good',
      frequencyType: 'daily',
      targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
      targetCount: 8,
      timeOfDay: 'anytime',
      weeklyTarget: 7,
      isArchived: false,
      reminderEnabled: false,
      reminderTime: '14:00',
      pausedUntilDate: null,
      defaultFocusMinutes: 15,
    },
  ];
}

export function buildSampleMindfulEntries(today: string): HabitEntry[] {
  const sampleNotes = [
    { mood: '😊', text: 'Crisp morning air along the park loop. Felt clear-headed all morning.' },
    { mood: '⚡', text: 'Picked up the pace for the last 10 minutes — great energy boost.' },
    { mood: '🧘', text: 'Left my phone in my pocket and just listened to the neighborhood waking up.' },
    { mood: '🎯', text: 'Walked before opening email. Best way to protect morning focus.' },
    { mood: '🌧️', text: 'Light drizzle today, kept it short around the block anyway.' },
    { mood: '😊', text: 'Double walk — morning loop plus an afternoon reset.' },
  ];

  const entries: HabitEntry[] = [];
  // ~45 days ending yesterday so today is ready for the user's first check-in
  for (let offset = 45; offset >= 1; offset--) {
    const dateString = addDays(today, -offset);
    // Realistic organic skips (~18% miss rate, recent 6-day streak intact)
    const keep =
      offset <= 6 ||
      (offset !== 8 &&
        offset !== 14 &&
        offset !== 21 &&
        offset !== 27 &&
        offset !== 34 &&
        offset !== 41);

    if (!keep) continue;

    const count = offset % 11 === 0 ? 2 : 1;
    const noteObj = offset % 3 === 0 ? sampleNotes[offset % sampleNotes.length] : null;
    const moodOnly = !noteObj && offset % 2 === 0 ? sampleNotes[offset % sampleNotes.length].mood : null;

    entries.push({
      trackerId: 'sample_mindful',
      dateString,
      count,
      timestamp: new Date(`${dateString}T08:15:00`).getTime(),
      notes: noteObj
        ? formatNotesWithMood(noteObj.mood, noteObj.text)
        : moodOnly
        ? formatNotesWithMood(moodOnly, '')
        : null,
    });
  }
  return entries;
}

export async function initializeDatabase(options?: {
  seedOnEmpty?: boolean;
}): Promise<{
  trackers: Tracker[];
  entries: HabitEntry[];
  preferences: PreferencesMap;
  snapshots: LocalSnapshot[];
}> {
  const seedOnEmpty = options?.seedOnEmpty ?? true;
  const existingTrackers = await db.trackers.orderBy('sortOrder').toArray();
  const prefRows = await db.preferences.toArray();
  const userPrefRows = prefRows.filter((row) => !row.key.startsWith('__sync_'));
  const prefs: PreferencesMap = { ...DEFAULT_PREFERENCES };
  for (const row of userPrefRows) {
    if (row.key in prefs) {
      (prefs as unknown as Record<string, string>)[row.key] = row.value;
    }
  }

  if (existingTrackers.length === 0 && userPrefRows.length === 0) {
    if (!seedOnEmpty) {
      const cleanInitialPrefs: PreferencesMap = {
        ...DEFAULT_PREFERENCES,
        selected_tracker_id: '',
        demo_banner_dismissed: 'true',
        has_seen_onboarding: 'false',
      };
      await db.transaction('rw', db.preferences, async () => {
        await getOrCreateDeviceIdInsideTx();
        const rows = Object.entries(cleanInitialPrefs).map(([key, value]) => ({
          key,
          value,
        }));
        await db.preferences.bulkPut(rows);
      });
      const snapshots = await db.snapshots.orderBy('createdAt').reverse().toArray();
      return { trackers: [], entries: [], preferences: cleanInitialPrefs, snapshots };
    }

    const today = getEffectiveTodayDate(0);
    const now = Date.now();
    const starters = buildStarterTrackers().map((t) => ({
      ...t,
      createdDate: t.id === 'sample_mindful' ? addDays(today, -45) : today,
      updatedAt: now,
    }));
    const sampleEntries = buildSampleMindfulEntries(today).map((e) => ({
      ...e,
      updatedAt: now,
    }));

    await db.transaction('rw', db.trackers, db.entries, db.preferences, async () => {
      await getOrCreateDeviceIdInsideTx();
      await db.trackers.bulkPut(starters);
      await db.entries.bulkAdd(sampleEntries);
      const initialPrefs = Object.entries(DEFAULT_PREFERENCES).map(([key, value]) => ({
        key,
        value,
      }));
      await db.preferences.bulkPut(initialPrefs);
    });

    const entries = await db.entries.toArray();
    const snapshots = await db.snapshots.orderBy('createdAt').reverse().toArray();
    return { trackers: starters, entries, preferences: { ...DEFAULT_PREFERENCES }, snapshots };
  }

  const entries = await db.entries.toArray();
  const snapshots = await db.snapshots.orderBy('createdAt').reverse().toArray();
  return { trackers: existingTrackers, entries, preferences: prefs, snapshots };
}

export async function applyOnboardingSelection(
  selection: OnboardingSelection
): Promise<void> {
  const today = getEffectiveTodayDate(0);
  const now = Date.now();
  const allStarters = buildStarterTrackers();

  try {
    await db.transaction(
      'rw',
      db.trackers,
      db.entries,
      db.preferences,
      db.syncQueue,
      db.tombstones,
      async () => {
        const deviceId = await getOrCreateDeviceIdInsideTx();
        const existingTrackers = await db.trackers.orderBy('sortOrder').toArray();
        const currentSelected = (await db.preferences.get('selected_tracker_id'))?.value || '';

        if (selection.mode === 'sample') {
          const sampleTemplate = allStarters.find((t) => t.id === 'sample_mindful')!;
          const existingSample = existingTrackers.find((t) => t.id === 'sample_mindful');
          const sampleTracker: Tracker = {
            ...sampleTemplate,
            sortOrder:
              existingSample?.sortOrder ??
              existingTrackers.reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1,
            createdDate: addDays(today, -45),
            updatedAt: now,
            deviceId,
          };
          const sampleEntries = buildSampleMindfulEntries(today).map((e) => ({
            ...e,
            updatedAt: now,
            deviceId,
          }));

          await db.entries.where('trackerId').equals('sample_mindful').delete();
          await db.trackers.put(sampleTracker);
          await db.entries.bulkAdd(sampleEntries);
          await enqueueSyncMutationInsideTx('tracker', sampleTracker.id, 'upsert', now, deviceId);
          for (const e of sampleEntries) {
            await enqueueSyncMutationInsideTx(
              'entry',
              `${e.trackerId}__${e.dateString}`,
              'upsert',
              now,
              deviceId
            );
          }

          const nextSelected = currentSelected || 'sample_mindful';
          await db.preferences.bulkPut([
            { key: 'has_seen_onboarding', value: 'true' },
            { key: 'demo_banner_dismissed', value: 'false' },
            { key: 'selected_tracker_id', value: nextSelected },
          ]);
          await enqueueSyncMutationInsideTx('preference', 'demo_banner_dismissed', 'upsert', now, deviceId);
          await enqueueSyncMutationInsideTx('preference', 'selected_tracker_id', 'upsert', now, deviceId);
          return;
        }

        if (selection.mode === 'starters') {
          const cleanTemplates = allStarters.map((t) =>
            t.id === 'sample_mindful' ? { ...t, id: 'starter_walk' } : t
          );
          const requestedIds =
            selection.starterIds && selection.starterIds.length > 0
              ? selection.starterIds
              : ['starter_walk', 'water', 'reading'];
          const toInsert = filterSafeStarterInsertions(
            cleanTemplates,
            requestedIds,
            existingTrackers,
            today,
            now,
            deviceId
          );
          if (toInsert.length > 0) {
            await db.trackers.bulkPut(toInsert);
            for (const t of toInsert) {
              await enqueueSyncMutationInsideTx('tracker', t.id, 'upsert', now, deviceId);
            }
          }
          const nextSelected =
            currentSelected && existingTrackers.some((t) => t.id === currentSelected)
              ? currentSelected
              : toInsert[0]?.id ?? existingTrackers[0]?.id ?? '';

          await db.preferences.bulkPut([
            { key: 'has_seen_onboarding', value: 'true' },
            { key: 'demo_banner_dismissed', value: 'true' },
            { key: 'selected_tracker_id', value: nextSelected },
          ]);
          await enqueueSyncMutationInsideTx('preference', 'demo_banner_dismissed', 'upsert', now, deviceId);
          await enqueueSyncMutationInsideTx('preference', 'selected_tracker_id', 'upsert', now, deviceId);
          return;
        }

        // Clean Start: preserve any existing trackers untouched; zero demo seeding
        const nextSelected =
          currentSelected && existingTrackers.some((t) => t.id === currentSelected)
            ? currentSelected
            : existingTrackers.find((t) => !t.isArchived)?.id ?? existingTrackers[0]?.id ?? '';
        await db.preferences.bulkPut([
          { key: 'has_seen_onboarding', value: 'true' },
          { key: 'demo_banner_dismissed', value: 'true' },
          { key: 'selected_tracker_id', value: nextSelected },
        ]);
        await enqueueSyncMutationInsideTx('preference', 'demo_banner_dismissed', 'upsert', now, deviceId);
        await enqueueSyncMutationInsideTx('preference', 'selected_tracker_id', 'upsert', now, deviceId);
      }
    );
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to complete setup.');
  }
  notifyLocalMutation();
}

export async function setPreference<K extends keyof PreferencesMap>(
  key: K,
  value: PreferencesMap[K]
): Promise<void> {
  const stringValue = String(value);
  try {
    await db.transaction(
      'rw',
      db.preferences,
      db.syncQueue,
      db.tombstones,
      async () => {
        await db.preferences.put({ key, value: stringValue });
        if (SYNCABLE_PREFERENCE_KEYS.has(key)) {
          const deviceId = await getOrCreateDeviceIdInsideTx();
          await enqueueSyncMutationInsideTx('preference', key, 'upsert', Date.now(), deviceId);
        }
      }
    );
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save preference.');
  }
  if (SYNCABLE_PREFERENCE_KEYS.has(key)) {
    notifyLocalMutation();
  }
}

export async function setPreferencesBulk(
  updates: Partial<PreferencesMap>
): Promise<void> {
  const rows = Object.entries(updates)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({
      key,
      value: String(value),
    }));
  if (rows.length === 0) return;

  let touchedSyncable = false;
  try {
    await db.transaction(
      'rw',
      db.preferences,
      db.syncQueue,
      db.tombstones,
      async () => {
        await db.preferences.bulkPut(rows);
        const deviceId = await getOrCreateDeviceIdInsideTx();
        const now = Date.now();
        for (const row of rows) {
          if (SYNCABLE_PREFERENCE_KEYS.has(row.key)) {
            touchedSyncable = true;
            await enqueueSyncMutationInsideTx('preference', row.key, 'upsert', now, deviceId);
          }
        }
      }
    );
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save preferences.');
  }
  if (touchedSyncable) {
    notifyLocalMutation();
  }
}

export async function persistFocusSessionState(
  session: FocusSessionState | null
): Promise<void> {
  return setPreference(
    'active_focus_session_json',
    session ? JSON.stringify(session) : ''
  );
}

// Serialized mutation queue ensures concurrent check-ins, journal edits, deletions,
// and Undo operations execute strictly in FIFO order against persisted Dexie state.
let entryMutationQueue: Promise<unknown> = Promise.resolve();

function serializeEntryMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = entryMutationQueue.then(task, task);
  entryMutationQueue = next.catch(() => undefined);
  return next;
}

async function upsertEntryInsideTx(
  trackerId: string,
  dateString: string,
  count: number,
  notes: string | null,
  existing?: HabitEntry
): Promise<HabitEntry | null> {
  const normalizedCount = Math.max(0, count);
  const hasNotes = Boolean(notes && notes.trim());
  const deviceId = await getOrCreateDeviceIdInsideTx();
  const now = Date.now();
  const entryEntityId = `${trackerId}__${dateString}`;

  if (normalizedCount <= 0 && !hasNotes) {
    if (existing?.id !== undefined) {
      await db.entries.delete(existing.id);
      await enqueueSyncMutationInsideTx('entry', entryEntityId, 'delete', now, deviceId);
    }
    return null;
  }

  if (existing?.id !== undefined) {
    const updated: HabitEntry = {
      ...existing,
      count: normalizedCount,
      notes,
      timestamp: now,
      updatedAt: now,
      deviceId,
    };
    await db.entries.put(updated);
    await enqueueSyncMutationInsideTx('entry', entryEntityId, 'upsert', now, deviceId);
    return updated;
  }

  const created: HabitEntry = {
    trackerId,
    dateString,
    count: normalizedCount,
    notes,
    timestamp: now,
    updatedAt: now,
    deviceId,
  };
  const id = await db.entries.add(created);
  await enqueueSyncMutationInsideTx('entry', entryEntityId, 'upsert', now, deviceId);
  return { ...created, id };
}

export async function upsertHabitEntry(
  trackerId: string,
  dateString: string,
  count: number,
  notes: string | null
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  validateEntryKey(trackerId, dateString);
  if (!Number.isFinite(count) || count < 0) {
    throw new Error('Check-in count must be zero or a positive number.');
  }
  const safeCount = Math.min(10000, Math.floor(count));
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const entry = await upsertEntryInsideTx(
            trackerId,
            dateString,
            safeCount,
            notes,
            existing
          );
          const entries = await db.entries.toArray();
          return { entry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save habit entry.');
  }
}

export async function quickCheckInEntry(
  trackerId: string,
  dateString: string,
  moodOverride?: string | null
): Promise<{
  entry: HabitEntry;
  prevEntry: HabitEntry | null;
  entries: HabitEntry[];
}> {
  validateEntryKey(trackerId, dateString);
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const prevEntry: HabitEntry | null = existing ? { ...existing } : null;
          const nextCount = Math.min(10000, (existing?.count ?? 0) + 1);
          let nextNotes = existing?.notes ?? null;
          if (moodOverride !== undefined && moodOverride !== null) {
            const parsed = parseMoodFromNotes(existing?.notes);
            nextNotes = formatNotesWithMood(moodOverride, parsed.text);
          }
          const saved = await upsertEntryInsideTx(
            trackerId,
            dateString,
            nextCount,
            nextNotes,
            existing
          );
          if (!saved) {
            throw new Error('Failed to persist check-in entry.');
          }
          const entries = await db.entries.toArray();
          return { entry: saved, prevEntry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to record check-in.');
  }
}

async function restoreEntryInsideTx(
  trackerId: string,
  dateString: string,
  prevEntry: HabitEntry | null,
  now: number,
  deviceId: string
): Promise<HabitEntry | null> {
  const current = await db.entries
    .where('[trackerId+dateString]')
    .equals([trackerId, dateString])
    .first();
  const entityId = `${trackerId}__${dateString}`;

  if (!prevEntry) {
    if (current?.id !== undefined) {
      await db.entries.delete(current.id);
      await enqueueSyncMutationInsideTx('entry', entityId, 'delete', now, deviceId);
    }
    return null;
  }

  if (current?.id !== undefined) {
    const restoredEntry: HabitEntry = {
      ...prevEntry,
      id: current.id,
      updatedAt: now,
      deviceId,
    };
    await db.entries.put(restoredEntry);
    await enqueueSyncMutationInsideTx('entry', entityId, 'upsert', now, deviceId);
    return restoredEntry;
  }

  const toAdd: HabitEntry = {
    trackerId: prevEntry.trackerId,
    dateString: prevEntry.dateString,
    count: prevEntry.count,
    timestamp: prevEntry.timestamp,
    notes: prevEntry.notes,
    updatedAt: now,
    deviceId,
  };
  const id = await db.entries.add(toAdd);
  await enqueueSyncMutationInsideTx('entry', entityId, 'upsert', now, deviceId);
  return { ...toAdd, id };
}

export async function stepHabitEntryCount(
  trackerId: string,
  dateString: string,
  delta: number
): Promise<{
  entry: HabitEntry | null;
  prevEntry: HabitEntry | null;
  entries: HabitEntry[];
}> {
  validateEntryKey(trackerId, dateString);
  if (!Number.isFinite(delta)) {
    throw new Error('Count adjustment must be a valid number.');
  }
  const intDelta = Math.trunc(delta);
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const prevEntry: HabitEntry | null = existing ? { ...existing } : null;
          const nextCount = Math.max(
            0,
            Math.min(10000, (existing?.count ?? 0) + intDelta)
          );
          const saved = await upsertEntryInsideTx(
            trackerId,
            dateString,
            nextCount,
            existing?.notes ?? null,
            existing
          );
          const entries = await db.entries.toArray();
          return { entry: saved, prevEntry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to update today check-in count.');
  }
}

export async function batchCompleteEntries(
  targets: Array<{ trackerId: string; targetCount: number }>,
  dateString: string
): Promise<{
  completedCount: number;
  prevEntries: Array<{ trackerId: string; prevEntry: HabitEntry | null }>;
  entries: HabitEntry[];
}> {
  if (!isValidDateKey(dateString)) {
    throw new Error(`Invalid entry date "${dateString}".`);
  }
  const uniqueTargets = new Map<string, number>();
  for (const item of targets) {
    if (!item.trackerId || !item.trackerId.trim()) continue;
    const safeTarget = Math.max(
      1,
      Math.min(10000, Math.floor(item.targetCount || 1))
    );
    uniqueTargets.set(item.trackerId, safeTarget);
  }
  if (uniqueTargets.size === 0) {
    return {
      completedCount: 0,
      prevEntries: [],
      entries: await db.entries.toArray(),
    };
  }

  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const prevEntries: Array<{
            trackerId: string;
            prevEntry: HabitEntry | null;
          }> = [];
          let completedCount = 0;

          for (const [trackerId, safeTarget] of uniqueTargets.entries()) {
            const existing = await db.entries
              .where('[trackerId+dateString]')
              .equals([trackerId, dateString])
              .first();
            const currentCount = existing?.count ?? 0;
            if (currentCount >= safeTarget) continue;

            prevEntries.push({
              trackerId,
              prevEntry: existing ? { ...existing } : null,
            });
            await upsertEntryInsideTx(
              trackerId,
              dateString,
              safeTarget,
              existing?.notes ?? null,
              existing
            );
            completedCount++;
          }

          const entries = await db.entries.toArray();
          return { completedCount, prevEntries, entries };
        }
      )
    );
    if (result.completedCount > 0) {
      notifyLocalMutation();
    }
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to complete scheduled habits.');
  }
}

export async function undoEntryMutation(
  trackerId: string,
  dateString: string,
  prevEntry: HabitEntry | null
): Promise<{ restoredEntry: HabitEntry | null; entries: HabitEntry[] }> {
  validateEntryKey(trackerId, dateString);
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const deviceId = await getOrCreateDeviceIdInsideTx();
          const now = Date.now();
          const restoredEntry = await restoreEntryInsideTx(
            trackerId,
            dateString,
            prevEntry,
            now,
            deviceId
          );
          const entries = await db.entries.toArray();
          return { restoredEntry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to undo check-in.');
  }
}

export async function undoBatchEntryMutations(
  dateString: string,
  restores: Array<{ trackerId: string; prevEntry: HabitEntry | null }>
): Promise<{ entries: HabitEntry[] }> {
  if (!isValidDateKey(dateString)) {
    throw new Error(`Invalid entry date "${dateString}".`);
  }
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const deviceId = await getOrCreateDeviceIdInsideTx();
          const now = Date.now();
          for (const item of restores) {
            await restoreEntryInsideTx(
              item.trackerId,
              dateString,
              item.prevEntry,
              now,
              deviceId
            );
          }
          const entries = await db.entries.toArray();
          return { entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to undo batch check-in.');
  }
}

export async function saveJournalEntry(
  trackerId: string,
  dateString: string,
  notes: string | null
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  validateEntryKey(trackerId, dateString);
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const preservedCount = existing?.count ?? 0;
          const entry = await upsertEntryInsideTx(
            trackerId,
            dateString,
            preservedCount,
            notes,
            existing
          );
          const entries = await db.entries.toArray();
          return { entry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save journal entry.');
  }
}

export async function toggleEntryMood(
  trackerId: string,
  dateString: string,
  emoji: string
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  validateEntryKey(trackerId, dateString);
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const parsed = parseMoodFromNotes(existing?.notes);
          const nextMood = parsed.mood === emoji ? null : emoji;
          const nextNotes = formatNotesWithMood(nextMood, parsed.text);
          const entry = await upsertEntryInsideTx(
            trackerId,
            dateString,
            existing?.count ?? 0,
            nextNotes,
            existing
          );
          const entries = await db.entries.toArray();
          return { entry, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to update mood tag.');
  }
}

export async function recordFocusCompletionEntry(
  trackerId: string,
  dateString: string,
  minutes: number
): Promise<{ entry: HabitEntry; entries: HabitEntry[] }> {
  validateEntryKey(trackerId, dateString);
  const safeMinutes = Math.max(1, Math.round(Number.isFinite(minutes) ? minutes : 1));
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries
            .where('[trackerId+dateString]')
            .equals([trackerId, dateString])
            .first();
          const parsed = parseMoodFromNotes(existing?.notes);
          const appendedText = parsed.text
            ? `${parsed.text}\nFocused ${safeMinutes}m`
            : `Completed ${safeMinutes}m focus session`;
          const nextNotes = formatNotesWithMood(parsed.mood ?? '🎯', appendedText);
          const saved = await upsertEntryInsideTx(
            trackerId,
            dateString,
            (existing?.count ?? 0) + 1,
            nextNotes,
            existing
          );
          if (!saved) {
            throw new Error('Failed to persist focus completion entry.');
          }
          const entries = await db.entries.toArray();
          return { entry: saved, entries };
        }
      )
    );
    notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to record focus completion.');
  }
}

export async function completeFocusSessionAtomically(params: {
  trackerId: string;
  dateString: string;
  minutes: number;
  completionCount?: number;
  nextSession: FocusSessionState;
}): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  const { trackerId, dateString, minutes, completionCount = 1, nextSession } = params;
  validateEntryKey(trackerId, dateString);
  const safeMinutes = Math.max(1, Math.round(Number.isFinite(minutes) ? minutes : 1));
  const safeIncrement = Math.max(1, Math.floor(completionCount));

  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        [db.trackers, db.entries, db.preferences, db.syncQueue, db.tombstones],
        async () => {
          const trackerExists = await db.trackers.get(trackerId);
          let saved: HabitEntry | null = null;
          if (trackerExists) {
            const existing = await db.entries
              .where('[trackerId+dateString]')
              .equals([trackerId, dateString])
              .first();
            const parsed = parseMoodFromNotes(existing?.notes);
            const focusNote =
              safeIncrement > 1
                ? `Completed ${safeIncrement}× ${safeMinutes}m focus sessions`
                : parsed.text
                ? `Focused ${safeMinutes}m`
                : `Completed ${safeMinutes}m focus session`;
            const appendedText = parsed.text ? `${parsed.text}\n${focusNote}` : focusNote;
            const nextNotes = formatNotesWithMood(parsed.mood ?? '🎯', appendedText);
            saved = await upsertEntryInsideTx(
              trackerId,
              dateString,
              (existing?.count ?? 0) + safeIncrement,
              nextNotes,
              existing
            );
          }

          await db.preferences.put({
            key: 'active_focus_session_json',
            value: JSON.stringify(nextSession),
          });

          const entries = await db.entries.toArray();
          return { entry: saved, entries };
        }
      )
    );
    if (result.entry) {
      notifyLocalMutation();
    }
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save completed focus session.');
  }
}

export async function deleteHabitEntry(
  entryId: number
): Promise<{ deleted: boolean; entries: HabitEntry[] }> {
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.entries.get(entryId);
          if (!existing) {
            return { deleted: false, entries: await db.entries.toArray() };
          }
          const deviceId = await getOrCreateDeviceIdInsideTx();
          const now = Date.now();
          await db.entries.delete(entryId);
          await enqueueSyncMutationInsideTx(
            'entry',
            `${existing.trackerId}__${existing.dateString}`,
            'delete',
            now,
            deviceId
          );
          const entries = await db.entries.toArray();
          return { deleted: true, entries };
        }
      )
    );
    if (result.deleted) notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to delete log entry.');
  }
}

export async function saveTrackerRecord(tracker: Tracker): Promise<Tracker[]> {
  try {
    const trackers = await db.transaction(
      'rw',
      db.trackers,
      db.preferences,
      db.syncQueue,
      db.tombstones,
      async () => {
        const deviceId = await getOrCreateDeviceIdInsideTx();
        const now = Date.now();
        const stamped = normalizeTrackerForWrite(tracker, now, deviceId);
        await db.trackers.put(stamped);
        await enqueueSyncMutationInsideTx('tracker', stamped.id, 'upsert', now, deviceId);
        return db.trackers.orderBy('sortOrder').toArray();
      }
    );
    notifyLocalMutation();
    return trackers;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save habit.');
  }
}

export async function saveTrackersBulk(items: Tracker[]): Promise<Tracker[]> {
  if (items.length === 0) {
    return db.trackers.orderBy('sortOrder').toArray();
  }
  try {
    const trackers = await db.transaction(
      'rw',
      db.trackers,
      db.preferences,
      db.syncQueue,
      db.tombstones,
      async () => {
        const deviceId = await getOrCreateDeviceIdInsideTx();
        const now = Date.now();
        const stamped = items.map((t) => normalizeTrackerForWrite(t, now, deviceId));
        await db.trackers.bulkPut(stamped);
        for (const t of stamped) {
          await enqueueSyncMutationInsideTx('tracker', t.id, 'upsert', now, deviceId);
        }
        return db.trackers.orderBy('sortOrder').toArray();
      }
    );
    notifyLocalMutation();
    return trackers;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save habits.');
  }
}

export async function deleteTrackerAndEntries(
  trackerId: string
): Promise<{ deleted: boolean; trackers: Tracker[]; entries: HabitEntry[] }> {
  try {
    const result = await serializeEntryMutation(() =>
      db.transaction(
        'rw',
        db.trackers,
        db.entries,
        db.preferences,
        db.syncQueue,
        db.tombstones,
        async () => {
          const existing = await db.trackers.get(trackerId);
          if (!existing) {
            return {
              deleted: false,
              trackers: await db.trackers.orderBy('sortOrder').toArray(),
              entries: await db.entries.toArray(),
            };
          }
          const deviceId = await getOrCreateDeviceIdInsideTx();
          const now = Date.now();
          const ownedEntries = await db.entries
            .where('trackerId')
            .equals(trackerId)
            .toArray();
          await db.entries.where('trackerId').equals(trackerId).delete();
          await db.trackers.delete(trackerId);
          await enqueueSyncMutationInsideTx('tracker', trackerId, 'delete', now, deviceId);
          for (const e of ownedEntries) {
            await enqueueSyncMutationInsideTx(
              'entry',
              `${e.trackerId}__${e.dateString}`,
              'delete',
              now,
              deviceId
            );
          }
          const trackers = await db.trackers.orderBy('sortOrder').toArray();
          const entries = await db.entries.toArray();
          return { deleted: true, trackers, entries };
        }
      )
    );
    if (result.deleted) notifyLocalMutation();
    return result;
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to delete habit and its history.');
  }
}

export interface UndoMutationRecord {
  token: number;
  trackerId: string;
  trackerTitle: string;
  dateString: string;
  prevEntry: HabitEntry | null;
  batchRestores?: Array<{ trackerId: string; prevEntry: HabitEntry | null }>;
  label?: string;
}

export function createCheckInUndoCoordinator() {
  let currentUndo: UndoMutationRecord | null = null;
  let inFlightCheckIns = 0;
  let undoInFlight = false;
  let nextToken = 0;

  return {
    getUndo(): UndoMutationRecord | null {
      return currentUndo;
    },
    clearUndo(expectedToken?: number): boolean {
      if (!currentUndo) return false;
      if (expectedToken !== undefined && currentUndo.token !== expectedToken) {
        return false;
      }
      currentUndo = null;
      return true;
    },
    invalidateForEntry(trackerId: string, dateString?: string): void {
      if (!currentUndo) return;
      const matchesSingle =
        currentUndo.trackerId === trackerId &&
        (dateString === undefined || currentUndo.dateString === dateString);
      const matchesBatch =
        Boolean(currentUndo.batchRestores?.some((item) => item.trackerId === trackerId)) &&
        (dateString === undefined || currentUndo.dateString === dateString);
      if (matchesSingle || matchesBatch) {
        currentUndo = null;
      }
    },
    async checkIn(
      tracker: Pick<Tracker, 'id' | 'title'>,
      dateString: string,
      moodOverride?: string | null
    ): Promise<{
      entry: HabitEntry;
      prevEntry: HabitEntry | null;
      entries: HabitEntry[];
      undoRecord: UndoMutationRecord | null;
    }> {
      const token = ++nextToken;
      inFlightCheckIns++;
      try {
        const result = await quickCheckInEntry(tracker.id, dateString, moodOverride);
        if (token === nextToken) {
          currentUndo = {
            token,
            trackerId: tracker.id,
            trackerTitle: tracker.title,
            dateString,
            prevEntry: result.prevEntry,
          };
        }
        return {
          ...result,
          undoRecord: currentUndo,
        };
      } finally {
        inFlightCheckIns--;
      }
    },
    async step(
      tracker: Pick<Tracker, 'id' | 'title'>,
      dateString: string,
      delta: number
    ): Promise<{
      entry: HabitEntry | null;
      prevEntry: HabitEntry | null;
      entries: HabitEntry[];
      undoRecord: UndoMutationRecord | null;
    }> {
      const token = ++nextToken;
      inFlightCheckIns++;
      try {
        const result = await stepHabitEntryCount(tracker.id, dateString, delta);
        if (token === nextToken) {
          currentUndo = {
            token,
            trackerId: tracker.id,
            trackerTitle: tracker.title,
            dateString,
            prevEntry: result.prevEntry,
            label:
              delta < 0
                ? `Removed 1 check-in from ${tracker.title} for today`
                : `Logged ${tracker.title} for today`,
          };
        }
        return {
          ...result,
          undoRecord: currentUndo,
        };
      } finally {
        inFlightCheckIns--;
      }
    },
    async batchCheckIn(
      trackers: Array<Pick<Tracker, 'id' | 'title' | 'targetCount'>>,
      dateString: string
    ): Promise<{
      completedCount: number;
      entries: HabitEntry[];
      undoRecord: UndoMutationRecord | null;
    }> {
      const token = ++nextToken;
      inFlightCheckIns++;
      try {
        const result = await batchCompleteEntries(
          trackers.map((t) => ({ trackerId: t.id, targetCount: t.targetCount })),
          dateString
        );
        if (result.completedCount > 0 && token === nextToken) {
          currentUndo = {
            token,
            trackerId: trackers[0]?.id ?? '',
            trackerTitle: `${result.completedCount} habit${result.completedCount === 1 ? '' : 's'}`,
            dateString,
            prevEntry: null,
            batchRestores: result.prevEntries,
            label: `Completed ${result.completedCount} due habit${result.completedCount === 1 ? '' : 's'} for today`,
          };
        }
        return {
          completedCount: result.completedCount,
          entries: result.entries,
          undoRecord: result.completedCount > 0 ? currentUndo : null,
        };
      } finally {
        inFlightCheckIns--;
      }
    },
    async undo(): Promise<{
      restoredEntry: HabitEntry | null;
      entries: HabitEntry[];
      undoneRecord: UndoMutationRecord;
    } | null> {
      if (undoInFlight || inFlightCheckIns > 0 || !currentUndo) {
        return null;
      }
      const record = currentUndo;
      undoInFlight = true;
      currentUndo = null;
      try {
        if (record.batchRestores && record.batchRestores.length > 0) {
          const result = await undoBatchEntryMutations(
            record.dateString,
            record.batchRestores
          );
          return {
            restoredEntry: null,
            entries: result.entries,
            undoneRecord: record,
          };
        }
        const result = await undoEntryMutation(
          record.trackerId,
          record.dateString,
          record.prevEntry
        );
        return {
          ...result,
          undoneRecord: record,
        };
      } catch (err) {
        if (nextToken === record.token) {
          currentUndo = record;
        }
        throw err;
      } finally {
        undoInFlight = false;
      }
    },
  };
}

export async function clearDemoData(): Promise<void> {
  await db.transaction(
    'rw',
    db.trackers,
    db.entries,
    db.preferences,
    db.syncQueue,
    db.tombstones,
    async () => {
      const deviceId = await getOrCreateDeviceIdInsideTx();
      const now = Date.now();
      const demoEntries = await db.entries
        .where('trackerId')
        .equals('sample_mindful')
        .toArray();
      await db.entries.where('trackerId').equals('sample_mindful').delete();
      await db.trackers.delete('sample_mindful');
      await enqueueSyncMutationInsideTx('tracker', 'sample_mindful', 'delete', now, deviceId);
      for (const e of demoEntries) {
        await enqueueSyncMutationInsideTx(
          'entry',
          `${e.trackerId}__${e.dateString}`,
          'delete',
          now,
          deviceId
        );
      }
      await db.preferences.put({ key: 'demo_banner_dismissed', value: 'true' });
      await enqueueSyncMutationInsideTx('preference', 'demo_banner_dismissed', 'upsert', now, deviceId);
      const remaining = await db.trackers.orderBy('sortOrder').toArray();
      const nextId = remaining.find((t) => !t.isArchived)?.id ?? remaining[0]?.id ?? '';
      await db.preferences.put({ key: 'selected_tracker_id', value: nextId });
      await enqueueSyncMutationInsideTx('preference', 'selected_tracker_id', 'upsert', now, deviceId);
    }
  );
  notifyLocalMutation();
}

export async function reloadDemoHabit(): Promise<void> {
  const today = getEffectiveTodayDate(0);
  const now = Date.now();
  const starterBase = buildStarterTrackers()[0];
  const sampleEntriesBase = buildSampleMindfulEntries(today);

  await db.transaction(
    'rw',
    db.trackers,
    db.entries,
    db.preferences,
    db.syncQueue,
    db.tombstones,
    async () => {
      const deviceId = await getOrCreateDeviceIdInsideTx();
      const starter: Tracker = {
        ...starterBase,
        createdDate: addDays(today, -45),
        updatedAt: now,
        deviceId,
      };
      const sampleEntries = sampleEntriesBase.map((e) => ({
        ...e,
        updatedAt: now,
        deviceId,
      }));
      await db.entries.where('trackerId').equals('sample_mindful').delete();
      await db.trackers.put(starter);
      await db.entries.bulkAdd(sampleEntries);
      await enqueueSyncMutationInsideTx('tracker', starter.id, 'upsert', now, deviceId);
      for (const e of sampleEntries) {
        await enqueueSyncMutationInsideTx(
          'entry',
          `${e.trackerId}__${e.dateString}`,
          'upsert',
          now,
          deviceId
        );
      }
      await db.preferences.put({ key: 'selected_tracker_id', value: 'sample_mindful' });
      await db.preferences.put({ key: 'demo_banner_dismissed', value: 'false' });
      await enqueueSyncMutationInsideTx('preference', 'selected_tracker_id', 'upsert', now, deviceId);
      await enqueueSyncMutationInsideTx('preference', 'demo_banner_dismissed', 'upsert', now, deviceId);
    }
  );
  notifyLocalMutation();
}

export async function buildBackupPayload(): Promise<BackupPayload> {
  const trackers = await db.trackers.orderBy('sortOrder').toArray();
  const entries = await db.entries.toArray();
  const prefRows = await db.preferences.toArray();
  const preferences: Record<string, string> = {};
  for (const r of prefRows) {
    if (!r.key.startsWith('__sync_')) {
      preferences[r.key] = r.value;
    }
  }
  return {
    app: 'EtchaHabitBackup',
    version: 3,
    exported_at: new Date().toISOString(),
    deviceName: typeof navigator !== 'undefined' ? navigator.platform || 'Web Browser' : 'Web Browser',
    trackers,
    entries,
    preferences,
  };
}

function pickDefined<T>(...vals: T[]): T | undefined {
  for (const v of vals) {
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

function parseMaybeJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeDateString(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Support epoch days (e.g. Android LocalDate.toEpochDay() ~ 5000..100000), epoch seconds, or epoch ms
    const ms =
      raw > 1e12 ? raw : raw > 1e8 ? raw * 1000 : raw > 5000 ? raw * 86400000 : null;
    if (ms === null) return null;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const candidate = raw <= 1e8 ? d.toISOString().slice(0, 10) : formatLocalYmd(d);
      return isValidDateKey(candidate) ? candidate : null;
    }
    return null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Matches YYYY-MM-DD or YYYY/MM/DD or ISO string starting with YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    const candidate = `${y}-${m}-${d}`;
    return isValidDateKey(candidate) ? candidate : null;
  }
  // Matches DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    const candidate = `${y}-${m}-${d}`;
    return isValidDateKey(candidate) ? candidate : null;
  }
  // Numeric timestamp string
  if (/^\d{5,14}$/.test(trimmed)) {
    return normalizeDateString(Number(trimmed));
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const candidate = formatLocalYmd(parsed);
    return isValidDateKey(candidate) ? candidate : null;
  }
  return null;
}

export function mergeEntryNotes(
  baseNotes: string | null | undefined,
  incomingNotes: string | null | undefined
): string | null {
  const cleanBase = (baseNotes ?? '').trim();
  const cleanIncoming = (incomingNotes ?? '').trim();
  if (!cleanBase && !cleanIncoming) return null;
  if (!cleanBase) return incomingNotes ?? null;
  if (!cleanIncoming) return baseNotes ?? null;
  if (cleanBase === cleanIncoming) return baseNotes ?? incomingNotes ?? null;

  const baseMood = parseMoodFromNotes(cleanBase);
  const incomingMood = parseMoodFromNotes(cleanIncoming);
  const mood = incomingMood.mood || baseMood.mood || null;
  const textA = baseMood.text.trim();
  const textB = incomingMood.text.trim();

  let combinedText = '';
  if (!textA) combinedText = textB;
  else if (!textB) combinedText = textA;
  else if (textA === textB || textA.includes(textB)) combinedText = textA;
  else if (textB.includes(textA)) combinedText = textB;
  else combinedText = `${textA}\n\n${textB}`;

  const merged = formatNotesWithMood(mood, combinedText);
  return merged || null;
}

export function mergeTrackersForSyncOrImport(
  existing: Tracker,
  incoming: Tracker
): Tracker {
  const existingUpdated = existing.updatedAt ?? 0;
  const incomingUpdated = incoming.updatedAt ?? 0;
  const preferIncoming = incomingUpdated >= existingUpdated;

  const createdCandidates = [existing.createdDate, incoming.createdDate].filter(
    (d): d is string => Boolean(d && isValidDateKey(d))
  );
  const earliestCreated =
    createdCandidates.length > 0
      ? createdCandidates.sort((a, b) => a.localeCompare(b))[0]
      : undefined;

  let finalRanges = mergePauseRanges([
    ...(existing.pausedRanges ?? []),
    ...(incoming.pausedRanges ?? []),
  ]);
  const existingLegacyEnd =
    existing.pausedUntilDate && isValidDateKey(existing.pausedUntilDate)
      ? existing.pausedUntilDate
      : null;
  const existingLegacyStart =
    existing.pausedFromDate && isValidDateKey(existing.pausedFromDate)
      ? existing.pausedFromDate
      : existingLegacyEnd;
  const incomingLegacyEnd =
    incoming.pausedUntilDate && isValidDateKey(incoming.pausedUntilDate)
      ? incoming.pausedUntilDate
      : null;
  const incomingLegacyStart =
    incoming.pausedFromDate && isValidDateKey(incoming.pausedFromDate)
      ? incoming.pausedFromDate
      : incomingLegacyEnd;

  if (existingLegacyStart && existingLegacyEnd) {
    finalRanges = mergePauseRanges([
      ...finalRanges,
      { start: existingLegacyStart, end: existingLegacyEnd },
    ]);
  }
  if (incomingLegacyStart && incomingLegacyEnd) {
    finalRanges = mergePauseRanges([
      ...finalRanges,
      { start: incomingLegacyStart, end: incomingLegacyEnd },
    ]);
  }

  const mergedDatesSet = new Set<string>([
    ...(existing.pausedDates ?? []).filter((d) => isValidDateKey(d)),
    ...(incoming.pausedDates ?? []).filter((d) => isValidDateKey(d)),
  ]);
  const mergedDates = Array.from(mergedDatesSet).sort((a, b) =>
    a.localeCompare(b)
  );

  const primary = preferIncoming ? incoming : existing;
  const latestRange =
    finalRanges && finalRanges.length > 0
      ? finalRanges[finalRanges.length - 1]
      : null;

  return {
    ...primary,
    createdDate: earliestCreated ?? primary.createdDate ?? null,
    pausedUntilDate:
      primary.pausedUntilDate ?? (latestRange ? latestRange.end : null),
    ...(primary.pausedFromDate || latestRange
      ? { pausedFromDate: primary.pausedFromDate ?? latestRange?.start ?? null }
      : {}),
    ...(finalRanges && finalRanges.length > 0
      ? { pausedRanges: finalRanges }
      : {}),
    ...(mergedDates.length > 0 ? { pausedDates: mergedDates } : {}),
    updatedAt: Math.max(existingUpdated, incomingUpdated),
  };
}

function sanitizeTracker(rawInput: Record<string, unknown>, idx: number): Tracker | null {
  // Unwrap Room @Relation style { tracker: { ... }, entries: [...] }
  const rawObj =
    rawInput.tracker && typeof rawInput.tracker === 'object'
      ? { ...rawInput, ...(rawInput.tracker as Record<string, unknown>) }
      : rawInput.habit && typeof rawInput.habit === 'object'
      ? { ...rawInput, ...(rawInput.habit as Record<string, unknown>) }
      : rawInput;

  const rawId = pickDefined(rawObj.id, rawObj.trackerId, rawObj.tracker_id);
  const rawTitle = pickDefined(rawObj.title, rawObj.name);
  if (
    (rawId === undefined || String(rawId).trim() === '') &&
    (rawTitle === undefined || String(rawTitle).trim() === '')
  ) {
    return null;
  }

  const rawType = String(pickDefined(rawObj.type, rawObj.habitType, rawObj.habit_type, 'good'));
  const rawFreq = String(
    pickDefined(rawObj.frequencyType, rawObj.frequency_type, rawObj.frequency, 'daily')
  );
  const rawTimeOfDay = String(
    pickDefined(rawObj.timeOfDay, rawObj.time_of_day, 'anytime')
  );

  const rawArchived = pickDefined(rawObj.isArchived, rawObj.is_archived, rawObj.archived, false);
  const rawReminder = pickDefined(rawObj.reminderEnabled, rawObj.reminder_enabled, false);
  const rawPausedFrom = normalizeDateString(
    pickDefined(rawObj.pausedFromDate, rawObj.paused_from_date, null)
  );
  const rawPausedUntil = normalizeDateString(
    pickDefined(rawObj.pausedUntilDate, rawObj.paused_until_date, null)
  );
  const rawCreatedDate = normalizeDateString(
    pickDefined(rawObj.createdDate, rawObj.created_date, null)
  );
  const rawPausedRanges = pickDefined(rawObj.pausedRanges, rawObj.paused_ranges, undefined);
  const rawPausedDates = pickDefined(rawObj.pausedDates, rawObj.paused_dates, undefined);

  const pausedRanges = Array.isArray(rawPausedRanges)
    ? rawPausedRanges
        .map((r) => {
          if (!r || typeof r !== 'object') return null;
          const start = normalizeDateString((r as { start?: unknown }).start);
          const end = normalizeDateString((r as { end?: unknown }).end);
          return start && end ? { start, end } : null;
        })
        .filter((r): r is { start: string; end: string } => r !== null)
    : undefined;

  const pausedDates = Array.isArray(rawPausedDates)
    ? rawPausedDates
        .map((d) => normalizeDateString(d))
        .filter((d): d is string => d !== null)
    : undefined;

  const rawSort = Number(pickDefined(rawObj.sortOrder, rawObj.sort_order, idx));
  const sortOrder = Number.isFinite(rawSort) && rawSort >= 0 ? Math.floor(rawSort) : idx;

  const rawTargetCount = Number(pickDefined(rawObj.targetCount, rawObj.target_count, 1));
  const targetCount =
    Number.isFinite(rawTargetCount) && rawTargetCount >= 1
      ? Math.min(1000, Math.floor(rawTargetCount))
      : 1;

  const rawWeeklyTarget = Number(pickDefined(rawObj.weeklyTarget, rawObj.weekly_target, 7));
  const weeklyTarget = Number.isFinite(rawWeeklyTarget)
    ? Math.max(0, Math.min(7, Math.floor(rawWeeklyTarget)))
    : 7;

  const rawFocusMins = Number(
    pickDefined(rawObj.defaultFocusMinutes, rawObj.default_focus_minutes, 25)
  );
  const defaultFocusMinutes = Number.isFinite(rawFocusMins)
    ? Math.max(5, Math.min(180, Math.floor(rawFocusMins)))
    : 25;

  const rawUpdatedAt = Number(pickDefined(rawObj.updatedAt, rawObj.updated_at));
  const updatedAt =
    Number.isFinite(rawUpdatedAt) && rawUpdatedAt > 0 ? rawUpdatedAt : undefined;
  const rawDeviceId = pickDefined(rawObj.deviceId, rawObj.device_id);

  return {
    id:
      rawId !== undefined && String(rawId).trim() !== ''
        ? String(rawId).trim()
        : `habit_${Date.now()}_${idx}`,
    title:
      rawTitle !== undefined && String(rawTitle).trim() !== ''
        ? String(rawTitle).trim().slice(0, 200)
        : 'Untitled Habit',
    icon: String(pickDefined(rawObj.icon, rawObj.emoji, '✨')).slice(0, 32) || '✨',
    sortOrder,
    accentColor:
      (pickDefined(rawObj.accentColor, rawObj.accent_color, null) as string | null) || null,
    type:
      rawType === 'bad' || rawType === 'misc' || rawType === 'good'
        ? rawType
        : 'good',
    frequencyType: normalizeFrequencyType(rawFreq),
    targetDays: String(
      pickDefined(rawObj.targetDays, rawObj.target_days, 'MON,TUE,WED,THU,FRI,SAT,SUN')
    ),
    targetCount,
    timeOfDay:
      rawTimeOfDay === 'morning' ||
      rawTimeOfDay === 'afternoon' ||
      rawTimeOfDay === 'evening' ||
      rawTimeOfDay === 'anytime'
        ? rawTimeOfDay
        : 'anytime',
    weeklyTarget,
    isArchived: rawArchived === true || rawArchived === 1 || rawArchived === 'true',
    reminderEnabled: rawReminder === true || rawReminder === 1 || rawReminder === 'true',
    reminderTime: String(pickDefined(rawObj.reminderTime, rawObj.reminder_time, '21:00')),
    pausedUntilDate: rawPausedUntil,
    ...(rawPausedFrom ? { pausedFromDate: rawPausedFrom } : {}),
    ...(pausedRanges && pausedRanges.length > 0 ? { pausedRanges } : {}),
    ...(pausedDates && pausedDates.length > 0 ? { pausedDates } : {}),
    ...(rawCreatedDate ? { createdDate: rawCreatedDate } : {}),
    defaultFocusMinutes,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    ...(typeof rawDeviceId === 'string' && rawDeviceId ? { deviceId: rawDeviceId } : {}),
  };
}

function extractEntryFromRaw(
  rawObj: Record<string, unknown>,
  fallbackTrackerId: string
): HabitEntry | null {
  const dateString = normalizeDateString(
    pickDefined(
      rawObj.dateString,
      rawObj.date_string,
      rawObj.date,
      rawObj.entryDate,
      rawObj.entry_date,
      rawObj.localDate,
      rawObj.local_date,
      rawObj.completedDate,
      rawObj.completed_date,
      rawObj.loggedDate,
      rawObj.logged_date,
      rawObj.epochDay,
      rawObj.epoch_day,
      rawObj.day,
      rawObj.loggedAt,
      rawObj.logged_at,
      rawObj.completedAt,
      rawObj.completed_at,
      rawObj.timestamp
    )
  );
  if (!dateString) return null;

  const trackerId = String(
    pickDefined(
      rawObj.trackerId,
      rawObj.tracker_id,
      rawObj.habitId,
      rawObj.habit_id,
      fallbackTrackerId
    )
  ).trim();
  if (!trackerId) return null;

  const rawCompleted = pickDefined(rawObj.completed, rawObj.isCompleted, rawObj.is_completed);
  const rawCount = pickDefined(
    rawObj.count,
    rawObj.value,
    rawObj.completions,
    rawCompleted !== undefined ? (rawCompleted ? 1 : 0) : 1
  );
  const parsedCount = Number(rawCount);
  if (!Number.isFinite(parsedCount) || parsedCount < 0) return null;
  const count = Math.min(10000, Math.floor(parsedCount));

  const rawNotes = pickDefined(rawObj.notes, rawObj.note, rawObj.memo, rawObj.journal, null);
  const notes =
    rawNotes !== null && rawNotes !== undefined && String(rawNotes).length > 0
      ? String(rawNotes)
      : null;

  const rawTs = pickDefined(
    rawObj.timestamp,
    rawObj.loggedAt,
    rawObj.logged_at,
    rawObj.completedAt,
    rawObj.completed_at,
    rawObj.createdAt,
    rawObj.created_at,
    rawObj.updatedAt,
    rawObj.updated_at
  );
  const timestamp =
    typeof rawTs === 'number' && Number.isFinite(rawTs)
      ? rawTs
      : typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))
      ? Date.parse(rawTs)
      : new Date(`${dateString}T12:00:00`).getTime() || Date.now();

  const rawUpdatedAt = Number(pickDefined(rawObj.updatedAt, rawObj.updated_at));
  const updatedAt =
    Number.isFinite(rawUpdatedAt) && rawUpdatedAt > 0 ? rawUpdatedAt : undefined;

  return {
    dateString,
    count,
    timestamp,
    notes,
    trackerId,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function computePayloadChecksum(payload: Pick<BackupPayload, 'trackers' | 'entries' | 'preferences'>): string {
  const canonical = JSON.stringify({
    trackers: payload.trackers.map((t) => ({ id: t.id, title: t.title, createdDate: t.createdDate ?? null })),
    entries: payload.entries.map((e) => ({
      t: e.trackerId,
      d: e.dateString,
      c: e.count,
      n: e.notes ?? null,
    })),
    prefCount: Object.keys(payload.preferences).length,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function validateBackupPayload(payload: BackupPayload): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!payload || typeof payload !== 'object') {
    errors.push('Backup payload is missing or corrupted.');
    return { valid: false, errors, warnings };
  }
  if (!Array.isArray(payload.trackers) || !Array.isArray(payload.entries)) {
    errors.push('Backup must contain valid trackers and entries lists.');
    return { valid: false, errors, warnings };
  }
  if (
    payload.trackers.length === 0 &&
    payload.entries.length === 0 &&
    Object.keys(payload.preferences ?? {}).length === 0
  ) {
    errors.push('Backup file is empty and contains no habits, logs, or settings.');
  }

  const seenTrackerIds = new Set<string>();
  for (const t of payload.trackers) {
    if (!t.id || !t.title) {
      errors.push('One or more habits are missing an ID or title.');
      break;
    }
    if (seenTrackerIds.has(t.id)) {
      warnings.push(`Duplicate habit ID "${t.id}" detected and will be deduplicated.`);
    }
    seenTrackerIds.add(t.id);
  }

  for (const e of payload.entries) {
    if (!isValidDateKey(e.dateString)) {
      errors.push(`Invalid log date "${e.dateString}" detected in backup.`);
      break;
    }
    if (!Number.isFinite(e.count) || e.count < 0) {
      errors.push(`Invalid check-in count found for ${e.dateString}.`);
      break;
    }
    if (!seenTrackerIds.has(e.trackerId)) {
      warnings.push(
        `Log for "${e.dateString}" references habit "${e.trackerId}" which is not in the backup habit list.`
      );
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function parseBackupJson(rawText: string): ParsedBackupPreview {
  if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new Error('Backup file is empty.');
  }

  let parsedRoot: unknown;
  try {
    parsedRoot = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON backup file. Please choose a valid Etcha JSON export.');
  }

  if (!parsedRoot || typeof parsedRoot !== 'object' || Array.isArray(parsedRoot)) {
    throw new Error('Invalid JSON backup structure. Expected a backup object.');
  }

  // Unwrap nested container if present (e.g. { data: { trackers, entries, preferences } })
  const root = parsedRoot as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object' && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root.backup && typeof root.backup === 'object' && !Array.isArray(root.backup)
      ? (root.backup as Record<string, unknown>)
      : root.payload && typeof root.payload === 'object' && !Array.isArray(root.payload)
      ? (root.payload as Record<string, unknown>)
      : root.backupData && typeof root.backupData === 'object' && !Array.isArray(root.backupData)
      ? (root.backupData as Record<string, unknown>)
      : root;

  let formatLabel = 'Etcha Backup v3';
  const appId = String(pickDefined(root.app, data.app, ''));
  const version = Number(pickDefined(root.version, data.version, 1)) || 1;

  const rawTrackersSource = parseMaybeJson(
    pickDefined(
      data.trackers,
      root.trackers,
      data.habits,
      data.habitTrackers,
      data.habit_trackers,
      data.trackersWithEntries,
      data.habitsWithEntries
    )
  );
  const rawEntriesSource = parseMaybeJson(
    pickDefined(
      data.entries,
      root.entries,
      data.logs,
      root.logs,
      data.habitEntries,
      data.habit_entries,
      data.habitLogs,
      data.habit_logs,
      data.dailyEntries,
      data.daily_entries,
      data.dayEntries,
      data.day_entries,
      data.dailyLogs,
      data.daily_logs,
      data.records,
      data.checkIns,
      data.check_ins,
      data.completions,
      data.history
    )
  );

  if (appId === 'EtchaHabitBackup') {
    formatLabel = `EtchaHabitBackup (v${version})`;
  } else if (appId === 'HabitTrackerCloudBackup') {
    formatLabel = `HabitTrackerCloudBackup (v${version})`;
  } else if (
    appId === 'HabitTrackerBackup' ||
    Array.isArray(rawTrackersSource) ||
    rawEntriesSource !== undefined ||
    data.preferences !== undefined
  ) {
    formatLabel = `Legacy HabitTrackerBackup (v${version})`;
  } else {
    throw new Error('Unrecognized backup format. Expected EtchaHabitBackup JSON.');
  }

  let skippedTrackers = 0;
  let skippedEntries = 0;
  const warnings: string[] = [];

  const rawTrackersInput = Array.isArray(rawTrackersSource) ? rawTrackersSource : [];
  if (rawTrackersSource !== undefined && !Array.isArray(rawTrackersSource)) {
    throw new Error('Backup habits list is corrupted (expected an array).');
  }

  const rawTrackers: Record<string, unknown>[] = [];
  const trackers: Tracker[] = [];
  const dedupedTrackerMap = new Map<string, Tracker>();

  rawTrackersInput.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skippedTrackers++;
      return;
    }
    const rawObj = item as Record<string, unknown>;
    const sanitized = sanitizeTracker(rawObj, i);
    if (!sanitized) {
      skippedTrackers++;
      return;
    }
    rawTrackers.push(rawObj);
    const existing = dedupedTrackerMap.get(sanitized.id);
    dedupedTrackerMap.set(
      sanitized.id,
      existing ? mergeTrackersForSyncOrImport(existing, sanitized) : sanitized
    );
  });
  trackers.push(...dedupedTrackerMap.values());

  const fallbackTrackerId = trackers[0]?.id ?? 'imported_habit';
  const entries: HabitEntry[] = [];

  // 1. Extract entries from top-level array or object map
  if (Array.isArray(rawEntriesSource)) {
    for (const item of rawEntriesSource) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        skippedEntries++;
        continue;
      }
      const parsed = extractEntryFromRaw(
        item as Record<string, unknown>,
        fallbackTrackerId
      );
      if (parsed) entries.push(parsed);
      else skippedEntries++;
    }
  } else if (rawEntriesSource && typeof rawEntriesSource === 'object') {
    // Support map formats: { "trackerId": [entries] } OR { "YYYY-MM-DD": count | entryObj }
    for (const [key, val] of Object.entries(rawEntriesSource as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (!item || typeof item !== 'object') {
            skippedEntries++;
            continue;
          }
          const parsed = extractEntryFromRaw(item as Record<string, unknown>, key);
          if (parsed) entries.push(parsed);
          else skippedEntries++;
        }
      } else if (typeof val === 'number') {
        const ds = normalizeDateString(key);
        if (ds && Number.isFinite(val) && val >= 0) {
          entries.push({
            dateString: ds,
            count: Math.min(10000, Math.floor(val)),
            timestamp: new Date(`${ds}T12:00:00`).getTime(),
            notes: null,
            trackerId: fallbackTrackerId,
          });
        } else {
          skippedEntries++;
        }
      } else if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        const parsed = extractEntryFromRaw(
          { dateString: key, ...obj },
          fallbackTrackerId
        );
        if (parsed) entries.push(parsed);
        else skippedEntries++;
      } else {
        skippedEntries++;
      }
    }
  } else if (rawEntriesSource !== undefined) {
    throw new Error('Backup log entries field is corrupted.');
  }

  // 2. Also extract nested entries/logs embedded directly inside tracker objects
  rawTrackers.forEach((rawT, idx) => {
    const tid =
      sanitizeTracker(rawT, idx)?.id ?? trackers[idx]?.id ?? fallbackTrackerId;
    const nested = parseMaybeJson(
      pickDefined(
        rawT.entries,
        rawT.logs,
        rawT.history,
        rawT.habitEntries,
        rawT.habit_entries
      )
    );
    if (Array.isArray(nested)) {
      for (const item of nested) {
        if (!item || typeof item !== 'object') {
          skippedEntries++;
          continue;
        }
        const parsed = extractEntryFromRaw(item as Record<string, unknown>, tid);
        if (parsed) entries.push(parsed);
        else skippedEntries++;
      }
    }
  });

  // Deduplicate entries by (trackerId, dateString)
  const dedupedMap = new Map<string, HabitEntry>();
  for (const e of entries) {
    const key = `${e.trackerId}__${e.dateString}`;
    const prev = dedupedMap.get(key);
    if (!prev) {
      dedupedMap.set(key, e);
    } else {
      dedupedMap.set(key, {
        ...prev,
        count: Math.max(prev.count, e.count),
        notes: mergeEntryNotes(prev.notes, e.notes),
        timestamp: Math.max(prev.timestamp, e.timestamp),
      });
    }
  }
  const cleanEntries = Array.from(dedupedMap.values());

  if (trackers.length === 0 && cleanEntries.length > 0) {
    const seenIds = Array.from(new Set(cleanEntries.map((e) => e.trackerId)));
    seenIds.forEach((id, i) => {
      const recovered = sanitizeTracker(
        { id, title: i === 0 ? 'Imported Habit' : id, icon: '🌱' },
        i
      );
      if (recovered) trackers.push(recovered);
    });
  }

  const preferences: Record<string, string> = {};
  const rawPrefs = pickDefined(data.preferences, root.preferences, data.settings);
  if (rawPrefs && typeof rawPrefs === 'object' && !Array.isArray(rawPrefs)) {
    for (const [k, v] of Object.entries(rawPrefs as Record<string, unknown>)) {
      if (
        v !== undefined &&
        v !== null &&
        !k.startsWith('__sync_') &&
        k !== 'active_focus_session_json'
      ) {
        preferences[k] = String(v);
      }
    }
  }

  const payload: BackupPayload = {
    app: 'EtchaHabitBackup',
    version: version || 3,
    exported_at: String(
      pickDefined(root.exported_at, data.exported_at, root.exportedAt, new Date().toISOString())
    ),
    deviceName: String(
      pickDefined(root.deviceName, data.deviceName, root.device_name, 'Imported Device')
    ),
    trackers,
    entries: cleanEntries,
    preferences,
  };

  const validation = validateBackupPayload(payload);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }
  warnings.push(...validation.warnings);
  if (skippedTrackers > 0) {
    warnings.push(`Skipped ${skippedTrackers} malformed habit record(s).`);
  }
  if (skippedEntries > 0) {
    warnings.push(`Skipped ${skippedEntries} invalid or corrupted log entry record(s).`);
  }

  return {
    formatLabel,
    version: payload.version,
    exportedAt: payload.exported_at,
    deviceName: payload.deviceName || 'Unknown',
    trackerCount: trackers.length,
    entryCount: cleanEntries.length,
    preferenceCount: Object.keys(preferences).length,
    warnings,
    skippedTrackers,
    skippedEntries,
    checksum: computePayloadChecksum(payload),
    payload,
  };
}

export async function applyBackupImport(
  payload: BackupPayload,
  mode: 'merge' | 'replace',
  options?: { createSafetySnapshot?: boolean; snapshotLabel?: string }
): Promise<void> {
  const validation = validateBackupPayload(payload);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const shouldCreateSafetySnapshot =
    mode === 'replace' && (options?.createSafetySnapshot ?? true);
  if (shouldCreateSafetySnapshot) {
    const existingTrackers = await db.trackers.count();
    const existingEntries = await db.entries.count();
    if (existingTrackers > 0 || existingEntries > 0) {
      await createLocalSnapshot(
        options?.snapshotLabel ??
          `Auto safety backup before replace (${new Date().toLocaleString()})`
      );
    }
  }

  await db.transaction(
    'rw',
    [db.trackers, db.entries, db.preferences, db.syncQueue, db.tombstones],
    async () => {
      const deviceId = await getOrCreateDeviceIdInsideTx();
      const now = Date.now();

      if (mode === 'replace') {
        const previousTrackers = await db.trackers.toArray();
        const previousEntries = await db.entries.toArray();
        const incomingTrackerIds = new Set(payload.trackers.map((t) => t.id));
        const incomingEntryKeys = new Set(
          payload.entries.map((e) => `${e.trackerId}__${e.dateString}`)
        );

        await db.entries.clear();
        await db.trackers.clear();

        const stampedTrackers = payload.trackers.map((t) => ({
          ...t,
          updatedAt: now,
          deviceId,
        }));
        const stampedEntries = payload.entries.map((e) => ({
          ...e,
          updatedAt: now,
          deviceId,
        }));

        if (stampedTrackers.length > 0) {
          await db.trackers.bulkPut(stampedTrackers);
        }
        if (stampedEntries.length > 0) {
          await db.entries.bulkAdd(stampedEntries);
        }

        // Preserve __sync_* metadata across preference reset
        const allPrefs = await db.preferences.toArray();
        const syncMetaRows = allPrefs.filter((p) => p.key.startsWith('__sync_'));

        const mergedPrefs: Record<string, string> = {
          ...DEFAULT_PREFERENCES,
          ...payload.preferences,
          has_seen_onboarding: 'true',
        };
        delete mergedPrefs.active_focus_session_json;
        if (
          payload.trackers.length > 0 &&
          !payload.trackers.some((t) => t.id === mergedPrefs.selected_tracker_id)
        ) {
          mergedPrefs.selected_tracker_id = payload.trackers[0].id;
        }
        await db.preferences.clear();
        await db.preferences.bulkPut([
          ...Object.entries(mergedPrefs)
            .filter(([k]) => !k.startsWith('__sync_'))
            .map(([key, value]) => ({ key, value })),
          ...syncMetaRows,
        ]);

        // Enqueue sync deletes for replaced items not in incoming payload, and upserts for restored items
        for (const prevT of previousTrackers) {
          if (!incomingTrackerIds.has(prevT.id)) {
            await enqueueSyncMutationInsideTx('tracker', prevT.id, 'delete', now, deviceId);
          }
        }
        for (const prevE of previousEntries) {
          const eKey = `${prevE.trackerId}__${prevE.dateString}`;
          if (!incomingEntryKeys.has(eKey)) {
            await enqueueSyncMutationInsideTx('entry', eKey, 'delete', now, deviceId);
          }
        }
        for (const t of stampedTrackers) {
          await enqueueSyncMutationInsideTx('tracker', t.id, 'upsert', now, deviceId);
        }
        for (const e of stampedEntries) {
          await enqueueSyncMutationInsideTx(
            'entry',
            `${e.trackerId}__${e.dateString}`,
            'upsert',
            now,
            deviceId
          );
        }
        for (const [prefKey] of Object.entries(mergedPrefs)) {
          if (SYNCABLE_PREFERENCE_KEYS.has(prefKey)) {
            await enqueueSyncMutationInsideTx('preference', prefKey, 'upsert', now, deviceId);
          }
        }
      } else {
        // Non-destructive merge preserving earliest createdDate, pause ranges, and combined notes
        const existingTrackers = await db.trackers.toArray();
        const existingTrackerMap = new Map(existingTrackers.map((t) => [t.id, t]));
        const trackersToPut: Tracker[] = [];

        for (const incoming of payload.trackers) {
          const prev = existingTrackerMap.get(incoming.id);
          const merged = prev
            ? mergeTrackersForSyncOrImport(prev, { ...incoming, updatedAt: now, deviceId })
            : { ...incoming, updatedAt: now, deviceId };
          trackersToPut.push({ ...merged, updatedAt: now, deviceId });
        }

        if (trackersToPut.length > 0) {
          await db.trackers.bulkPut(trackersToPut);
          for (const t of trackersToPut) {
            await enqueueSyncMutationInsideTx('tracker', t.id, 'upsert', now, deviceId);
          }
        }

        const existingEntries = await db.entries.toArray();
        const existingEntryMap = new Map<string, HabitEntry>();
        for (const e of existingEntries) {
          existingEntryMap.set(`${e.trackerId}__${e.dateString}`, e);
        }

        const toAdd: HabitEntry[] = [];
        const toPut: HabitEntry[] = [];
        const touchedKeys: string[] = [];

        for (const incoming of payload.entries) {
          const key = `${incoming.trackerId}__${incoming.dateString}`;
          const prev = existingEntryMap.get(key);
          touchedKeys.push(key);
          if (prev) {
            toPut.push({
              ...prev,
              count: Math.max(prev.count, incoming.count),
              notes: mergeEntryNotes(prev.notes, incoming.notes),
              timestamp: Math.max(prev.timestamp, incoming.timestamp),
              updatedAt: now,
              deviceId,
            });
          } else {
            toAdd.push({
              ...incoming,
              updatedAt: now,
              deviceId,
            });
          }
        }

        if (toPut.length > 0) await db.entries.bulkPut(toPut);
        if (toAdd.length > 0) await db.entries.bulkAdd(toAdd);
        for (const key of touchedKeys) {
          await enqueueSyncMutationInsideTx('entry', key, 'upsert', now, deviceId);
        }

        const prefKeysToMerge = Object.entries(payload.preferences).filter(
          ([k, v]) =>
            v !== '' &&
            k !== 'active_focus_session_json' &&
            !k.startsWith('__sync_')
        );
        await db.preferences.put({ key: 'has_seen_onboarding', value: 'true' });
        if (prefKeysToMerge.length > 0) {
          await db.preferences.bulkPut(
            prefKeysToMerge
              .filter(([k]) => k !== 'has_seen_onboarding')
              .map(([key, value]) => ({ key, value }))
          );
          for (const [k] of prefKeysToMerge) {
            if (SYNCABLE_PREFERENCE_KEYS.has(k)) {
              await enqueueSyncMutationInsideTx('preference', k, 'upsert', now, deviceId);
            }
          }
        }
      }
    }
  );
  notifyLocalMutation();
}

export async function clearLocalAccountDataForSwitch(
  snapshotLabel?: string
): Promise<LocalSnapshot | null> {
  const trackerCount = await db.trackers.count();
  const entryCount = await db.entries.count();
  let snapshot: LocalSnapshot | null = null;
  if (trackerCount > 0 || entryCount > 0) {
    snapshot = await createLocalSnapshot(
      snapshotLabel ?? `Account switch backup (${new Date().toLocaleString()})`
    );
  }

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
      const deviceRow = await db.preferences.get(SYNC_META_DEVICE_ID);
      await db.entries.clear();
      await db.trackers.clear();
      await db.syncQueue.clear();
      await db.tombstones.clear();
      await db.syncBaselines.clear();
      await db.syncConflicts.clear();
      await db.preferences.clear();
      await db.preferences.bulkPut([
        ...Object.entries(DEFAULT_PREFERENCES).map(([key, value]) => ({ key, value })),
        ...(deviceRow ? [deviceRow] : []),
      ]);
    }
  );
  notifyLocalMutation();
  return snapshot;
}

export async function createLocalSnapshot(name: string): Promise<LocalSnapshot> {
  try {
    const payload = await buildBackupPayload();
    const snapshot: LocalSnapshot = {
      name: name.trim() || `Snapshot ${new Date().toLocaleString()}`,
      createdAt: Date.now(),
      trackerCount: payload.trackers.length,
      entryCount: payload.entries.length,
      payloadJson: JSON.stringify(payload),
    };
    const id = await db.snapshots.add(snapshot);
    return { ...snapshot, id };
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to save browser snapshot.');
  }
}

export async function deleteLocalSnapshot(id: number): Promise<void> {
  try {
    await db.snapshots.delete(id);
  } catch (err) {
    throw formatDatabaseError(err, 'Unable to delete browser snapshot.');
  }
}

export function buildCsvExport(
  trackers: Tracker[],
  entries: HabitEntry[],
  trackerIdFilter?: string
): string {
  const trackerMap = new Map(trackers.map((t) => [t.id, t]));
  const filtered = trackerIdFilter
    ? entries.filter((e) => e.trackerId === trackerIdFilter)
    : entries;

  const sorted = [...filtered].sort((a, b) =>
    b.dateString.localeCompare(a.dateString)
  );

  const escapeCsv = (val: string) => {
    const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const rows = ['date,habit_id,habit_title,type,count,notes,timestamp'];
  for (const e of sorted) {
    const t = trackerMap.get(e.trackerId);
    rows.push(
      [
        e.dateString,
        escapeCsv(e.trackerId),
        escapeCsv(t?.title ?? e.trackerId),
        t?.type ?? 'good',
        String(e.count),
        escapeCsv(e.notes ?? ''),
        String(e.timestamp),
      ].join(',')
    );
  }
  return rows.join('\n');
}
