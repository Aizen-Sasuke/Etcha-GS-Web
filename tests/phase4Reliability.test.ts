import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  completeFocusSessionAtomically,
  db,
  formatDatabaseError,
  persistFocusSessionState,
  saveTrackerRecord,
  upsertHabitEntry,
} from '../src/db/database';
import { FocusSessionState, PreferencesMap, Tracker } from '../src/types/etcha';
import {
  advanceFocusSession,
  createDefaultFocusSession,
  formatFocusDisplay,
  normalizeFocusSession,
} from '../src/utils/focusTimer';
import {
  evaluateDueReminders,
  pruneFiredReminderKeys,
} from '../src/utils/reminders';
import { getNotificationPermissionStatus } from '../src/utils/celebrations';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { DEFAULT_PREFERENCES } from '../src/db/database';

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  return {
    id: overrides.id ?? 'habit_focus',
    title: overrides.title ?? 'Deep Work',
    icon: overrides.icon ?? '🎯',
    sortOrder: overrides.sortOrder ?? 0,
    accentColor: overrides.accentColor ?? null,
    type: overrides.type ?? 'good',
    frequencyType: overrides.frequencyType ?? 'daily',
    targetDays: overrides.targetDays ?? 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: overrides.targetCount ?? 1,
    timeOfDay: overrides.timeOfDay ?? 'anytime',
    weeklyTarget: overrides.weeklyTarget ?? 7,
    isArchived: overrides.isArchived ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTime: overrides.reminderTime ?? '21:00',
    pausedUntilDate: overrides.pausedUntilDate ?? null,
    pausedFromDate: overrides.pausedFromDate ?? null,
    pausedRanges: overrides.pausedRanges,
    createdDate: overrides.createdDate ?? '2026-12-01',
    defaultFocusMinutes: overrides.defaultFocusMinutes ?? 25,
  };
}

function makePrefs(overrides: Partial<PreferencesMap> = {}): PreferencesMap {
  return {
    ...DEFAULT_PREFERENCES,
    ...overrides,
  };
}

async function resetDb() {
  await db.transaction(
    'rw',
    [db.trackers, db.entries, db.preferences, db.snapshots, db.syncQueue, db.tombstones],
    async () => {
      await db.entries.clear();
      await db.trackers.clear();
      await db.preferences.clear();
      await db.snapshots.clear();
      await db.syncQueue.clear();
      await db.tombstones.clear();
    }
  );
}

