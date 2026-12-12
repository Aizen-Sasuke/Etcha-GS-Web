import Dexie, { Table } from 'dexie';
import {
  BackupPayload,
  HabitEntry,
  LocalSnapshot,
  ParsedBackupPreview,
  PreferencesMap,
  Tracker,
} from '../types/etcha';
import {
  addDays,
  formatNotesWithMood,
  getEffectiveTodayDate,
  normalizeFrequencyType,
} from '../utils/habits';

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
  active_focus_session_json: '',
};

interface PrefRecord {
  key: string;
  value: string;
}

class EtchaDatabase extends Dexie {
  trackers!: Table<Tracker, string>;
  entries!: Table<HabitEntry, number>;
  preferences!: Table<PrefRecord, string>;
  snapshots!: Table<LocalSnapshot, number>;

  constructor() {
    super('etcha_local_db');
    this.version(1).stores({
      trackers: 'id, sortOrder, isArchived',
      entries: '++id, trackerId, dateString, [trackerId+dateString]',
      preferences: 'key',
      snapshots: '++id, createdAt',
    });
  }
}

export const db = new EtchaDatabase();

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

export async function initializeDatabase(): Promise<{
  trackers: Tracker[];
  entries: HabitEntry[];
  preferences: PreferencesMap;
  snapshots: LocalSnapshot[];
}> {
  const existingTrackers = await db.trackers.orderBy('sortOrder').toArray();
  const prefRows = await db.preferences.toArray();
  const prefs: PreferencesMap = { ...DEFAULT_PREFERENCES };
  for (const row of prefRows) {
    if (row.key in prefs) {
      (prefs as unknown as Record<string, string>)[row.key] = row.value;
    }
  }

  if (existingTrackers.length === 0 && prefRows.length === 0) {
    const starters = buildStarterTrackers();
    const today = getEffectiveTodayDate(0);
    const sampleEntries = buildSampleMindfulEntries(today);

    await db.transaction('rw', db.trackers, db.entries, db.preferences, async () => {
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

export async function setPreference<K extends keyof PreferencesMap>(
  key: K,
  value: PreferencesMap[K]
): Promise<void> {
  await db.preferences.put({ key, value: String(value) });
}

export async function setPreferencesBulk(
  updates: Partial<PreferencesMap>
): Promise<void> {
  const rows = Object.entries(updates).map(([key, value]) => ({
    key,
    value: String(value ?? ''),
  }));
  await db.preferences.bulkPut(rows);
}

export async function clearDemoData(): Promise<void> {
  await db.transaction('rw', db.trackers, db.entries, db.preferences, async () => {
    await db.entries.where('trackerId').equals('sample_mindful').delete();
    await db.trackers.delete('sample_mindful');
    await db.preferences.put({ key: 'demo_banner_dismissed', value: 'true' });
    const remaining = await db.trackers.orderBy('sortOrder').toArray();
    const nextId = remaining.find((t) => !t.isArchived)?.id ?? remaining[0]?.id ?? '';
    await db.preferences.put({ key: 'selected_tracker_id', value: nextId });
  });
}

export async function reloadDemoHabit(): Promise<void> {
  const today = getEffectiveTodayDate(0);
  const starter = buildStarterTrackers()[0];
  const sampleEntries = buildSampleMindfulEntries(today);

  await db.transaction('rw', db.trackers, db.entries, db.preferences, async () => {
    await db.entries.where('trackerId').equals('sample_mindful').delete();
    await db.trackers.put(starter);
    await db.entries.bulkAdd(sampleEntries);
    await db.preferences.put({ key: 'selected_tracker_id', value: 'sample_mindful' });
    await db.preferences.put({ key: 'demo_banner_dismissed', value: 'false' });
  });
}

export async function buildBackupPayload(): Promise<BackupPayload> {
  const trackers = await db.trackers.orderBy('sortOrder').toArray();
  const entries = await db.entries.toArray();
  const prefRows = await db.preferences.toArray();
  const preferences: Record<string, string> = {};
  for (const r of prefRows) {
    preferences[r.key] = r.value;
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

function sanitizeTracker(raw: Partial<Tracker>, idx: number): Tracker {
  return {
    id: String(raw.id || `habit_${Date.now()}_${idx}`),
    title: String(raw.title || 'Untitled Habit'),
    icon: String(raw.icon || '✨'),
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : idx,
    accentColor: raw.accentColor ?? null,
    type:
      raw.type === 'bad' || raw.type === 'misc' || raw.type === 'good'
        ? raw.type
        : 'good',
    frequencyType: normalizeFrequencyType(raw.frequencyType),
    targetDays: String(raw.targetDays || 'MON,TUE,WED,THU,FRI,SAT,SUN'),
    targetCount: Math.max(1, Number(raw.targetCount || 1)),
    timeOfDay:
      raw.timeOfDay === 'morning' ||
      raw.timeOfDay === 'afternoon' ||
      raw.timeOfDay === 'evening' ||
      raw.timeOfDay === 'anytime'
        ? raw.timeOfDay
        : 'anytime',
    weeklyTarget: Math.max(0, Math.min(7, Number(raw.weeklyTarget ?? 7))),
    isArchived: Boolean(raw.isArchived),
    reminderEnabled: Boolean(raw.reminderEnabled),
    reminderTime: String(raw.reminderTime || '21:00'),
    pausedUntilDate: raw.pausedUntilDate ?? null,
    defaultFocusMinutes: Math.max(5, Math.min(180, Number(raw.defaultFocusMinutes ?? 25))),
  };
}

export function parseBackupJson(rawText: string): ParsedBackupPreview {
  const data = JSON.parse(rawText);
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }

  let formatLabel = 'Etcha Backup v3';
  const appId = String(data.app || '');
  const version = Number(data.version || 1);

  if (appId === 'EtchaHabitBackup') {
    formatLabel = `EtchaHabitBackup (v${version})`;
  } else if (appId === 'HabitTrackerCloudBackup') {
    formatLabel = `HabitTrackerCloudBackup (v${version})`;
  } else if (appId === 'HabitTrackerBackup' || Array.isArray(data.trackers) || Array.isArray(data.entries)) {
    formatLabel = `Legacy HabitTrackerBackup (v${version})`;
  } else {
    throw new Error('Unrecognized backup format. Expected EtchaHabitBackup JSON.');
  }

  const rawTrackers: Partial<Tracker>[] = Array.isArray(data.trackers)
    ? data.trackers
    : [];
  const trackers = rawTrackers.map((t, i) => sanitizeTracker(t, i));

  // If v1 legacy has entries without trackerId, bind to first tracker or default
  const fallbackTrackerId = trackers[0]?.id ?? 'imported_habit';
  if (trackers.length === 0 && Array.isArray(data.entries) && data.entries.length > 0) {
    trackers.push(sanitizeTracker({ id: fallbackTrackerId, title: 'Imported Habit', icon: '🌱' }, 0));
  }

  const rawEntries: Partial<HabitEntry>[] = Array.isArray(data.entries) ? data.entries : [];
  const entries: HabitEntry[] = rawEntries
    .filter((e) => e && typeof e.dateString === 'string')
    .map((e) => ({
      dateString: String(e.dateString),
      count: Math.max(0, Number(e.count ?? 1)),
      timestamp: Number(e.timestamp || Date.now()),
      notes: e.notes ?? null,
      trackerId: String(e.trackerId || fallbackTrackerId),
    }));

  const preferences: Record<string, string> = {};
  if (data.preferences && typeof data.preferences === 'object') {
    for (const [k, v] of Object.entries(data.preferences)) {
      if (v !== undefined && v !== null) {
        preferences[k] = String(v);
      }
    }
  }

  const payload: BackupPayload = {
    app: 'EtchaHabitBackup',
    version: version || 3,
    exported_at: String(data.exported_at || new Date().toISOString()),
    deviceName: String(data.deviceName || 'Imported Device'),
    trackers,
    entries,
    preferences,
  };

  return {
    formatLabel,
    version: payload.version,
    exportedAt: payload.exported_at,
    deviceName: payload.deviceName || 'Unknown',
    trackerCount: trackers.length,
    entryCount: entries.length,
    preferenceCount: Object.keys(preferences).length,
    payload,
  };
}

export async function applyBackupImport(
  payload: BackupPayload,
  mode: 'merge' | 'replace'
): Promise<void> {
  await db.transaction(
    'rw',
    db.trackers,
    db.entries,
    db.preferences,
    async () => {
      if (mode === 'replace') {
        await db.entries.clear();
        await db.trackers.clear();
        await db.trackers.bulkPut(payload.trackers);
        if (payload.entries.length > 0) {
          await db.entries.bulkAdd(payload.entries);
        }
        const mergedPrefs: Record<string, string> = {
          ...DEFAULT_PREFERENCES,
          ...payload.preferences,
        };
        if (
          payload.trackers.length > 0 &&
          !payload.trackers.some((t) => t.id === mergedPrefs.selected_tracker_id)
        ) {
          mergedPrefs.selected_tracker_id = payload.trackers[0].id;
        }
        await db.preferences.clear();
        await db.preferences.bulkPut(
          Object.entries(mergedPrefs).map(([key, value]) => ({ key, value }))
        );
      } else {
        // Merge trackers and entries by (trackerId, dateString)
        await db.trackers.bulkPut(payload.trackers);
        const existing = await db.entries.toArray();
        const existingMap = new Map<string, HabitEntry>();
        for (const e of existing) {
          existingMap.set(`${e.trackerId}__${e.dateString}`, e);
        }
        const toAdd: HabitEntry[] = [];
        const toPut: HabitEntry[] = [];
        for (const incoming of payload.entries) {
          const key = `${incoming.trackerId}__${incoming.dateString}`;
          const prev = existingMap.get(key);
          if (prev) {
            toPut.push({
              ...prev,
              count: Math.max(prev.count, incoming.count),
              notes: incoming.notes ?? prev.notes,
              timestamp: Math.max(prev.timestamp, incoming.timestamp),
            });
          } else {
            toAdd.push(incoming);
          }
        }
        if (toPut.length > 0) await db.entries.bulkPut(toPut);
        if (toAdd.length > 0) await db.entries.bulkAdd(toAdd);
      }
    }
  );
}

export async function createLocalSnapshot(name: string): Promise<LocalSnapshot> {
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
}

export async function deleteLocalSnapshot(id: number): Promise<void> {
  await db.snapshots.delete(id);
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
    if (/[",\n]/.test(val)) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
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
