import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { DEFAULT_PREFERENCES, db } from '../src/db/database';
import { HabitEntry, PreferencesMap, Tracker } from '../src/types/etcha';
import {
  addDays,
  applyPauseUpdate,
  computeCorrelationInsights,
  computeTrackerConsistency,
  computeTrackerMetrics,
  isTrackerPausedOnDate,
} from '../src/utils/habits';

function makePrefs(overrides: Partial<PreferencesMap> = {}): PreferencesMap {
  return { ...DEFAULT_PREFERENCES, ...overrides };
}

function makeTracker(overrides: Partial<Tracker> & { id: string }): Tracker {
  return {
    title: 'Test Habit',
    icon: '🌱',
    sortOrder: 0,
    accentColor: null,
    type: 'good',
    frequencyType: 'daily',
    targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: 1,
    timeOfDay: 'anytime',
    weeklyTarget: 7,
    isArchived: false,
    reminderEnabled: false,
    reminderTime: '09:00',
    pausedUntilDate: null,
    defaultFocusMinutes: 25,
    ...overrides,
  };
}

/**
 * Independent calendar helper using native JS UTC Date strictly inside tests
 * so expected values are verified independently from src/utils/habits.ts.
 */
function iterUtcDates(
  startIso: string,
  endIso: string,
  fn: (iso: string, utcDow: number) => void
): void {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  while (cur.getTime() <= end.getTime()) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    fn(`${y}-${m}-${d}`, cur.getUTCDay());
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
}

function countCalendarDaysInclusive(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.floor((e - s) / 86400000) + 1;
}

