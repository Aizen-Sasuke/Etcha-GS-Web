import React, { Suspense, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Award, Flame, Plus, Sparkles, TrendingUp } from 'lucide-react';
import { HabitEntry, PreferencesMap, Tracker } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { accentOnSurface, contrastOn, rgba } from '../theme/contrast';
import {
  addDays,
  buildPauseChecker,
  computeCorrelationInsights,
  computeTrackerConsistency,
  computeTrackerMetrics,
  DAILY_MILESTONES,
  dateKeyToEpochDay,
  getEffectiveTodayDate,
  getTrackerStartDate,
  isValidDateKey,
  parseDateKey,
  WEEKLY_MILESTONES,
} from '../utils/habits';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const LazyInsightsPanel = lazyWithRetry(() =>
  import('./InsightsPanel').then((m) => ({ default: m.InsightsPanel }))
);

interface AnalyticsViewProps {
  trackers: Tracker[];
  entries: HabitEntry[];
  prefs: PreferencesMap;
  selectedTrackerId: string;
  onSelectTracker: (id: string) => void;
  subTab?: 'overview' | 'heatmap' | 'insights';
  onChangeSubTab?: (tab: 'overview' | 'heatmap' | 'insights') => void;
  onNewHabit?: () => void;
  onOpenHome?: () => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = React.memo(({
  trackers,
  entries,
  prefs,
  selectedTrackerId,
  onSelectTracker,
  subTab: controlledSubTab,
  onChangeSubTab,
  onNewHabit,
  onOpenHome,
}) => {
  const { theme, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const [internalSubTab, setInternalSubTab] = useState<'overview' | 'heatmap' | 'insights'>('overview');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: 'overview' | 'heatmap' | 'insights') => {
    setInternalSubTab(next);
    onChangeSubTab?.(next);
  };
  const [rangeMode, setRangeMode] = useState<'all' | 'year'>('year');
  const [selectedHeatDay, setSelectedHeatDay] = useState<{
    date: string;
    count: number;
    status: string;
  } | null>(null);

  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const todayStr = getEffectiveTodayDate(rollover);
  const currentYear = todayStr.slice(0, 4);

  const current = useMemo(
    () =>
      trackers.find((t) => t.id === selectedTrackerId) ??
      trackers[0] ??
      null,
    [trackers, selectedTrackerId]
  );

  const habitAccent = current?.accentColor || theme.primary;
  const habitAccentSafe = accentOnSurface(
    habitAccent,
    theme.card,
    theme.textPrimary,
    4.5
  );

  const currentEntries = useMemo(() => {
    if (!current) return [];
    return entries.filter((e) => e.trackerId === current.id);
  }, [current, entries]);

  const metrics = useMemo(() => {
    if (!current) return null;
    return computeTrackerMetrics(current, currentEntries, prefs, todayStr);
  }, [current, currentEntries, prefs, todayStr]);

  const trackerStartDate = useMemo(() => {
    if (!current) return todayStr;
    return getTrackerStartDate(current, currentEntries, todayStr);
  }, [current, currentEntries, todayStr]);

  const isPausedChecker = useMemo(
    () => (current ? buildPauseChecker(current) : () => false),
    [current]
  );

  const trackerEntries = useMemo(() => {
    if (!current) return [];
    const todayEpoch = dateKeyToEpochDay(todayStr);
    return currentEntries.filter(
      (e) =>
        e.count > 0 &&
        isValidDateKey(e.dateString) &&
        dateKeyToEpochDay(e.dateString) <= todayEpoch &&
        !isPausedChecker(dateKeyToEpochDay(e.dateString))
    );
  }, [current, currentEntries, isPausedChecker, todayStr]);

  const scopedEntries = useMemo(() => {
    if (rangeMode === 'all') return trackerEntries;
    return trackerEntries.filter((e) => e.dateString.startsWith(currentYear));
  }, [trackerEntries, rangeMode, currentYear]);

  // Monthly Trend (12 months)
  const monthlyData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => ({
      label: new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'short' }),
      count: 0,
    }));
    for (const e of scopedEntries) {
      const mIdx = parseInt(e.dateString.slice(5, 7), 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        months[mIdx].count += e.count;
      }
    }
    const max = Math.max(1, ...months.map((m) => m.count));
    return { months, max };
  }, [scopedEntries]);

  // Day-of-week distribution (Mon..Sun)
  const dowData = useMemo(() => {
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const counts = new Array(7).fill(0);
    for (const e of scopedEntries) {
      const jsDow = parseDateKey(e.dateString).getDay();
      const idx = jsDow === 0 ? 6 : jsDow - 1;
      counts[idx] += 1;
    }
    const max = Math.max(1, ...counts);
    return { labels, counts, max };
  }, [scopedEntries]);

  // Current Month Consistency (respecting habit creation date, schedule, and paused dates)
  const monthConsistency = useMemo(() => {
    if (!current || subTab !== 'overview') {
      return { pct: 0, hits: 0, scheduled: 0, eligibleDays: 0, pausedDays: 0 };
    }
    const monthStart = `${todayStr.slice(0, 7)}-01`;
    return computeTrackerConsistency(
      current,
      currentEntries,
      prefs,
      monthStart,
      todayStr,
      todayStr
    );
  }, [current, currentEntries, prefs, subTab, todayStr]);

  // 365-Day Heatmap (53 columns x 7 rows) — computed only when heatmap tab is active
  const heatmap = useMemo(() => {
    if (subTab !== 'heatmap') {
      return { weeks: [], activeDays365: 0, totalCount365: 0, cleanDays365: 0 };
    }
    const map = new Map<string, number>();
    for (const e of trackerEntries) {
      map.set(e.dateString, (map.get(e.dateString) ?? 0) + e.count);
    }

    const start365 = addDays(todayStr, -364);
    const startDow = parseDateKey(start365).getDay(); // 0=Sun..6=Sat
    const mondayOffset = startDow === 0 ? 6 : startDow - 1;
    const gridStart = addDays(start365, -mondayOffset);
    const start365Epoch = dateKeyToEpochDay(start365);
    const todayEpoch = dateKeyToEpochDay(todayStr);
    const startDateEpoch = dateKeyToEpochDay(trackerStartDate);

    const weeks: {
      date: string;
      count: number;
      inRange: boolean;
      isPaused: boolean;
      isBeforeStart: boolean;
    }[][] = [];
    let cursor = gridStart;
    let cursorEpoch = dateKeyToEpochDay(gridStart);
    let activeDays365 = 0;
    let totalCount365 = 0;
    let cleanDays365 = 0;

    for (let w = 0; w < 53; w++) {
      const col: {
        date: string;
        count: number;
        inRange: boolean;
        isPaused: boolean;
        isBeforeStart: boolean;
      }[] = [];
      for (let r = 0; r < 7; r++) {
        const inRange = cursorEpoch >= start365Epoch && cursorEpoch <= todayEpoch;
        const isPaused = Boolean(current && inRange && isPausedChecker(cursorEpoch));
        const isBeforeStart = inRange && cursorEpoch < startDateEpoch;
        const count = inRange && !isPaused ? map.get(cursor) ?? 0 : 0;
        if (inRange && !isPaused && !isBeforeStart) {
          if (count > 0) {
            activeDays365++;
            totalCount365 += count;
          } else if (current?.type === 'bad') {
            cleanDays365++;
          }
        }
        col.push({ date: cursor, count, inRange, isPaused, isBeforeStart });
        cursor = addDays(cursor, 1);
        cursorEpoch += 1;
      }
      weeks.push(col);
      if (cursorEpoch > todayEpoch) break;
    }

    return { weeks, activeDays365, totalCount365, cleanDays365 };
  }, [current, isPausedChecker, subTab, trackerEntries, trackerStartDate, todayStr]);

  const insights = useMemo(() => {
    if (!current || subTab !== 'overview') return [];
    return computeCorrelationInsights(current, trackers, entries, prefs, todayStr);
  }, [current, entries, prefs, subTab, todayStr, trackers]);

  if (!current || !metrics) {
    return (
      <div className="mx-auto max-w-3xl rounded-3xl p-8 text-center glass-card space-y-4">
        <div className="space-y-1.5">
          <p className="text-base font-bold" style={{ color: theme.textPrimary }}>
            No Habits to Analyze Yet
          </p>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Add your first habit and start checking in to inspect streaks, year heatmaps, and behavioral insights.
          </p>
        </div>
        {onNewHabit && (
          <button
            type="button"
            onClick={onNewHabit}
            className="theme-cta inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>Create First Habit</span>
          </button>
        )}
      </div>
    );
  }

  const isAvoidance = current.type === 'bad';
  const errorSafe = theme.isDark ? '#F87171' : '#B91C1C';
  const milestones =
    current.frequencyType === 'weekly_quota'
      ? WEEKLY_MILESTONES
      : DAILY_MILESTONES;
  const milestoneUnit =
    current.frequencyType === 'weekly_quota' ? 'wk' : 'd';

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header + Habit Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
              Analytics & Streaks
            </h1>
            {onOpenHome && (
              <button
                type="button"
                onClick={onOpenHome}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold glass-subtle"
                style={{ color: habitAccentSafe }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Today & Calendar</span>
              </button>
            )}
          </div>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Long-term consistency, milestones, and behavioral correlations
          </p>
        </div>

        {/* Sub-tab switch */}
        <div
          className="flex items-center gap-1 rounded-2xl p-1 glass-subtle"
          role="tablist"
          aria-label="Analytics view mode"
        >
          <button
            role="tab"
            aria-selected={subTab === 'overview'}
            onClick={() => setSubTab('overview')}
            className="relative min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold"
            style={{
              color: subTab === 'overview' ? contrastOn(theme.primary) : theme.textSecondary,
            }}
          >
            {subTab === 'overview' && (
              <motion.span
                layoutId="analytics_subtab"
                className="absolute inset-0 rounded-xl"
                style={{ backgroundColor: theme.primary }}
              />
            )}
            <span className="relative z-10">Analytics & Streaks</span>
          </button>
          <button
            role="tab"
            aria-selected={subTab === 'heatmap'}
            onClick={() => setSubTab('heatmap')}
            className="relative min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold"
            style={{
              color: subTab === 'heatmap' ? contrastOn(theme.primary) : theme.textSecondary,
            }}
          >
            {subTab === 'heatmap' && (
              <motion.span
                layoutId="analytics_subtab"
                className="absolute inset-0 rounded-xl"
                style={{ backgroundColor: theme.primary }}
              />
            )}
            <span className="relative z-10">Year Heatmap</span>
          </button>
          <button
            role="tab"
            aria-selected={subTab === 'insights'}
            onClick={() => setSubTab('insights')}
            className="relative min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-semibold"
            style={{
              color: subTab === 'insights' ? contrastOn(theme.primary) : theme.textSecondary,
            }}
          >
            {subTab === 'insights' && (
              <motion.span
                layoutId="analytics_subtab"
                className="absolute inset-0 rounded-xl"
                style={{ backgroundColor: theme.primary }}
              />
            )}
            <span className="relative z-10">Insights</span>
          </button>
        </div>
      </div>

      {/* Habit selector chips (includes archived habits with preserved logs) */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
        role="group"
        aria-label="Select habit to inspect"
      >
        {trackers.map((t) => {
          const selected = t.id === current.id;
          const tAccent = t.accentColor || theme.primary;
          return (
            <motion.button
              key={t.id}
              aria-pressed={selected}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => onSelectTracker(t.id)}
              className="theme-chip flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
              style={{
                backgroundColor: selected
                  ? tAccent
                  : rgba(theme.border, theme.isDark ? 0.14 : 0.06),
                color: selected ? contrastOn(tAccent) : theme.textPrimary,
                border: `1px solid ${selected ? tAccent : rgba(theme.border, 0.15)}`,
              }}
            >
              <span>{t.icon}</span>
              <span>{t.title}</span>
              {t.isArchived && (
                <span className="opacity-70 text-[10px]">(Archived)</span>
              )}
            </motion.button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {subTab === 'overview' ? (
          <motion.div
            key="overview"
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: prefersReduced ? 0.01 : timings.normalMs / 1000, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
          {/* 4 Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <motion.div whileHover={{ y: -2 }} className="rounded-3xl p-4 glass-card">
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                {isAvoidance ? 'Clean days' : 'Total logged days'}
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                {isAvoidance ? metrics.successfulDays : metrics.totalDays}
              </p>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} className="rounded-3xl p-4 glass-card">
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                {isAvoidance ? 'Relapses' : 'Total count'}
              </p>
              <p
                className="mt-1.5 text-2xl font-bold tabular-nums"
                style={{ color: isAvoidance && metrics.relapseCount > 0 ? errorSafe : theme.textPrimary }}
              >
                {isAvoidance ? metrics.relapseCount : metrics.totalCount}
              </p>
              {isAvoidance && (
                <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                  {metrics.relapseDays} relapse day{metrics.relapseDays === 1 ? '' : 's'}
                </p>
              )}
            </motion.div>
            <motion.div whileHover={{ y: -2 }} className="rounded-3xl p-4 glass-card">
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                Habit Strength
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums" style={{ color: habitAccentSafe }}>
                {metrics.strengthScore}%
              </p>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                {metrics.strengthLabel}
              </p>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} className="rounded-3xl p-4 glass-card">
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                {isAvoidance ? 'Clean / Best streak' : 'Active / Best streak'}
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                {metrics.currentStreak}
                <span className="text-sm font-normal opacity-60">
                  {' '}
                  / {metrics.bestStreak}
                </span>
              </p>
            </motion.div>
          </div>

          {/* Range toggle + Monthly Consistency */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4 glass-card">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span style={{ color: theme.textPrimary }}>
                  {isAvoidance
                    ? `This Month Clean Rate (${monthConsistency.hits}/${monthConsistency.scheduled} clean days)`
                    : `This Month Consistency (${monthConsistency.hits}/${monthConsistency.scheduled} scheduled)`}
                </span>
                <span className="tabular-nums" style={{ color: habitAccentSafe }}>
                  {monthConsistency.pct}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={monthConsistency.pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={isAvoidance ? 'This month clean rate' : 'This month consistency'}
                className="h-2.5 w-full overflow-hidden rounded-full glass-subtle"
              >
                <motion.div
                  initial={prefersReduced ? false : { scaleX: 0 }}
                  animate={{
                    scaleX: Math.max(0, Math.min(1, monthConsistency.pct / 100)),
                  }}
                  transition={timings.progressTransition}
                  className="theme-progress-fill h-full w-full rounded-full"
                  style={{
                    transformOrigin: 'left center',
                    ...(current.accentColor
                      ? {
                          backgroundColor: habitAccent,
                          backgroundImage: 'none',
                        }
                      : {}),
                  }}
                />
              </div>
            </div>

            <div
              className="flex items-center gap-1 rounded-xl p-1 glass-subtle"
              role="group"
              aria-label="Chart time range"
            >
              <button
                aria-pressed={rangeMode === 'year'}
                onClick={() => setRangeMode('year')}
                className="relative min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold"
                style={{
                  color: rangeMode === 'year' ? contrastOn(habitAccent) : theme.textSecondary,
                }}
              >
                {rangeMode === 'year' && (
                  <motion.span
                    layoutId="analytics_range"
                    className="absolute inset-0 rounded-lg"
                    style={{ backgroundColor: habitAccent }}
                  />
                )}
                <span className="relative z-10">This Year</span>
              </button>
              <button
                aria-pressed={rangeMode === 'all'}
                onClick={() => setRangeMode('all')}
                className="relative min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold"
                style={{
                  color: rangeMode === 'all' ? contrastOn(habitAccent) : theme.textSecondary,
                }}
              >
                {rangeMode === 'all' && (
                  <motion.span
                    layoutId="analytics_range"
                    className="absolute inset-0 rounded-lg"
                    style={{ backgroundColor: habitAccent }}
                  />
                )}
                <span className="relative z-10">All Time</span>
              </button>
            </div>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Monthly Trend */}
            <div className="rounded-3xl p-5 glass-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  {isAvoidance ? 'Monthly Relapses' : 'Monthly Trend'}
                </h2>
                <TrendingUp
                  className="h-4 w-4"
                  style={{ color: isAvoidance ? errorSafe : habitAccentSafe }}
                />
              </div>
              <div
                role="img"
                aria-label={`${isAvoidance ? 'Monthly relapses' : 'Monthly trend'} chart for ${current.title}`}
                className="flex h-44 items-end gap-1.5 pt-2"
              >
                {monthlyData.months.map((m, idx) => {
                  const hPct = Math.max(6, Math.round((m.count / monthlyData.max) * 100));
                  const barTint = isAvoidance ? '#DC2626' : habitAccent;
                  return (
                    <div
                      key={m.label}
                      className="flex h-full flex-1 flex-col items-center gap-1.5"
                    >
                      <span
                        className="h-4 text-[10px] font-semibold tabular-nums leading-4"
                        style={{ color: theme.textSecondary }}
                      >
                        {m.count > 0 ? m.count : ''}
                      </span>
                      <div className="flex w-full flex-1 items-end">
                        <motion.div
                          key={`${current.id}_${rangeMode}_${m.label}_${m.count}`}
                          initial={prefersReduced ? false : { scaleY: 0, opacity: 0.35 }}
                          animate={{ scaleY: 1, opacity: 1 }}
                          transition={
                            prefersReduced
                              ? { duration: 0.01 }
                              : { delay: idx * 0.022, duration: 0.28, ease: [0.16, 1, 0.3, 1] }
                          }
                          className={`w-full rounded-t-lg ${
                            m.count > 0 && !current.accentColor && !isAvoidance
                              ? 'theme-chart-bar'
                              : ''
                          }`}
                          style={{
                            transformOrigin: 'bottom',
                            height: `${m.count > 0 ? hPct : 5}%`,
                            ...(m.count > 0 && !current.accentColor && !isAvoidance
                              ? {}
                              : {
                                  backgroundColor:
                                    m.count > 0
                                      ? barTint
                                      : rgba(theme.border, 0.14),
                                }),
                          }}
                        />
                      </div>
                      <span
                        className="text-[10px] font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        {m.label.slice(0, 1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Day-of-Week Distribution */}
            <div className="rounded-3xl p-5 glass-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  {isAvoidance ? 'Relapse Day-of-Week' : 'Day-of-Week Rhythm'}
                </h2>
                <Flame
                  className="h-4 w-4"
                  style={{ color: isAvoidance ? errorSafe : habitAccentSafe }}
                />
              </div>
              <div
                role="img"
                aria-label={`${isAvoidance ? 'Relapse day-of-week' : 'Day-of-week rhythm'} chart for ${current.title}`}
                className="flex h-44 items-end gap-2.5 pt-2"
              >
                {dowData.labels.map((lbl, idx) => {
                  const val = dowData.counts[idx];
                  const hPct = Math.max(6, Math.round((val / dowData.max) * 100));
                  const barTint = isAvoidance ? '#DC2626' : habitAccent;
                  return (
                    <div
                      key={lbl}
                      className="flex h-full flex-1 flex-col items-center gap-1.5"
                    >
                      <span
                        className="h-4 text-[10px] font-semibold tabular-nums leading-4"
                        style={{ color: theme.textSecondary }}
                      >
                        {val > 0 ? val : ''}
                      </span>
                      <div className="flex w-full flex-1 items-end">
                        <motion.div
                          key={`${current.id}_${rangeMode}_${lbl}_${val}`}
                          initial={prefersReduced ? false : { scaleY: 0, opacity: 0.35 }}
                          animate={{ scaleY: 1, opacity: 1 }}
                          transition={
                            prefersReduced
                              ? { duration: 0.01 }
                              : { delay: idx * 0.026, duration: 0.28, ease: [0.16, 1, 0.3, 1] }
                          }
                          className={`w-full rounded-t-xl ${
                            val > 0 && !current.accentColor && !isAvoidance
                              ? 'theme-chart-bar'
                              : ''
                          }`}
                          style={{
                            transformOrigin: 'bottom',
                            height: `${val > 0 ? hPct : 5}%`,
                            ...(val > 0 && !current.accentColor && !isAvoidance
                              ? {}
                              : {
                                  backgroundColor:
                                    val > 0 ? barTint : rgba(theme.border, 0.14),
                                }),
                          }}
                        />
                      </div>
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        {lbl}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Milestones & Insights side-by-side on desktop */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
            {/* Streak Milestones */}
            <div className="rounded-3xl p-5 glass-card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  Streak Milestones
                </h2>
                <Award className="h-4 w-4" style={{ color: habitAccentSafe }} />
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {milestones.map((m) => {
                  const unlocked = metrics.bestStreak >= m;
                  return (
                    <motion.div
                      key={m}
                      whileHover={{ scale: 1.05, y: -2 }}
                      className="flex flex-col items-center justify-center rounded-2xl p-3 text-center"
                      style={{
                        backgroundColor: unlocked
                          ? rgba(habitAccent, 0.18)
                          : rgba(theme.border, theme.isDark ? 0.1 : 0.05),
                        border: `1px solid ${
                          unlocked ? habitAccent : rgba(theme.border, 0.14)
                        }`,
                        opacity: unlocked ? 1 : 0.55,
                      }}
                    >
                      <span className="text-base">{unlocked ? '🏆' : '🔒'}</span>
                      <span
                        className="mt-1 text-xs font-bold tabular-nums"
                        style={{ color: theme.textPrimary }}
                      >
                        {m}
                        {milestoneUnit}
                      </span>
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Behavioral & Habit Correlation Insights */}
            <div className="rounded-3xl p-5 glass-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" style={{ color: habitAccentSafe }} />
                  <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    Behavioral & Habit Correlation Insights
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('insights')}
                  className="min-h-[32px] rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap"
                  style={{ color: habitAccentSafe }}
                >
                  Full Insights →
                </button>
              </div>
              <div className="space-y-2.5">
                {insights.map((line, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="rounded-2xl px-4 py-3 text-sm glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    {line}
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      ) : subTab === 'heatmap' ? (
        /* Tab 2: Year Heatmap */
        <motion.div
          key="heatmap"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="rounded-3xl p-5 glass-card space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                {isAvoidance
                  ? '365-Day Avoidance & Relapse Heatmap'
                  : '365-Day Contribution Heatmap'}
              </h2>
              <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                {isAvoidance
                  ? `${heatmap.cleanDays365} clean days · ${heatmap.activeDays365} relapse days (${heatmap.totalCount365} relapses) over the past year`
                  : `${heatmap.activeDays365} active days · ${heatmap.totalCount365} total check-ins over the past year`}
              </p>
            </div>
            {selectedHeatDay && (
              <motion.div
                key={selectedHeatDay.date}
                role="status"
                aria-live="polite"
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold tabular-nums glass-elevated"
                style={{ color: theme.textPrimary }}
              >
                {selectedHeatDay.date}: {selectedHeatDay.status}
              </motion.div>
            )}
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="inline-flex items-start gap-2 md:gap-3">
              <div className="hidden sm:flex flex-col gap-1 lg:gap-1.5 pt-0.5 text-[10px] font-medium" style={{ color: theme.textSecondary }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <div key={d} className="flex h-3.5 lg:h-4 items-center">
                    {d}
                  </div>
                ))}
              </div>
              <div className="inline-flex gap-1 lg:gap-1.5">
                {heatmap.weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1 lg:gap-1.5">
                    {week.map((cell) => {
                      if (!cell.inRange) {
                        return <div key={cell.date} className="h-3.5 w-3.5 lg:h-4 lg:w-4" />;
                      }

                      let cellBg = rgba(theme.border, theme.isDark ? 0.18 : 0.09);
                      let statusText = `${cell.count}×`;

                      if (cell.isPaused) {
                        cellBg = rgba(theme.textSecondary, 0.12);
                        statusText = 'Paused';
                      } else if (cell.isBeforeStart) {
                        cellBg = rgba(theme.border, 0.06);
                        statusText = 'Before start';
                      } else if (isAvoidance) {
                        if (cell.count > 0) {
                          const relAlpha = Math.min(1, 0.48 + cell.count * 0.22);
                          cellBg = rgba('#DC2626', relAlpha);
                          statusText = `${cell.count}× relapse`;
                        } else {
                          cellBg = rgba(habitAccent, 0.32);
                          statusText = 'Clean day';
                        }
                      } else if (cell.count > 0) {
                        const intensity = Math.min(
                          1,
                          0.35 + (cell.count / Math.max(1, current.targetCount)) * 0.65
                        );
                        cellBg = rgba(habitAccent, intensity);
                      }

                      return (
                        <button
                          key={cell.date}
                          type="button"
                          onClick={() =>
                            setSelectedHeatDay({
                              date: cell.date,
                              count: cell.count,
                              status: statusText,
                            })
                          }
                          onMouseEnter={() =>
                            setSelectedHeatDay({
                              date: cell.date,
                              count: cell.count,
                              status: statusText,
                            })
                          }
                          aria-label={`${cell.date}: ${statusText}`}
                          title={`${cell.date}: ${statusText}`}
                          className="h-3.5 w-3.5 lg:h-4 lg:w-4 rounded-[4px] transition-transform duration-150 hover:scale-125 active:scale-90 motion-reduce:transition-none motion-reduce:transform-none"
                          style={{ backgroundColor: cellBg }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {isAvoidance ? (
            <div className="flex items-center justify-end gap-3 text-[11px]" style={{ color: theme.textSecondary }}>
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-3 w-3 rounded-[3px]"
                  style={{ backgroundColor: rgba(habitAccent, 0.32) }}
                />
                Clean
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-3 w-3 rounded-[3px]"
                  style={{ backgroundColor: rgba(theme.textSecondary, 0.12) }}
                />
                Paused / N/A
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-3 w-3 rounded-[3px]"
                  style={{ backgroundColor: rgba('#DC2626', 0.8) }}
                />
                Relapse
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-1.5 text-[11px]" style={{ color: theme.textSecondary }}>
              <span>Less</span>
              {[0, 0.35, 0.6, 0.8, 1].map((alpha, i) => (
                <span
                  key={i}
                  className="h-3 w-3 rounded-[3px]"
                  style={{
                    backgroundColor:
                      alpha === 0
                        ? rgba(theme.border, theme.isDark ? 0.18 : 0.09)
                        : rgba(habitAccent, alpha),
                  }}
                />
              ))}
              <span>More</span>
            </div>
          )}
        </motion.div>
      ) : (
        <Suspense
          fallback={
            <div
              role="status"
              aria-live="polite"
              className="rounded-3xl p-8 text-center glass-card text-xs font-medium"
              style={{ color: theme.textSecondary }}
            >
              Analyzing habit history...
            </div>
          }
        >
          <LazyInsightsPanel
            trackers={trackers}
            entries={entries}
            prefs={prefs}
            selectedTrackerId={current.id}
            onSelectTracker={onSelectTracker}
          />
        </Suspense>
      )}
      </AnimatePresence>
    </div>
  );
});
