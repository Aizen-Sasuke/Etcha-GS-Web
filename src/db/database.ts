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
  isValidDateKey,
  normalizeFrequencyType,
  parseMoodFromNotes,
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
  glass_render_mode: 'auto',
  animation_refresh_rate: '120',
  theme_tab_order: 'all,aizens_touch,favorites,custom,light,dark,glass,elemental,retro,vip',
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
    const today = getEffectiveTodayDate(0);
    const starters = buildStarterTrackers().map((t) => ({
      ...t,
      createdDate: t.id === 'sample_mindful' ? addDays(today, -45) : today,
    }));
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

  if (normalizedCount <= 0 && !hasNotes) {
    if (existing?.id !== undefined) {
      await db.entries.delete(existing.id);
    }
    return null;
  }

  if (existing?.id !== undefined) {
    const updated: HabitEntry = {
      ...existing,
      count: normalizedCount,
      notes,
      timestamp: Date.now(),
    };
    await db.entries.put(updated);
    return updated;
  }

  const created: HabitEntry = {
    trackerId,
    dateString,
    count: normalizedCount,
    notes,
    timestamp: Date.now(),
  };
  const id = await db.entries.add(created);
  return { ...created, id };
}

export async function upsertHabitEntry(
  trackerId: string,
  dateString: string,
  count: number,
  notes: string | null
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
      const existing = await db.entries
        .where('[trackerId+dateString]')
        .equals([trackerId, dateString])
        .first();
      const entry = await upsertEntryInsideTx(
        trackerId,
        dateString,
        count,
        notes,
        existing
      );
      const entries = await db.entries.toArray();
      return { entry, entries };
    })
  );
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
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
      const existing = await db.entries
        .where('[trackerId+dateString]')
        .equals([trackerId, dateString])
        .first();
      const prevEntry: HabitEntry | null = existing ? { ...existing } : null;
      const nextCount = (existing?.count ?? 0) + 1;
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
    })
  );
}

export async function undoEntryMutation(
  trackerId: string,
  dateString: string,
  prevEntry: HabitEntry | null
): Promise<{ restoredEntry: HabitEntry | null; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
      const current = await db.entries
        .where('[trackerId+dateString]')
        .equals([trackerId, dateString])
        .first();

      let restoredEntry: HabitEntry | null = null;
      if (!prevEntry) {
        if (current?.id !== undefined) {
          await db.entries.delete(current.id);
        }
      } else if (current?.id !== undefined) {
        restoredEntry = { ...prevEntry, id: current.id };
        await db.entries.put(restoredEntry);
      } else {
        const toAdd: HabitEntry = {
          trackerId: prevEntry.trackerId,
          dateString: prevEntry.dateString,
          count: prevEntry.count,
          timestamp: prevEntry.timestamp,
          notes: prevEntry.notes,
        };
        const id = await db.entries.add(toAdd);
        restoredEntry = { ...toAdd, id };
      }

      const entries = await db.entries.toArray();
      return { restoredEntry, entries };
    })
  );
}

export async function saveJournalEntry(
  trackerId: string,
  dateString: string,
  notes: string | null
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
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
    })
  );
}

export async function toggleEntryMood(
  trackerId: string,
  dateString: string,
  emoji: string
): Promise<{ entry: HabitEntry | null; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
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
    })
  );
}

export async function recordFocusCompletionEntry(
  trackerId: string,
  dateString: string,
  minutes: number
): Promise<{ entry: HabitEntry; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
      const existing = await db.entries
        .where('[trackerId+dateString]')
        .equals([trackerId, dateString])
        .first();
      const parsed = parseMoodFromNotes(existing?.notes);
      const appendedText = parsed.text
        ? `${parsed.text}\nFocused ${minutes}m`
        : `Completed ${minutes}m focus session`;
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
    })
  );
}

export async function deleteHabitEntry(
  entryId: number
): Promise<{ deleted: boolean; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.entries, async () => {
      const existing = await db.entries.get(entryId);
      if (!existing) {
        return { deleted: false, entries: await db.entries.toArray() };
      }
      await db.entries.delete(entryId);
      const entries = await db.entries.toArray();
      return { deleted: true, entries };
    })
  );
}

export async function deleteTrackerAndEntries(
  trackerId: string
): Promise<{ deleted: boolean; trackers: Tracker[]; entries: HabitEntry[] }> {
  return serializeEntryMutation(() =>
    db.transaction('rw', db.trackers, db.entries, async () => {
      const existing = await db.trackers.get(trackerId);
      if (!existing) {
        return {
          deleted: false,
          trackers: await db.trackers.orderBy('sortOrder').toArray(),
          entries: await db.entries.toArray(),
        };
      }
      await db.entries.where('trackerId').equals(trackerId).delete();
      await db.trackers.delete(trackerId);
      const trackers = await db.trackers.orderBy('sortOrder').toArray();
      const entries = await db.entries.toArray();
      return { deleted: true, trackers, entries };
    })
  );
}

