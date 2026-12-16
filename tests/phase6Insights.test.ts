import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_PREFERENCES } from '../src/db/database';
import { HabitEntry, PreferencesMap, Tracker } from '../src/types/etcha';
import { DEMO_TRACKER_ID } from '../src/utils/habits';
import { computePhase6Insights } from '../src/utils/insights';

function makePrefs(overrides: Partial<PreferencesMap> = {}): PreferencesMap {
  return { ...DEFAULT_PREFERENCES, ...overrides };
}

function makeTracker(overrides: Partial<Tracker> & { id: string }): Tracker {
  return {
    title: 'Habit',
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

function iterUtcDates(
  startIso: string,
  endIso: string,
  fn: (iso: string, utcDow: number, index: number) => void
): void {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  let idx = 0;
  while (cur.getTime() <= end.getTime()) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    fn(`${y}-${m}-${d}`, cur.getUTCDay(), idx++);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
}

describe('Phase 6 — Insights & Behavioral Intelligence', () => {
  it('analyzes full 3-year history without truncation, distinguishing paused months and computing YoY comparisons', () => {
    const start = '2024-01-01';
    const today = '2026-12-15';
    const tracker = makeTracker({
      id: 'read_3yr',
      title: 'Deep Reading',
      createdDate: start,
      // Entire July 2025 paused -> must appear as pct: null (paused), never 0%
      pausedRanges: [{ start: '2025-07-01', end: '2025-07-31' }],
    });

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, _dow, i) => {
      if (iso >= '2025-07-01' && iso <= '2025-07-31') return;
      const year = iso.slice(0, 4);
      // 2024: 50% (even days), 2025 (non-paused): 75% (3 of 4 days), 2026: 100%
      const hit =
        year === '2024'
          ? i % 2 === 0
          : year === '2025'
          ? i % 4 !== 0
          : true;
      if (hit) {
        entries.push({
          trackerId: tracker.id,
          dateString: iso,
          count: 1,
          timestamp: 1000,
          notes: null,
        });
      }
    });

    const report = computePhase6Insights([tracker], entries, makePrefs(), tracker.id, today);

    // Must cover all 36 calendar months from Jan 2024 to Dec 2026 (no lookback truncation)
    assert.equal(report.monthlyTrends.length, 36);
    assert.equal(report.monthlyTrends[0].monthKey, '2024-01');
    assert.equal(report.monthlyTrends[35].monthKey, '2026-12');
    assert.equal(report.monthlyTrends[35].isPartialCurrentMonth, true);

    // Paused month (July 2025) must be pct === null with pausedDays === 31
    const july2025 = report.monthlyTrends.find((m) => m.monthKey === '2025-07');
    assert.ok(july2025);
    assert.equal(july2025.pct, null);
    assert.equal(july2025.scheduled, 0);
    assert.equal(july2025.pausedDays, 31);

    // Yearly trends across all 3 years
    assert.equal(report.yearlyTrends.length, 3);
    assert.equal(report.yearlyTrends[0].year, 2024);
    assert.equal(report.yearlyTrends[0].pct, 50);
    assert.equal(report.yearlyTrends[1].year, 2025);
    assert.ok((report.yearlyTrends[1].pct ?? 0) >= 74 && (report.yearlyTrends[1].pct ?? 0) <= 76);
    assert.equal(report.yearlyTrends[2].year, 2026);
    assert.equal(report.yearlyTrends[2].pct, 100);

    // YoY comparison: 2026 vs 2025 (~+25 pts)
    assert.equal(report.yoyComparison.status, 'ready');
    assert.ok((report.yoyComparison.deltaPct ?? 0) >= 24);
    assert.equal(report.confidenceLevel, 'high');
  });

  it('respects weekday/custom schedules and weekly_quota targets without turning rest days into misses', () => {
    const start = '2026-01-05'; // Monday
    const today = '2026-03-01'; // Sunday (8 full weeks)
    const mwfHabit = makeTracker({
      id: 'mwf_lift',
      title: 'Strength',
      frequencyType: 'custom_days',
      targetDays: 'MON,WED,FRI',
      createdDate: start,
    });
    const weeklyHabit = makeTracker({
      id: 'wk_cardio',
      title: 'Cardio',
      frequencyType: 'weekly_quota',
      weeklyTarget: 3,
      createdDate: start,
    });

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, dow) => {
      // Complete MON & WED 100%, skip FRI 100% on mwfHabit
      if (dow === 1 || dow === 3) {
        entries.push({ trackerId: 'mwf_lift', dateString: iso, count: 1, timestamp: 1, notes: null });
      }
      // Cardio 3x/wk on Tue/Thu/Sat
      if (dow === 2 || dow === 4 || dow === 6) {
        entries.push({ trackerId: 'wk_cardio', dateString: iso, count: 1, timestamp: 1, notes: null });
      }
    });

    const mwfReport = computePhase6Insights(
      [mwfHabit, weeklyHabit],
      entries,
      makePrefs(),
      mwfHabit.id,
      today
    );

    // Unscheduled days (Tue, Thu, Sat, Sun) must have eligible === 0 & ratePct === null
    const tue = mwfReport.weekdayStats.find((w) => w.label === 'Tue')!;
    const sun = mwfReport.weekdayStats.find((w) => w.label === 'Sun')!;
    const mon = mwfReport.weekdayStats.find((w) => w.label === 'Mon')!;
    const fri = mwfReport.weekdayStats.find((w) => w.label === 'Fri')!;
    assert.equal(tue.eligible, 0);
    assert.equal(tue.ratePct, null);
    assert.equal(sun.eligible, 0);
    assert.equal(sun.ratePct, null);
    assert.equal(mon.eligible, 8);
    assert.equal(mon.ratePct, 100);
    assert.equal(fri.eligible, 8);
    assert.equal(fri.ratePct, 0);

    assert.equal(mwfReport.weekdayStatus, 'ready');
    assert.equal(mwfReport.weakestWeekday?.label, 'Fri');
    assert.ok(mwfReport.suggestions.some((s) => s.id === 'weekday_gap' && /Fri/i.test(s.detail)));

    // Weekly quota: 8 consecutive weeks at 100%
    const wkReport = computePhase6Insights(
      [mwfHabit, weeklyHabit],
      entries,
      makePrefs(),
      weeklyHabit.id,
      today
    );
    assert.equal(wkReport.yearlyTrends[0].pct, 100);
    assert.equal(wkReport.patterns.longestStreak, 8);
  });

  it('detects improving, declining, and avoidance habits accurately with recovery bounce-back metrics', () => {
    const start = '2026-08-01';
    const today = '2026-10-31';

    const improvingHabit = makeTracker({ id: 'imp', title: 'Journal', createdDate: start });
    const decliningHabit = makeTracker({ id: 'dec', title: 'Stretch', createdDate: start });
    const avoidHabit = makeTracker({
      id: 'avoid_sugar',
      title: 'No Late Sugar',
      type: 'bad',
      createdDate: start,
    });

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, dow, idx) => {
      const isRecent28 = iso >= '2026-10-04';
      // Improving: ~25% before Oct 4 -> ~92% in recent 28 days
      if ((isRecent28 && idx % 10 !== 0) || (!isRecent28 && idx % 4 === 0)) {
        entries.push({ trackerId: improvingHabit.id, dateString: iso, count: 1, timestamp: 1, notes: null });
      }
      // Declining: ~90% before Oct 4 -> ~30% in recent 28 days
      if ((!isRecent28 && idx % 10 !== 0) || (isRecent28 && idx % 3 === 0)) {
        entries.push({ trackerId: decliningHabit.id, dateString: iso, count: 1, timestamp: 1, notes: null });
      }
      // Avoidance habit: relapsed every 3 days earlier (Aug-Sep) on Fridays/Saturdays, clean in Oct except 1 slip
      if (!isRecent28 && (dow === 5 || dow === 6)) {
        entries.push({
          trackerId: avoidHabit.id,
          dateString: iso,
          count: 1,
          timestamp: 1,
          notes: '[MOOD:🌧️] Craving',
        });
      }
      if (iso === '2026-10-16') {
        entries.push({
          trackerId: avoidHabit.id,
          dateString: iso,
          count: 2,
          timestamp: 1,
          notes: '[MOOD:🌧️] Late party',
        });
      }
    });

    const trackers = [improvingHabit, decliningHabit, avoidHabit];
    const report = computePhase6Insights(trackers, entries, makePrefs(), avoidHabit.id, today);

    const impItem = report.habitMomentum.find((m) => m.trackerId === improvingHabit.id)!;
    const decItem = report.habitMomentum.find((m) => m.trackerId === decliningHabit.id)!;
    const avoidItem = report.habitMomentum.find((m) => m.trackerId === avoidHabit.id)!;

    assert.equal(impItem.status, 'improving');
    assert.ok((impItem.deltaPct ?? 0) >= 30);

    assert.equal(decItem.status, 'declining');
    assert.ok((decItem.deltaPct ?? 0) <= -30);

    // Avoidance habit improved significantly in recent 28d (fewer relapses => higher clean rate)
    assert.equal(avoidItem.status, 'improving');
    assert.ok((avoidItem.recentPct ?? 0) > (avoidItem.priorPct ?? 0));

    // Avoidance patterns & mood association
    assert.ok(report.patterns.missOrRelapseEpisodes >= 5);
    assert.ok(report.patterns.avgCleanRunBetweenRelapses !== null);
    assert.ok(report.patterns.moodAssociation && report.patterns.moodAssociation.mood === '🌧️');

    // Check bounce-back on improving habit (in recent period 1-day misses recover immediately)
    const impReport = computePhase6Insights(trackers, entries, makePrefs(), improvingHabit.id, today);
    assert.ok(impReport.patterns.recoveredEpisodes >= 3);
    assert.ok(impReport.patterns.avgSetbackLength !== null);
  });

  it('finds genuine cross-habit correlations, rejects trivial/uncorrelated pairs, and never claims causation', () => {
    const start = '2026-01-01';
    const today = '2026-02-28'; // 59 days

    const walk = makeTracker({ id: 'walk', title: 'Morning Walk', icon: '🚶', createdDate: start });
    const meditate = makeTracker({ id: 'meditate', title: 'Meditate', icon: '🧘', createdDate: start });
    const alwaysDone = makeTracker({ id: 'water', title: 'Drink Water', icon: '💧', createdDate: start });
    const randomCoin = makeTracker({ id: 'coin', title: 'Read News', icon: '📰', createdDate: start });
    const tooShort = makeTracker({ id: 'short', title: 'New Stretching', createdDate: '2026-02-20' });

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, _dow, idx) => {
      // Walk done on days where idx % 5 !== 0 and idx % 3 !== 0 (~53% of days)
      const walkDone = idx % 2 === 0;
      // Meditate strongly paired with Walk (done whenever Walk is done, missed when Walk is missed except 2 flipped days)
      const meditateDone = idx === 2 ? false : idx === 3 ? true : walkDone;
      // AlwaysDone 100% every day (zero variance -> must NOT show fake correlation)
      // RandomCoin orthogonal pattern: idx % 3 === 0 (independent of idx % 2 === 0)
      const coinDone = idx % 3 === 0;

      if (walkDone) entries.push({ trackerId: 'walk', dateString: iso, count: 1, timestamp: 1, notes: null });
      if (meditateDone) entries.push({ trackerId: 'meditate', dateString: iso, count: 1, timestamp: 1, notes: null });
      entries.push({ trackerId: 'water', dateString: iso, count: 1, timestamp: 1, notes: null });
      if (coinDone) entries.push({ trackerId: 'coin', dateString: iso, count: 1, timestamp: 1, notes: null });
      if (iso >= '2026-02-20') {
        entries.push({ trackerId: 'short', dateString: iso, count: 1, timestamp: 1, notes: null });
      }
    });

    const report = computePhase6Insights(
      [walk, meditate, alwaysDone, randomCoin, tooShort],
      entries,
      makePrefs(),
      walk.id,
      today
    );

    assert.equal(report.correlations.length, 1);
    const corr = report.correlations[0];
    assert.equal(corr.partnerId, 'meditate');
    assert.equal(corr.direction, 'positive');
    assert.ok(corr.phi >= 0.8);
    assert.ok(corr.deltaPct >= 70);
    assert.match(corr.disclaimer, /does not prove causation/i);

    // Zero-variance habit ('water'), independent habit ('coin'), and <14d habit ('short') rejected
    assert.ok(!report.correlations.some((c) => c.partnerId === 'water'));
    assert.ok(!report.correlations.some((c) => c.partnerId === 'coin'));
    assert.ok(!report.correlations.some((c) => c.partnerId === 'short'));
  });

  it('strictly excludes sample_mindful demo data from real-user insights unless explicitly inspecting demo', () => {
    const start = '2026-01-01';
    const today = '2026-02-20';

    const demo = makeTracker({
      id: DEMO_TRACKER_ID,
      title: 'Morning Walk (Demo)',
      createdDate: start,
    });
    const real1 = makeTracker({ id: 'real_1', title: 'Write', createdDate: start });
    const real2 = makeTracker({ id: 'real_2', title: 'Code', createdDate: start });

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, _dow, idx) => {
      // Make demo mirror real1 perfectly so a leaky correlation engine would pick it up!
      if (idx % 2 === 0) {
        entries.push({ trackerId: DEMO_TRACKER_ID, dateString: iso, count: 1, timestamp: 1, notes: null });
        entries.push({ trackerId: 'real_1', dateString: iso, count: 1, timestamp: 1, notes: null });
      } else {
        entries.push({ trackerId: 'real_2', dateString: iso, count: 1, timestamp: 1, notes: null });
      }
    });

    const realReport = computePhase6Insights(
      [demo, real1, real2],
      entries,
      makePrefs(),
      real1.id,
      today
    );

    assert.equal(realReport.isViewingDemo, false);
    assert.equal(realReport.demoExcludedCount, 1);
    assert.equal(realReport.activePortfolioCount, 2);
    assert.ok(realReport.habitMomentum.every((m) => m.trackerId !== DEMO_TRACKER_ID));
    assert.ok(realReport.correlations.every((c) => c.partnerId !== DEMO_TRACKER_ID));

    // Explicitly viewing demo isolates demo from real habits
    const demoReport = computePhase6Insights(
      [demo, real1, real2],
      entries,
      makePrefs(),
      DEMO_TRACKER_ID,
      today
    );
    assert.equal(demoReport.isViewingDemo, true);
    assert.equal(demoReport.scopeTrackersCount, 1);
    assert.equal(demoReport.correlations.length, 0);
    assert.match(demoReport.confidenceNote, /Sample habit mode/i);
  });

  it('guards small samples, multi-count calibration, and archived habits cleanly, and runs fast on multi-year data', () => {
    const today = '2026-12-15';

    // Brand-new habit with 3 days
    const brandNew = makeTracker({ id: 'new_3d', title: 'Piano', createdDate: '2026-12-13' });
    const newReport = computePhase6Insights([brandNew], [], makePrefs(), brandNew.id, today);
    assert.equal(newReport.confidenceLevel, 'early');
    assert.equal(newReport.weekdayStatus, 'insufficient_data');
    assert.equal(newReport.selectedMomentum?.status, 'insufficient_data');
    assert.equal(newReport.yoyComparison.status, 'insufficient_data');
    assert.equal(newReport.suggestions[0]?.id, 'build_baseline');

    // Multi-count partial calibration + archived guard
    const hydration = makeTracker({
      id: 'water_8',
      title: 'Water',
      targetCount: 4,
      createdDate: '2026-11-01',
    });
    const archivedHabit = makeTracker({
      id: 'old_habit',
      title: 'Old Stretch',
      isArchived: true,
      createdDate: '2025-01-01',
    });
    const entries: HabitEntry[] = [];
    iterUtcDates('2026-11-01', today, (iso, _dow, idx) => {
      // Mostly logs 2/4 partial
      entries.push({
        trackerId: hydration.id,
        dateString: iso,
        count: idx % 5 === 0 ? 4 : 2,
        timestamp: 1,
        notes: null,
      });
    });

    const multiReport = computePhase6Insights(
      [hydration, archivedHabit],
      entries,
      makePrefs(),
      hydration.id,
      today
    );
    assert.ok(multiReport.patterns.multiCountStats);
    assert.ok(multiReport.patterns.multiCountStats.partialOnlyPct >= 75);
    assert.ok(multiReport.suggestions.some((s) => s.id === 'target_calibration'));

    const archReport = computePhase6Insights(
      [hydration, archivedHabit],
      entries,
      makePrefs(),
      archivedHabit.id,
      today
    );
    assert.equal(archReport.suggestions[0]?.id, 'archived_scope');

    // Performance check: 3 years x 4 habits should complete well under 250ms
    const perfTrackers = Array.from({ length: 4 }, (_, k) =>
      makeTracker({ id: `perf_${k}`, title: `Perf ${k}`, createdDate: '2024-01-01' })
    );
    const perfEntries: HabitEntry[] = [];
    iterUtcDates('2024-01-01', today, (iso, _dow, idx) => {
      for (let k = 0; k < 4; k++) {
        if ((idx + k) % 3 !== 0) {
          perfEntries.push({
            trackerId: `perf_${k}`,
            dateString: iso,
            count: 1,
            timestamp: 1,
            notes: null,
          });
        }
      }
    });

    const t0 = performance.now();
    const perfReport = computePhase6Insights(
      perfTrackers,
      perfEntries,
      makePrefs(),
      'perf_0',
      today
    );
    const elapsedMs = performance.now() - t0;
    assert.equal(perfReport.monthlyTrends.length, 36);
    assert.ok(elapsedMs < 500, `Expected multi-year insights under 500ms, got ${elapsedMs.toFixed(1)}ms`);
  });
});