describe('Phase 2 — Habit Mathematics & Analytics Integrity', () => {
  beforeEach(async () => {
    await db.entries.clear();
    await db.trackers.clear();
    await db.preferences.clear();
  });

  it('handles 2+ year good habit streaks (perfect, inconsistent, broken) beyond 730/1500-day limits', async () => {
    const start = '2024-01-01';
    const today = '2026-12-15'; // 2024 (366, leap) + 2025 (365) + 2026 (349) = 1080 days
    const expectedTotalDays = countCalendarDaysInclusive(start, today);
    assert.equal(expectedTotalDays, 1080);

    const perfectHabit = makeTracker({
      id: 'perfect_2yr',
      title: 'Perfect Daily',
      createdDate: start,
    });
    const brokenHabit = makeTracker({
      id: 'broken_2yr',
      title: 'Broken Daily',
      createdDate: start,
    });
    await db.trackers.bulkPut([perfectHabit, brokenHabit]);

    const perfectEntries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso) => {
      perfectEntries.push({
        trackerId: perfectHabit.id,
        dateString: iso,
        count: 1,
        timestamp: 1000,
        notes: null,
      });
    });

    // Broken habit across 1080 days:
    // Segment A: 2024-01-01 .. 2025-02-04 (401 days) -> miss 2025-02-05
    // Segment B: 2025-02-06 .. 2025-07-05 (150 days) -> miss 2025-07-06..2026-12-02
    // Segment C: 2026-12-03 .. 2026-12-14 (12 days, today 2026-12-15 incomplete)
    const brokenEntries: HabitEntry[] = [];
    let expectedBrokenHits = 0;
    iterUtcDates(start, today, (iso) => {
      const inA = iso >= '2024-01-01' && iso <= '2025-02-04';
      const inB = iso >= '2025-02-06' && iso <= '2025-07-05';
      const inC = iso >= '2026-12-03' && iso <= '2026-12-14';
      if (inA || inB || inC) {
        expectedBrokenHits++;
        brokenEntries.push({
          trackerId: brokenHabit.id,
          dateString: iso,
          count: 1,
          timestamp: 1000,
          notes: null,
        });
      }
    });
    assert.equal(countCalendarDaysInclusive('2024-01-01', '2025-02-04'), 401);
    assert.equal(countCalendarDaysInclusive('2025-02-06', '2025-07-05'), 150);
    assert.equal(countCalendarDaysInclusive('2026-12-03', '2026-12-14'), 12);
    assert.equal(expectedBrokenHits, 401 + 150 + 12);

    await db.entries.bulkAdd([...perfectEntries, ...brokenEntries]);

    const trackers = await db.trackers.toArray();
    const entries = await db.entries.toArray();
    const prefs = makePrefs();

    const pMetrics = computeTrackerMetrics(
      trackers.find((t) => t.id === perfectHabit.id)!,
      entries,
      prefs,
      today
    );
    assert.equal(pMetrics.currentStreak, 1080);
    assert.equal(pMetrics.bestStreak, 1080);
    assert.equal(pMetrics.totalDays, 1080);

    const pConsistency = computeTrackerConsistency(
      perfectHabit,
      entries,
      prefs,
      start,
      today,
      today
    );
    assert.equal(pConsistency.hits, 1080);
    assert.equal(pConsistency.scheduled, 1080);
    assert.equal(pConsistency.pct, 100);

    const bMetrics = computeTrackerMetrics(
      trackers.find((t) => t.id === brokenHabit.id)!,
      entries,
      prefs,
      today
    );
    assert.equal(bMetrics.currentStreak, 12);
    assert.equal(bMetrics.bestStreak, 401);
    assert.equal(bMetrics.totalDays, 563);

    const bConsistency = computeTrackerConsistency(
      brokenHabit,
      entries,
      prefs,
      start,
      today,
      today
    );
    assert.equal(bConsistency.hits, 563);
    assert.equal(bConsistency.scheduled, 1080);
    assert.equal(bConsistency.pct, Math.round((563 / 1080) * 100)); // 52%

    // Verify missing yesterday as well yields currentStreak = 0 while preserving bestStreak
    const fullyBroken = makeTracker({
      id: 'fully_broken',
      createdDate: '2026-01-01',
    });
    const fbEntries: HabitEntry[] = [];
    iterUtcDates('2026-01-01', '2026-01-20', (iso) => {
      fbEntries.push({
        trackerId: fullyBroken.id,
        dateString: iso,
        count: 1,
        timestamp: 1000,
        notes: null,
      });
    });
    const fbMetrics = computeTrackerMetrics(fullyBroken, fbEntries, prefs, '2026-02-01');
    assert.equal(fbMetrics.currentStreak, 0);
    assert.equal(fbMetrics.bestStreak, 20);
  });

  it('tracks avoidance habit relapses without resetting best streak and distinguishes relapse analytics', async () => {
    const start = '2024-01-01';
    const today = '2026-12-15';
    const avoidHabit = makeTracker({
      id: 'smoke_free',
      title: 'Smoke-Free',
      type: 'bad',
      createdDate: start,
    });
    await db.trackers.put(avoidHabit);

    // Relapse dates:
    // - 2024-04-10 (count 1) -> prior clean: 2024-01-01..2024-04-09 = 100 days
    // - 2025-11-25 (count 3) -> prior clean: 2024-04-11..2025-11-24 = 593 days (BEST)
    // - 2026-10-01 (count 1) -> prior clean: 2025-11-26..2026-09-30 = 309 days
    // Current clean run: 2026-10-02..2026-12-15 = 75 days
    assert.equal(countCalendarDaysInclusive('2024-01-01', '2024-04-09'), 100);
    assert.equal(countCalendarDaysInclusive('2024-04-11', '2025-11-24'), 593);
    assert.equal(countCalendarDaysInclusive('2025-11-26', '2026-09-30'), 309);
    assert.equal(countCalendarDaysInclusive('2026-10-02', '2026-12-15'), 75);

    await db.entries.bulkAdd([
      {
        trackerId: avoidHabit.id,
        dateString: '2024-04-10',
        count: 1,
        timestamp: 1000,
        notes: '[MOOD:🌧️] Stressful week',
      },
      {
        trackerId: avoidHabit.id,
        dateString: '2025-11-25',
        count: 3,
        timestamp: 2000,
        notes: '[MOOD:🌧️] Slip',
      },
      {
        trackerId: avoidHabit.id,
        dateString: '2026-10-01',
        count: 1,
        timestamp: 3000,
        notes: null,
      },
      // Journal note on a clean day must remain clean (count = 0)
      {
        trackerId: avoidHabit.id,
        dateString: '2026-12-10',
        count: 0,
        timestamp: 4000,
        notes: 'Feeling steady and smoke-free',
      },
    ]);

    const entries = await db.entries.toArray();
    const prefs = makePrefs();

    const mBeforeTodayRelapse = computeTrackerMetrics(avoidHabit, entries, prefs, today);
    assert.equal(mBeforeTodayRelapse.currentStreak, 75);
    assert.equal(mBeforeTodayRelapse.cleanDays, 75);
    assert.equal(mBeforeTodayRelapse.bestStreak, 593);
    assert.equal(mBeforeTodayRelapse.relapseDays, 3);
    assert.equal(mBeforeTodayRelapse.relapseCount, 5);
    assert.equal(mBeforeTodayRelapse.successfulDays, 1080 - 3);

    // Month consistency in October 2026 (1 relapse on Oct 1 out of 31 days => 30/31 = 97%)
    const octConsistency = computeTrackerConsistency(
      avoidHabit,
      entries,
      prefs,
      '2026-10-01',
      '2026-10-31',
      today
    );
    assert.equal(octConsistency.hits, 30);
    assert.equal(octConsistency.scheduled, 31);
    assert.equal(octConsistency.pct, Math.round((30 / 31) * 100));

    // Insights must distinguish relapses vs completions
    const insights = computeCorrelationInsights(avoidHabit, [avoidHabit], entries, prefs, today);
    assert.ok(insights.some((line) => /relapse/i.test(line)));
    assert.ok(insights.every((line) => !/completions|strongest day/i.test(line)));

    // Now add a relapse today (2026-12-15): current streak breaks to 0 while bestStreak stays 593
    await db.entries.add({
      trackerId: avoidHabit.id,
      dateString: today,
      count: 1,
      timestamp: 5000,
      notes: null,
    });
    const updatedEntries = await db.entries.toArray();
    const mAfterTodayRelapse = computeTrackerMetrics(
      avoidHabit,
      updatedEntries,
      prefs,
      today
    );
    assert.equal(mAfterTodayRelapse.currentStreak, 0);
    assert.equal(mAfterTodayRelapse.cleanDays, 0);
    assert.equal(mAfterTodayRelapse.bestStreak, 593);
    assert.equal(mAfterTodayRelapse.relapseDays, 4);
    assert.equal(mAfterTodayRelapse.relapseCount, 6);
  });

  it('excludes paused dates from streaks & consistency and handles pause/resume boundaries accurately', () => {
    // 2026-01-01 .. 2026-07-19 (200 calendar days)
    const start = '2026-01-01';
    const today = '2026-07-19';
    assert.equal(countCalendarDaysInclusive(start, today), 200);

    // Pause 1: 2026-03-01 .. 2026-03-10 (10 days) - ended & recorded in pausedRanges
    // Pause 2: started 2026-06-15, user paused until 2026-06-25, then resumed early on 2026-06-21
    const pausePatch = applyPauseUpdate(
      {
        pausedFromDate: '2026-06-15',
        pausedUntilDate: '2026-06-25',
        pausedRanges: [{ start: '2026-03-01', end: '2026-03-10' }],
      },
      null,
      '2026-06-21'
    );
    // Resuming on 2026-06-21 must keep 2026-06-15..2026-06-20 paused and make 2026-06-21 active
    assert.equal(pausePatch.pausedUntilDate, null);
    assert.equal(pausePatch.pausedFromDate, null);
    assert.deepEqual(pausePatch.pausedRanges, [
      { start: '2026-03-01', end: '2026-03-10' },
      { start: '2026-06-15', end: '2026-06-20' },
    ]);

    // Now simulate setting a NEW future pause today (2026-07-19..2026-07-25) while preserving past pauses
    const futurePausePatch = applyPauseUpdate(
      pausePatch,
      '2026-07-25',
      today
    );

    const habit = makeTracker({
      id: 'paused_daily',
      createdDate: start,
      ...futurePausePatch,
    });

    // Critical check: setting a future pause starting 2026-07-19 must NOT mark 2026-01-15 as paused!
    assert.equal(isTrackerPausedOnDate(habit, '2026-01-15'), false);
    assert.equal(isTrackerPausedOnDate(habit, '2026-03-05'), true);
    assert.equal(isTrackerPausedOnDate(habit, '2026-06-20'), true);
    assert.equal(isTrackerPausedOnDate(habit, '2026-06-21'), false);
    assert.equal(isTrackerPausedOnDate(habit, '2026-07-19'), true);

    // Complete every non-paused day from 2026-01-01 through 2026-07-18 (200 - 10 - 6 - 1(today paused) = 183 days)
    const entries: HabitEntry[] = [];
    iterUtcDates(start, '2026-07-18', (iso) => {
      if ((iso >= '2026-03-01' && iso <= '2026-03-10') || (iso >= '2026-06-15' && iso <= '2026-06-20')) {
        return;
      }
      entries.push({
        trackerId: habit.id,
        dateString: iso,
        count: 1,
        timestamp: 1000,
        notes: null,
      });
    });
    assert.equal(entries.length, 183);

    const prefs = makePrefs();
    const metrics = computeTrackerMetrics(habit, entries, prefs, today);
    assert.equal(metrics.currentStreak, 183);
    assert.equal(metrics.bestStreak, 183);

    const consistency = computeTrackerConsistency(habit, entries, prefs, start, today, today);
    assert.equal(consistency.pausedDays, 17); // 10 + 6 + 1 (today 2026-07-19)
    assert.equal(consistency.hits, 183);
    assert.equal(consistency.scheduled, 183);
    assert.equal(consistency.pct, 100);

    // Resuming on 2026-07-26 and completing 2026-07-26 extends the streak across all pauses to 184
    const resumedHabit = makeTracker({
      ...habit,
      pausedFromDate: '2026-07-19',
      pausedUntilDate: '2026-07-25',
    });
    const entriesResumed = [
      ...entries,
      {
        trackerId: resumedHabit.id,
        dateString: '2026-07-26',
        count: 1,
        timestamp: 2000,
        notes: null,
      },
    ];
    const mResumed = computeTrackerMetrics(resumedHabit, entriesResumed, prefs, '2026-07-26');
    assert.equal(mResumed.currentStreak, 184);
    assert.equal(mResumed.bestStreak, 184);
  });

  it('calculates streaks and consistency accurately for weekday, custom_days, and 150-week weekly_quota schedules', () => {
    const start = '2024-01-01'; // Monday
    const today = '2026-11-15'; // Sunday -> exactly 150 full weeks (1050 days)
    assert.equal(countCalendarDaysInclusive(start, today), 150 * 7);

    const weekdayHabit = makeTracker({
      id: 'weekdays_2yr',
      frequencyType: 'weekdays',
      targetDays: 'MON,TUE,WED,THU,FRI',
      createdDate: start,
    });
    const customHabit = makeTracker({
      id: 'mwf_2yr',
      frequencyType: 'custom_days',
      targetDays: 'MON,WED,FRI',
      createdDate: start,
    });
    const weeklyHabit = makeTracker({
      id: 'weekly_150w',
      frequencyType: 'weekly_quota',
      weeklyTarget: 3,
      createdDate: start,
    });

    const weekdayEntries: HabitEntry[] = [];
    const customEntries: HabitEntry[] = [];
    const weeklyEntries: HabitEntry[] = [];
    let expectedWeekdayCount = 0;
    let expectedCustomCount = 0;

    iterUtcDates(start, today, (iso, dow) => {
      if (dow >= 1 && dow <= 5) {
        expectedWeekdayCount++;
        weekdayEntries.push({
          trackerId: weekdayHabit.id,
          dateString: iso,
          count: 1,
          timestamp: 1000,
          notes: null,
        });
      }
      if (dow === 1 || dow === 3 || dow === 5) {
        expectedCustomCount++;
        customEntries.push({
          trackerId: customHabit.id,
          dateString: iso,
          count: 1,
          timestamp: 1000,
          notes: null,
        });
        // 3x/week on Mon, Wed, Fri hits weekly quota every single week for 150 weeks
        weeklyEntries.push({
          trackerId: weeklyHabit.id,
          dateString: iso,
          count: 1,
          timestamp: 1000,
          notes: null,
        });
      }
    });

    const prefs = makePrefs();

    const wMetrics = computeTrackerMetrics(weekdayHabit, weekdayEntries, prefs, today);
    assert.equal(wMetrics.currentStreak, expectedWeekdayCount);
    assert.equal(wMetrics.bestStreak, expectedWeekdayCount);
    const wCons = computeTrackerConsistency(weekdayHabit, weekdayEntries, prefs, start, today, today);
    assert.equal(wCons.hits, expectedWeekdayCount);
    assert.equal(wCons.scheduled, expectedWeekdayCount);
    assert.equal(wCons.pct, 100);

    const cMetrics = computeTrackerMetrics(customHabit, customEntries, prefs, today);
    assert.equal(cMetrics.currentStreak, expectedCustomCount);
    assert.equal(cMetrics.bestStreak, expectedCustomCount);
    const cCons = computeTrackerConsistency(customHabit, customEntries, prefs, start, today, today);
    assert.equal(cCons.hits, expectedCustomCount);
    assert.equal(cCons.scheduled, expectedCustomCount);
    assert.equal(cCons.pct, 100);

    // 150 consecutive weeks (> old 104-week limit)
    const wkMetrics = computeTrackerMetrics(weeklyHabit, weeklyEntries, prefs, today);
    assert.equal(wkMetrics.currentStreak, 150);
    assert.equal(wkMetrics.bestStreak, 150);

    // Incomplete current week check: Wednesday 2026-11-18 with 0 logs this week yet
    // -> 150-week streak remains intact and November consistency isn't penalized for unfinished Mon-Wed
    const wedToday = '2026-11-18';
    const wkWedMetrics = computeTrackerMetrics(weeklyHabit, weeklyEntries, prefs, wedToday);
    assert.equal(wkWedMetrics.currentStreak, 150);
    assert.equal(wkWedMetrics.bestStreak, 150);
    const novPartialCons = computeTrackerConsistency(
      weeklyHabit,
      weeklyEntries,
      prefs,
      '2026-11-01',
      wedToday,
      wedToday
    );
    // Nov 1 (Sun): 1 day -> round(3*1/7)=0; Nov 2-8: 3/3; Nov 9-15: 3/3; Nov 16-18 (open Wed): 0/0
    assert.equal(novPartialCons.pct, 100);

    // Saturday 2026-11-21 with 0 logs all week (only Sun remains -> impossible to hit 3/3): streak breaks!
    const satToday = '2026-11-21';
    const wkSatMetrics = computeTrackerMetrics(weeklyHabit, weeklyEntries, prefs, satToday);
    assert.equal(wkSatMetrics.currentStreak, 0);
    assert.equal(wkSatMetrics.bestStreak, 150);

    // Leap month boundary check: Feb 2024 (29 days: Thu Feb 1..Thu Feb 29) for weekly_quota = 3
    // Mon-Sun slices in Feb 2024:
    // Feb 1-4 (4d => 2), Feb 5-11 (7d => 3), Feb 12-18 (7d => 3), Feb 19-25 (7d => 3), Feb 26-29 (4d => 2)
    // With Mon/Wed/Fri logs in Feb 2024: Feb 2(Fri)=1, 3x3=9, Feb 26(Mon)+Feb 28(Wed)=2 => 12 hits / 13 expected
    const feb2024Cons = computeTrackerConsistency(
      weeklyHabit,
      weeklyEntries,
      prefs,
      '2024-02-01',
      '2024-02-29',
      today
    );
    assert.equal(feb2024Cons.hits, 12);
    assert.equal(feb2024Cons.scheduled, 13);
    assert.equal(feb2024Cons.pct, Math.round((12 / 13) * 100));
  });

  it('never counts dates before a habit existed or future dates, and handles leap-year & year boundaries', () => {
    const prefs = makePrefs();

    // Case A: Created partway through December (2026-12-10), checked on 2026-12-15 (6 days elapsed)
    const midMonthHabit = makeTracker({
      id: 'mid_month',
      createdDate: '2026-12-10',
    });
    const midEntries: HabitEntry[] = [
      { trackerId: 'mid_month', dateString: '2026-12-10', count: 1, timestamp: 1, notes: null },
      { trackerId: 'mid_month', dateString: '2026-12-11', count: 1, timestamp: 1, notes: null },
      { trackerId: 'mid_month', dateString: '2026-12-12', count: 1, timestamp: 1, notes: null },
      { trackerId: 'mid_month', dateString: '2026-12-13', count: 1, timestamp: 1, notes: null },
      { trackerId: 'mid_month', dateString: '2026-12-14', count: 1, timestamp: 1, notes: null },
      // Future log on 2026-12-20 must NOT be counted
      { trackerId: 'mid_month', dateString: '2026-12-20', count: 1, timestamp: 1, notes: null },
    ];
    const decConsistency = computeTrackerConsistency(
      midMonthHabit,
      midEntries,
      prefs,
      '2026-12-01',
      '2026-12-31',
      '2026-12-15'
    );
    assert.equal(decConsistency.hits, 5);
    assert.equal(decConsistency.scheduled, 6);
    assert.equal(decConsistency.pct, 83);

    const midMetrics = computeTrackerMetrics(midMonthHabit, midEntries, prefs, '2026-12-15');
    assert.equal(midMetrics.currentStreak, 5);
    assert.equal(midMetrics.bestStreak, 5);
    assert.equal(midMetrics.totalDays, 5);

    // Case B: Brand new habit created today (2026-12-15) with 0 entries => 0/1 = 0% (never 0/15)
    const brandNew = makeTracker({
      id: 'brand_new',
      createdDate: '2026-12-15',
    });
    const newCons = computeTrackerConsistency(
      brandNew,
      [],
      prefs,
      '2026-12-01',
      '2026-12-31',
      '2026-12-15'
    );
    assert.equal(newCons.hits, 0);
    assert.equal(newCons.scheduled, 1);
    assert.equal(newCons.pct, 0);

    // Case C: Leap day & year-boundary stepping and habit created partway through Feb 2024
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2024-02-29', 1), '2024-03-01');
    assert.equal(addDays('2025-02-28', 1), '2025-03-01');
    assert.equal(addDays('2024-12-31', 1), '2025-01-01');

    const leapHabit = makeTracker({
      id: 'leap_habit',
      createdDate: '2024-02-15',
    });
    const leapEntries: HabitEntry[] = [];
    iterUtcDates('2024-02-15', '2024-03-02', (iso) => {
      leapEntries.push({
        trackerId: leapHabit.id,
        dateString: iso,
        count: 1,
        timestamp: 1,
        notes: null,
      });
    });
    const febCons = computeTrackerConsistency(
      leapHabit,
      leapEntries,
      prefs,
      '2024-02-01',
      '2024-02-29',
      '2024-03-02'
    );
    // Feb 15..29 inclusive in leap year 2024 = 15 days
    assert.equal(febCons.hits, 15);
    assert.equal(febCons.scheduled, 15);
    assert.equal(febCons.pct, 100);
  });
});