export interface UndoMutationRecord {
  token: number;
  trackerId: string;
  trackerTitle: string;
  dateString: string;
  prevEntry: HabitEntry | null;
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
    clearUndo(): void {
      currentUndo = null;
    },
    invalidateForEntry(trackerId: string, dateString?: string): void {
      if (!currentUndo) return;
      if (
        currentUndo.trackerId === trackerId &&
        (dateString === undefined || currentUndo.dateString === dateString)
      ) {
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
  const starter: Tracker = {
    ...buildStarterTrackers()[0],
    createdDate: addDays(today, -45),
  };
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

function normalizeDateString(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Support epoch days (e.g. Android LocalDate.toEpochDay() ~ 18000..25000), epoch seconds, or epoch ms
    const ms =
      raw > 1e12 ? raw : raw > 1e8 ? raw * 1000 : raw > 5000 ? raw * 86400000 : null;
    if (ms === null) return null;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return raw <= 1e8 ? d.toISOString().slice(0, 10) : formatLocalYmd(d);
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
    return `${y}-${m}-${d}`;
  }
  // Matches DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${y}-${m}-${d}`;
  }
  // Numeric timestamp string
  if (/^\d{5,14}$/.test(trimmed)) {
    return normalizeDateString(Number(trimmed));
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return formatLocalYmd(parsed);
  }
  return null;
}

function sanitizeTracker(rawInput: Record<string, unknown>, idx: number): Tracker {
  // Unwrap Room @Relation style { tracker: { ... }, entries: [...] }
  const rawObj =
    rawInput.tracker && typeof rawInput.tracker === 'object'
      ? { ...rawInput, ...(rawInput.tracker as Record<string, unknown>) }
      : rawInput.habit && typeof rawInput.habit === 'object'
      ? { ...rawInput, ...(rawInput.habit as Record<string, unknown>) }
      : rawInput;

  const rawType = String(pickDefined(rawObj.type, rawObj.habitType, rawObj.habit_type, 'good'));
  const rawFreq = String(
    pickDefined(rawObj.frequencyType, rawObj.frequency_type, rawObj.frequency, 'daily')
  );
  const rawTimeOfDay = String(
    pickDefined(rawObj.timeOfDay, rawObj.time_of_day, 'anytime')
  );

  const rawArchived = pickDefined(rawObj.isArchived, rawObj.is_archived, rawObj.archived, false);
  const rawReminder = pickDefined(rawObj.reminderEnabled, rawObj.reminder_enabled, false);
  const rawPausedFrom = pickDefined(rawObj.pausedFromDate, rawObj.paused_from_date, null);
  const rawPausedUntil = pickDefined(rawObj.pausedUntilDate, rawObj.paused_until_date, null);
  const rawCreatedDate = pickDefined(rawObj.createdDate, rawObj.created_date, null);
  const rawPausedRanges = pickDefined(rawObj.pausedRanges, rawObj.paused_ranges, undefined);
  const rawPausedDates = pickDefined(rawObj.pausedDates, rawObj.paused_dates, undefined);

  const pausedRanges = Array.isArray(rawPausedRanges)
    ? rawPausedRanges
        .filter(
          (r): r is { start: string; end: string } =>
            Boolean(
              r &&
                typeof r === 'object' &&
                isValidDateKey((r as { start?: string }).start) &&
                isValidDateKey((r as { end?: string }).end)
            )
        )
        .map((r) => ({ start: r.start, end: r.end }))
    : undefined;

  const pausedDates = Array.isArray(rawPausedDates)
    ? rawPausedDates.filter((d): d is string => typeof d === 'string' && isValidDateKey(d))
    : undefined;

  return {
    id: String(pickDefined(rawObj.id, rawObj.trackerId, rawObj.tracker_id, `habit_${Date.now()}_${idx}`)),
    title: String(pickDefined(rawObj.title, rawObj.name, 'Untitled Habit')),
    icon: String(pickDefined(rawObj.icon, rawObj.emoji, '✨')),
    sortOrder: Number(pickDefined(rawObj.sortOrder, rawObj.sort_order, idx)) || idx,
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
    targetCount: Math.max(
      1,
      Number(pickDefined(rawObj.targetCount, rawObj.target_count, 1)) || 1
    ),
    timeOfDay:
      rawTimeOfDay === 'morning' ||
      rawTimeOfDay === 'afternoon' ||
      rawTimeOfDay === 'evening' ||
      rawTimeOfDay === 'anytime'
        ? rawTimeOfDay
        : 'anytime',
    weeklyTarget: Math.max(
      0,
      Math.min(7, Number(pickDefined(rawObj.weeklyTarget, rawObj.weekly_target, 7)) ?? 7)
    ),
    isArchived: rawArchived === true || rawArchived === 1 || rawArchived === 'true',
    reminderEnabled: rawReminder === true || rawReminder === 1 || rawReminder === 'true',
    reminderTime: String(pickDefined(rawObj.reminderTime, rawObj.reminder_time, '21:00')),
    pausedUntilDate:
      typeof rawPausedUntil === 'string' && isValidDateKey(rawPausedUntil)
        ? rawPausedUntil
        : null,
    ...(typeof rawPausedFrom === 'string' && isValidDateKey(rawPausedFrom)
      ? { pausedFromDate: rawPausedFrom }
      : {}),
    ...(pausedRanges && pausedRanges.length > 0 ? { pausedRanges } : {}),
    ...(pausedDates && pausedDates.length > 0 ? { pausedDates } : {}),
    ...(typeof rawCreatedDate === 'string' && isValidDateKey(rawCreatedDate)
      ? { createdDate: rawCreatedDate }
      : {}),
    defaultFocusMinutes: Math.max(
      5,
      Math.min(
        180,
        Number(pickDefined(rawObj.defaultFocusMinutes, rawObj.default_focus_minutes, 25)) || 25
      )
    ),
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
  );

  const rawCompleted = pickDefined(rawObj.completed, rawObj.isCompleted, rawObj.is_completed);
  const rawCount = pickDefined(
    rawObj.count,
    rawObj.value,
    rawObj.completions,
    rawCompleted !== undefined ? (rawCompleted ? 1 : 0) : 1
  );
  const count = Math.max(0, Number(rawCount) || 0);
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

  return {
    dateString,
    count,
    timestamp,
    notes,
    trackerId,
  };
}

export function parseBackupJson(rawText: string): ParsedBackupPreview {
  const parsedRoot = JSON.parse(rawText);
  if (!parsedRoot || typeof parsedRoot !== 'object') {
    throw new Error('Invalid JSON backup file.');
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

  const rawTrackers: Record<string, unknown>[] = Array.isArray(rawTrackersSource)
    ? (rawTrackersSource.filter((t) => t && typeof t === 'object') as Record<string, unknown>[])
    : [];
  const trackers = rawTrackers.map((t, i) => sanitizeTracker(t, i));

  const fallbackTrackerId = trackers[0]?.id ?? 'imported_habit';
  const entries: HabitEntry[] = [];

  // 1. Extract entries from top-level array or object map
  if (Array.isArray(rawEntriesSource)) {
    for (const item of rawEntriesSource) {
      if (!item || typeof item !== 'object') continue;
      const parsed = extractEntryFromRaw(
        item as Record<string, unknown>,
        fallbackTrackerId
      );
      if (parsed) entries.push(parsed);
    }
  } else if (rawEntriesSource && typeof rawEntriesSource === 'object') {
    // Support map formats: { "trackerId": [entries] } OR { "YYYY-MM-DD": count | entryObj }
    for (const [key, val] of Object.entries(rawEntriesSource as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (!item || typeof item !== 'object') continue;
          const parsed = extractEntryFromRaw(item as Record<string, unknown>, key);
          if (parsed) entries.push(parsed);
        }
      } else if (typeof val === 'number') {
        const ds = normalizeDateString(key);
        if (ds) {
          entries.push({
            dateString: ds,
            count: Math.max(0, val),
            timestamp: new Date(`${ds}T12:00:00`).getTime(),
            notes: null,
            trackerId: fallbackTrackerId,
          });
        }
      } else if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        const parsed = extractEntryFromRaw(
          { dateString: key, ...obj },
          fallbackTrackerId
        );
        if (parsed) entries.push(parsed);
      }
    }
  }