describe('Phase 4 — Focus Timer, Reminders & Reliability', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('advances stopwatch using wall-clock time without background-tab drift and guards backward clock jumps', () => {
    const startMs = 1_700_000_000_000;
    const base: FocusSessionState = {
      ...createDefaultFocusSession('habit_focus', startMs),
      mode: 'stopwatch',
      durationSeconds: 0,
      isRunning: true,
    };

    // Simulate throttled background tab waking up 15.6 seconds later
    const step1 = advanceFocusSession(base, startMs + 15_600);
    assert.equal(step1.didAdvance, true);
    assert.equal(step1.nextSession.elapsedSeconds, 15);
    // Preserves 600ms sub-second remainder in anchor so next second finishes after 400ms
    assert.equal(step1.nextSession.lastTickAt, startMs + 15_000);

    const step2 = advanceFocusSession(step1.nextSession, startMs + 16_050);
    assert.equal(step2.nextSession.elapsedSeconds, 16);
    assert.equal(step2.nextSession.lastTickAt, startMs + 16_000);

    // Guard against backward system clock adjustment
    const backwards = advanceFocusSession(step2.nextSession, startMs + 5_000);
    assert.equal(backwards.didAdvance, false);
    assert.equal(backwards.nextSession.elapsedSeconds, 16);
    assert.equal(backwards.nextSession.lastTickAt, startMs + 5_000);

    assert.equal(formatFocusDisplay(3665), '01:01:05');
    assert.equal(formatFocusDisplay(75), '01:15');
  });

  it('handles countdown & Pomodoro phase overflows accurately across reload/sleep boundaries', () => {
    const startMs = 1_700_000_000_000;

    // Countdown (10m) sleeps for 14m -> completes once, stops cleanly
    const countdown: FocusSessionState = {
      trackerId: 'habit_focus',
      mode: 'countdown',
      phase: 'focus',
      isRunning: true,
      durationSeconds: 10 * 60,
      elapsedSeconds: 60,
      lastTickAt: startMs,
      completedCycles: 0,
    };
    const cdRes = advanceFocusSession(countdown, startMs + 14 * 60 * 1000);
    assert.equal(cdRes.completions.length, 1);
    assert.equal(cdRes.completions[0].minutes, 10);
    assert.equal(cdRes.nextSession.isRunning, false);
    assert.equal(cdRes.nextSession.elapsedSeconds, 0);
    assert.equal(cdRes.nextSession.completedCycles, 1);

    // Pomodoro focus (25m) sleeps for 27m -> logs completion, transitions into break with 2m elapsed
    const pomoFocus: FocusSessionState = {
      trackerId: 'habit_focus',
      mode: 'pomodoro',
      phase: 'focus',
      isRunning: true,
      durationSeconds: 25 * 60,
      elapsedSeconds: 0,
      lastTickAt: startMs,
      completedCycles: 0,
    };
    const pomoMidBreak = advanceFocusSession(pomoFocus, startMs + 27 * 60 * 1000);
    assert.equal(pomoMidBreak.completions.length, 1);
    assert.equal(pomoMidBreak.breakCompleted, false);
    assert.equal(pomoMidBreak.nextSession.phase, 'break');
    assert.equal(pomoMidBreak.nextSession.isRunning, true);
    assert.equal(pomoMidBreak.nextSession.elapsedSeconds, 2 * 60);
    assert.equal(pomoMidBreak.nextSession.durationSeconds, 5 * 60);
    assert.equal(pomoMidBreak.nextSession.completedCycles, 1);

    // Pomodoro focus + break (35m away) -> logs completion, stops cleanly waiting at next focus cycle
    const pomoFull = advanceFocusSession(pomoFocus, startMs + 35 * 60 * 1000);
    assert.equal(pomoFull.completions.length, 1);
    assert.equal(pomoFull.breakCompleted, true);
    assert.equal(pomoFull.nextSession.phase, 'focus');
    assert.equal(pomoFull.nextSession.isRunning, false);
    assert.equal(pomoFull.nextSession.elapsedSeconds, 0);
    assert.equal(pomoFull.nextSession.durationSeconds, 25 * 60);
  });

  it('normalizes malformed saved focus session JSON defensively', () => {
    const nowMs = 1_700_000_000_000;
    const normalized = normalizeFocusSession(
      {
        trackerId: '',
        mode: 'invalid_mode',
        phase: 'break',
        isRunning: true,
        durationSeconds: -50,
        elapsedSeconds: Number.NaN,
        lastTickAt: nowMs + 999999,
        completedCycles: -3,
      },
      'fallback_id',
      nowMs
    );
    assert.equal(normalized.trackerId, 'fallback_id');
    assert.equal(normalized.mode, 'pomodoro');
    assert.equal(normalized.phase, 'break');
    assert.equal(normalized.durationSeconds, 5 * 60);
    assert.equal(normalized.elapsedSeconds, 0);
    assert.equal(normalized.lastTickAt, nowMs);
    assert.equal(normalized.completedCycles, 0);

    const invalidPhase = normalizeFocusSession(
      { mode: 'countdown', phase: 'break', durationSeconds: 999999 },
      'fallback_id',
      nowMs
    );
    assert.equal(invalidPhase.phase, 'focus');
    assert.equal(invalidPhase.durationSeconds, 180 * 60);
  });

  it('atomically persists focus completion entry and next session state in IndexedDB', async () => {
    const habit = makeTracker({ id: 'deep_work', title: 'Deep Work' });
    await db.trackers.put(habit);

    const nextSession: FocusSessionState = {
      trackerId: habit.id,
      mode: 'pomodoro',
      phase: 'break',
      isRunning: true,
      durationSeconds: 5 * 60,
      elapsedSeconds: 0,
      lastTickAt: 1_700_000_000_000,
      completedCycles: 1,
    };

    const res1 = await completeFocusSessionAtomically({
      trackerId: habit.id,
      dateString: '2026-12-16',
      minutes: 25,
      completionCount: 1,
      nextSession,
    });
    assert.ok(res1.entry);
    assert.equal(res1.entry.count, 1);
    assert.ok(res1.entry.notes?.includes('25m'));

    const prefRow = await db.preferences.get('active_focus_session_json');
    assert.ok(prefRow);
    assert.equal(JSON.parse(prefRow.value).phase, 'break');

    // Missing tracker still safely updates/resets focus preference without crashing
    const resMissing = await completeFocusSessionAtomically({
      trackerId: 'deleted_habit',
      dateString: '2026-12-16',
      minutes: 25,
      nextSession: { ...nextSession, isRunning: false, phase: 'focus' },
    });
    assert.equal(resMissing.entry, null);
    const updatedPref = await db.preferences.get('active_focus_session_json');
    assert.equal(JSON.parse(updatedPref!.value).isRunning, false);

    await persistFocusSessionState(null);
    const clearedPref = await db.preferences.get('active_focus_session_json');
    assert.equal(clearedPref?.value, '');
  });

  it('evaluates global and multiple per-habit reminders without collisions and respects pause/vacation/completion', () => {
    // 2026-12-16 21:00 local time
    const now = new Date(2026, 11, 16, 21, 0, 10);
    const firedKeys = new Set<string>();

    const h1 = makeTracker({
      id: 'h_read',
      title: 'Read',
      reminderEnabled: true,
      reminderTime: '21:00',
    });
    const h2 = makeTracker({
      id: 'h_meditate',
      title: 'Meditate',
      reminderEnabled: true,
      reminderTime: '21:00',
    });
    const hDone = makeTracker({
      id: 'h_water',
      title: 'Water',
      targetCount: 2,
      reminderEnabled: true,
      reminderTime: '21:00',
    });
    const hPaused = makeTracker({
      id: 'h_paused',
      title: 'Paused',
      reminderEnabled: true,
      reminderTime: '21:00',
      pausedFromDate: '2026-12-15',
      pausedUntilDate: '2026-12-18',
    });
    const hAvoid = makeTracker({
      id: 'h_avoid',
      title: 'No Sugar',
      type: 'bad',
      reminderEnabled: true,
      reminderTime: '21:00',
    });

    const prefs = makePrefs({
      reminders_enabled: 'true',
      reminder_time: '21:00',
    });

    const entries = [
      {
        trackerId: 'h_water',
        dateString: '2026-12-16',
        count: 2,
        timestamp: now.getTime(),
        notes: null,
      },
    ];

    const first = evaluateDueReminders({
      now,
      rolloverHour: 0,
      prefs,
      trackers: [h1, h2, hDone, hPaused, hAvoid],
      entries,
      firedKeys,
    });

    // Global + h_read + h_meditate + h_avoid should ALL fire (no collision!)
    assert.equal(first.due.length, 4);
    assert.deepEqual(
      first.due.map((d) => (d.kind === 'global' ? 'global' : d.trackerId)),
      ['global', 'h_read', 'h_meditate', 'h_avoid']
    );

    for (const d of first.due) firedKeys.add(d.key);

    // Subsequent poll in the same minute must not duplicate
    const second = evaluateDueReminders({
      now: new Date(2026, 11, 16, 21, 0, 45),
      lastCheckedAtMs: now.getTime(),
      rolloverHour: 0,
      prefs,
      trackers: [h1, h2, hDone, hPaused, hAvoid],
      entries,
      firedKeys,
    });
    assert.equal(second.due.length, 0);

    // Vacation Mode suppresses reminders cleanly
    const vacationRes = evaluateDueReminders({
      now,
      rolloverHour: 0,
      prefs: makePrefs({
        reminders_enabled: 'true',
        reminder_time: '21:00',
        vacation_enabled: 'true',
        vacation_start_date: '2026-12-15',
        vacation_end_date: '2026-12-20',
      }),
      trackers: [h1],
      entries: [],
      firedKeys: new Set(),
    });
    assert.equal(vacationRes.due.length, 0);

    // 1-minute catch-up window when background tab wakes up at 21:01 after checking at 20:59
    const missedMinRes = evaluateDueReminders({
      now: new Date(2026, 11, 16, 21, 1, 5),
      lastCheckedAtMs: new Date(2026, 11, 16, 20, 59, 50).getTime(),
      rolloverHour: 0,
      prefs,
      trackers: [h1],
      entries: [],
      firedKeys: new Set(),
    });
    assert.equal(missedMinRes.due.length, 2); // global + h1 from 21:00

    // Pruning stale fired keys when date advances
    pruneFiredReminderKeys(firedKeys, '2026-12-17');
    assert.equal(firedKeys.size, 0);
  });

  it('rejects invalid database writes and maps IndexedDB failure types clearly', async () => {
    await assert.rejects(
      () => saveTrackerRecord(makeTracker({ title: '   ' })),
      /Habit title cannot be empty/
    );
    await assert.rejects(
      () => upsertHabitEntry('habit_focus', 'invalid-date', 1, null),
      /Invalid entry date/
    );
    await assert.rejects(
      () => upsertHabitEntry('habit_focus', '2026-12-16', -2, null),
      /zero or a positive number/
    );

    const quotaErr = formatDatabaseError(
      Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
      'Fallback'
    );
    assert.match(quotaErr.message, /storage is full/i);

    const closedErr = formatDatabaseError(
      Object.assign(new Error('closed'), { name: 'DatabaseClosedError' }),
      'Fallback'
    );
    assert.match(closedErr.message, /connection closed/i);

    const abortErr = formatDatabaseError(
      Object.assign(new Error('abort'), { name: 'AbortError' }),
      'Fallback'
    );
    assert.match(abortErr.message, /interrupted/i);
  });

  it('reports notification permission safely and derives ErrorBoundary recovery state on crash', () => {
    assert.equal(getNotificationPermissionStatus(), 'unsupported');

    const crash = new Error('Unexpected render crash');
    const derived = ErrorBoundary.getDerivedStateFromError(crash);
    assert.equal(derived.hasError, true);
    assert.equal(derived.error, crash);
  });
});
