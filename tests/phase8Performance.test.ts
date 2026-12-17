import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { DEFAULT_PREFERENCES } from '../src/db/database';
import { HabitEntry, PreferencesMap, Tracker } from '../src/types/etcha';
import {
  buildEntryAggregates,
  buildFrozenEpochSet,
  buildPauseChecker,
  buildScheduleChecker,
  computeConsistencyWithContext,
  computeTrackerConsistency,
  computeTrackerMetrics,
  dateKeyToEpochDay,
  getEffectiveStartEpoch,
  getVacationEpochBounds,
  groupEntriesByTracker,
} from '../src/utils/habits';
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

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Phase 8 — Performance & Bundle Architecture', () => {
  it('groups entries in a single pass identically to per-tracker filtering', () => {
    const entries: HabitEntry[] = [
      { trackerId: 'h1', dateString: '2026-01-01', count: 1, timestamp: 1, notes: null },
      { trackerId: 'h2', dateString: '2026-01-01', count: 2, timestamp: 2, notes: 'ok' },
      { trackerId: 'h1', dateString: '2026-01-02', count: 1, timestamp: 3, notes: null },
      { trackerId: 'h3', dateString: '2026-01-03', count: 0, timestamp: 4, notes: 'note' },
    ];

    const grouped = groupEntriesByTracker(entries);
    assert.equal(grouped.size, 3);
    assert.deepEqual(grouped.get('h1'), [entries[0], entries[2]]);
    assert.deepEqual(grouped.get('h2'), [entries[1]]);
    assert.deepEqual(grouped.get('h3'), [entries[3]]);
  });

  it('keeps computeConsistencyWithContext numerically identical to computeTrackerConsistency across schedule modes', () => {
    const prefs = makePrefs({
      streak_freeze_history: '2025-05-12',
      vacation_enabled: 'true',
      vacation_start_date: '2025-08-01',
      vacation_end_date: '2025-08-07',
    });
    const today = '2026-06-15';
    const todayEpoch = dateKeyToEpochDay(today);

    const trackers: Tracker[] = [
      makeTracker({
        id: 't_daily',
        createdDate: '2024-01-01',
        pausedRanges: [{ start: '2025-03-01', end: '2025-03-10' }],
      }),
      makeTracker({
        id: 't_quota',
        frequencyType: 'weekly_quota',
        weeklyTarget: 4,
        createdDate: '2024-01-01',
      }),
      makeTracker({
        id: 't_bad',
        type: 'bad',
        frequencyType: 'weekdays',
        createdDate: '2024-01-01',
      }),
    ];

    const entries: HabitEntry[] = [];
    iterUtcDates('2024-01-01', today, (iso, dow, idx) => {
      if (idx % 3 !== 0) {
        entries.push({ trackerId: 't_daily', dateString: iso, count: 1, timestamp: idx, notes: null });
      }
      if (dow === 1 || dow === 3 || dow === 5) {
        entries.push({ trackerId: 't_quota', dateString: iso, count: 1, timestamp: idx, notes: null });
      }
      if (idx % 11 === 0) {
        entries.push({ trackerId: 't_bad', dateString: iso, count: 1, timestamp: idx, notes: null });
      }
    });

    const ranges: Array<[string, string]> = [
      ['2024-01-01', '2024-12-31'],
      ['2025-03-01', '2025-08-31'],
      ['2026-06-01', '2026-06-15'],
      ['2024-01-01', today],
    ];

    for (const tracker of trackers) {
      const agg = buildEntryAggregates(tracker.id, entries, todayEpoch);
      const startEpoch = getEffectiveStartEpoch(tracker, agg, todayEpoch);
      const isPaused = buildPauseChecker(tracker);
      const isScheduled = buildScheduleChecker(tracker);
      const frozenSet = buildFrozenEpochSet(prefs);
      const vacationBounds = getVacationEpochBounds(prefs);
      const isVacation = (d: number) =>
        vacationBounds !== null && d >= vacationBounds.start && d <= vacationBounds.end;

      for (const [rStart, rEnd] of ranges) {
        const direct = computeTrackerConsistency(tracker, entries, prefs, rStart, rEnd, today);
        const fast = computeConsistencyWithContext(
          tracker,
          { todayEpoch, startEpoch, agg, isPaused, isScheduled, frozenSet, isVacation },
          dateKeyToEpochDay(rStart),
          dateKeyToEpochDay(rEnd)
        );
        assert.deepEqual(fast, direct, `Mismatch for ${tracker.id} in ${rStart}..${rEnd}`);
      }
    }
  });

  it('computes 4-year multi-habit insights and metrics without truncation within budget', () => {
    const start = '2023-01-01';
    const today = '2026-12-31';
    const prefs = makePrefs();

    const trackers: Tracker[] = [
      makeTracker({
        id: 'h_daily',
        title: 'Morning Walk',
        createdDate: start,
        pausedRanges: [{ start: '2024-07-01', end: '2024-07-14' }],
      }),
      makeTracker({
        id: 'h_weekdays',
        title: 'Deep Work',
        frequencyType: 'weekdays',
        targetDays: 'MON,TUE,WED,THU,FRI',
        createdDate: start,
      }),
      makeTracker({
        id: 'h_custom',
        title: 'Strength',
        frequencyType: 'custom_days',
        targetDays: 'MON,WED,FRI',
        createdDate: '2023-06-01',
      }),
      makeTracker({
        id: 'h_quota',
        title: 'Mobility',
        frequencyType: 'weekly_quota',
        weeklyTarget: 3,
        createdDate: '2024-01-01',
      }),
      makeTracker({
        id: 'h_avoid',
        title: 'Zero Sugar',
        type: 'bad',
        createdDate: start,
      }),
      makeTracker({
        id: 'h_archived',
        title: 'Archived Habit',
        isArchived: true,
        createdDate: start,
      }),
    ];

    const entries: HabitEntry[] = [];
    iterUtcDates(start, today, (iso, dow, i) => {
      if (i % 5 !== 0) {
        entries.push({ trackerId: 'h_daily', dateString: iso, count: 1, timestamp: i, notes: null });
      }
      if (dow >= 1 && dow <= 5 && i % 4 !== 0) {
        entries.push({ trackerId: 'h_weekdays', dateString: iso, count: 1, timestamp: i, notes: null });
      }
      if (iso >= '2023-06-01' && (dow === 1 || dow === 3 || dow === 5)) {
        entries.push({ trackerId: 'h_custom', dateString: iso, count: 1, timestamp: i, notes: null });
      }
      if (iso >= '2024-01-01' && (dow === 2 || dow === 4 || dow === 6)) {
        entries.push({ trackerId: 'h_quota', dateString: iso, count: 1, timestamp: i, notes: null });
      }
      if (i % 14 === 0) {
        entries.push({ trackerId: 'h_avoid', dateString: iso, count: 1, timestamp: i, notes: null });
      }
    });

    const t0 = performance.now();
    const grouped = groupEntriesByTracker(entries);
    const metrics = trackers.map((tr) =>
      computeTrackerMetrics(tr, grouped.get(tr.id) ?? [], prefs, today)
    );
    const insights = computePhase6Insights(trackers, entries, prefs, 'h_daily', today);
    const elapsedMs = performance.now() - t0;

    // Preserves full 48 calendar months across all 4 years with zero lookback cap
    assert.equal(insights.monthlyTrends.length, 48);
    assert.equal(insights.yearlyTrends.length, 4);
    assert.equal(insights.portfolioYearlyTrends.length, 4);
    assert.equal(metrics.length, 6);
    assert.equal(insights.confidenceLevel, 'high');
    assert.ok(
      elapsedMs < 1500,
      `Expected 4-year metrics + Phase 6 insights under 1500ms, took ${elapsedMs.toFixed(1)}ms`
    );
  });

  it('maintains code splitting, deferred startup checks, pagination, and canvas/WebGL optimizations', () => {
    const appSrc = readSource('src/App.tsx');
    assert.match(appSrc, /lazy(?:WithRetry)?\(\(\)\s*=>\s*import\(['"]\.\/components\/AnalyticsView['"]\)/);
    assert.match(appSrc, /lazy(?:WithRetry)?\(\(\)\s*=>\s*import\(['"]\.\/components\/HistoryView['"]\)/);
    assert.match(appSrc, /lazy(?:WithRetry)?\(\(\)\s*=>\s*import\(['"]\.\/components\/SettingsView['"]\)/);
    assert.match(appSrc, /lazy(?:WithRetry)?\(\(\)\s*=>\s*import\(['"]\.\/components\/modals\/ThemeStudioModal['"]\)/);
    assert.match(appSrc, /from '\.\/services\/cloudSyncLoader'/);

    const loaderSrc = readSource('src/services/cloudSyncLoader.ts');
    assert.match(loaderSrc, /import\(['"]\.\/firebaseClient['"]\)/);
    assert.match(loaderSrc, /import\(['"]\.\/cloudSync['"]\)/);

    const analyticsSrc = readSource('src/components/AnalyticsView.tsx');
    assert.match(analyticsSrc, /lazy(?:WithRetry)?\(\(\)\s*=>\s*import\(['"]\.\/InsightsPanel['"]\)/);
    assert.ok(!analyticsSrc.includes('<motion.button\n                  key={cell.date}'));

    const historySrc = readSource('src/components/HistoryView.tsx');
    assert.match(historySrc, /HISTORY_PAGE_SIZE/);
    assert.match(historySrc, /setVisibleCount/);

    const opticalSrc = readSource('src/components/OpticalGlassFilters.tsx');
    assert.match(opticalSrc, /NORMAL_MAP_CACHE/);
    assert.match(opticalSrc, /glassMode === 'optical' \|\| forceActive/);

    const webglSrc = readSource('src/components/WebGLMaterialCanvas.tsx');
    assert.match(webglSrc, /React\.memo/);
    assert.match(webglSrc, /setPointerListening/);

    const celebrationSrc = readSource('src/components/CelebrationCanvas.tsx');
    assert.match(celebrationSrc, /React\.memo/);
    assert.match(celebrationSrc, /canvas\.width = 0;\s*\n\s*canvas\.height = 0;/);

    const backdropSrc = readSource('src/components/AmbientBackdrop.tsx');
    assert.match(backdropSrc, /React\.memo/);
    assert.match(backdropSrc, /createRadialGlowSprite/);
    assert.match(backdropSrc, /lastStormFlash/);
  });
});