  // 2. Also extract nested entries/logs embedded directly inside tracker objects
  rawTrackers.forEach((rawT, idx) => {
    const tid = trackers[idx]?.id ?? fallbackTrackerId;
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
        if (!item || typeof item !== 'object') continue;
        const parsed = extractEntryFromRaw(item as Record<string, unknown>, tid);
        if (parsed) entries.push(parsed);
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
        notes: e.notes ?? prev.notes,
        timestamp: Math.max(prev.timestamp, e.timestamp),
      });
    }
  }
  const cleanEntries = Array.from(dedupedMap.values());

  if (trackers.length === 0 && cleanEntries.length > 0) {
    const seenIds = Array.from(new Set(cleanEntries.map((e) => e.trackerId)));
    seenIds.forEach((id, i) => {
      trackers.push(sanitizeTracker({ id, title: i === 0 ? 'Imported Habit' : id, icon: '🌱' }, i));
    });
  }

  const preferences: Record<string, string> = {};
  const rawPrefs = pickDefined(data.preferences, root.preferences, data.settings);
  if (rawPrefs && typeof rawPrefs === 'object') {
    for (const [k, v] of Object.entries(rawPrefs as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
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

  return {
    formatLabel,
    version: payload.version,
    exportedAt: payload.exported_at,
    deviceName: payload.deviceName || 'Unknown',
    trackerCount: trackers.length,
    entryCount: cleanEntries.length,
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
        if (payload.trackers.length > 0) {
          await db.trackers.bulkPut(payload.trackers);
        }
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
        // Merge trackers, entries, and theme/font preferences
        if (payload.trackers.length > 0) {
          await db.trackers.bulkPut(payload.trackers);
        }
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

        const prefKeysToMerge = Object.entries(payload.preferences).filter(
          ([k, v]) => v !== '' && k !== 'active_focus_session_json'
        );
        if (prefKeysToMerge.length > 0) {
          await db.preferences.bulkPut(
            prefKeysToMerge.map(([key, value]) => ({ key, value }))
          );
        }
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
