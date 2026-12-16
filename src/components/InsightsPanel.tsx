import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Compass,
  GitCompareArrows,
  Lightbulb,
  Minus,
  Repeat,
  ShieldCheck,
} from 'lucide-react';
import { HabitEntry, PreferencesMap, Tracker } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { accentOnSurface, contrastOn, rgba } from '../theme/contrast';
import {
  computePhase6Insights,
  HabitMomentumItem,
  MonthlyTrendPoint,
  YearlyTrendPoint,
} from '../utils/insights';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';

interface InsightsPanelProps {
  trackers: Tracker[];
  entries: HabitEntry[];
  prefs: PreferencesMap;
  selectedTrackerId: string;
  onSelectTracker: (id: string) => void;
}

export const InsightsPanel: React.FC<InsightsPanelProps> = ({
  trackers,
  entries,
  prefs,
  selectedTrackerId,
  onSelectTracker,
}) => {
  const { theme, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const [trendScope, setTrendScope] = useState<'habit' | 'portfolio'>('habit');
  const [trendGranularity, setTrendGranularity] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedPeriodInfo, setSelectedPeriodInfo] = useState<string | null>(null);

  const report = useMemo(
    () => computePhase6Insights(trackers, entries, prefs, selectedTrackerId),
    [trackers, entries, prefs, selectedTrackerId]
  );

  const current = report.selectedTracker;
  const habitAccent = current?.accentColor || theme.primary;
  const habitAccentSafe = accentOnSurface(
    habitAccent,
    theme.card,
    theme.textPrimary,
    4.5
  );
  const successSafe = theme.isDark ? '#4ADE80' : '#15803D';
  const warnSafe = theme.isDark ? '#FBBF24' : '#B45309';
  const errorSafe = theme.isDark ? '#F87171' : '#B91C1C';

  if (!current || !report.selectedMetrics) {
    return (
      <div className="rounded-3xl p-8 text-center glass-card">
        <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
          No habit history available yet
        </p>
        <p className="mt-1 text-xs" style={{ color: theme.textSecondary }}>
          Create a habit and log your first check-ins to unlock behavioral insights.
        </p>
      </div>
    );
  }

  const isAvoidance = current.type === 'bad';
  const isWeekly = current.frequencyType === 'weekly_quota';
  const streakUnit = isWeekly ? 'wk' : 'd';

  const activeMonthlyTrends: MonthlyTrendPoint[] =
    trendScope === 'portfolio' && report.activePortfolioCount > 0
      ? report.portfolioMonthlyTrends
      : report.monthlyTrends;

  const activeYearlyTrends: YearlyTrendPoint[] =
    trendScope === 'portfolio' && report.activePortfolioCount > 0
      ? report.portfolioYearlyTrends
      : report.yearlyTrends;

  const activeMom =
    trendScope === 'portfolio' && report.activePortfolioCount > 0
      ? report.portfolioMomComparison
      : report.momComparison;

  const activeYoy =
    trendScope === 'portfolio' && report.activePortfolioCount > 0
      ? report.portfolioYoyComparison
      : report.yoyComparison;

  const renderDeltaColor = (delta: number | null) => {
    if (delta === null) return theme.textSecondary;
    if (delta >= 5) return successSafe;
    if (delta <= -5) return errorSafe;
    return theme.textSecondary;
  };

  const renderMomentumRow = (item: HabitMomentumItem) => {
    const isSelected = item.trackerId === current.id;
    let deltaText = 'Early';
    let deltaColor = theme.textSecondary;
    let IconComp = Minus;

    if (item.status === 'improving' && item.deltaPct !== null) {
      deltaText = `+${item.deltaPct} pts`;
      deltaColor = successSafe;
      IconComp = ArrowUpRight;
    } else if (item.status === 'declining' && item.deltaPct !== null) {
      deltaText = `${item.deltaPct} pts`;
      deltaColor = errorSafe;
      IconComp = ArrowDownRight;
    } else if (item.status === 'steady' && item.deltaPct !== null) {
      deltaText = `${item.deltaPct > 0 ? '+' : ''}${item.deltaPct} pts`;
      deltaColor = theme.textSecondary;
    }

    return (
      <motion.button
        key={item.trackerId}
        type="button"
        whileHover={!prefersReduced ? { x: 2 } : undefined}
        whileTap={!prefersReduced ? { scale: 0.985 } : undefined}
        transition={timings.microSpring}
        onClick={() => onSelectTracker(item.trackerId)}
        className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors"
        style={{
          backgroundColor: isSelected
            ? rgba(habitAccent, theme.isDark ? 0.16 : 0.1)
            : 'transparent',
          borderBottom: `1px solid ${rgba(theme.border, 0.12)}`,
        }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="text-base">
              {item.icon}
            </span>
            <span
              className="truncate text-sm font-semibold"
              style={{ color: theme.textPrimary }}
            >
              {item.title}
            </span>
            {item.isArchived && (
              <span className="text-[11px]" style={{ color: theme.textSecondary }}>
                · Archived
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs" style={{ color: theme.textSecondary }}>
            {item.summary}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-right">
          <IconComp className="h-4 w-4" style={{ color: deltaColor }} aria-hidden="true" />
          <span
            className="text-xs font-bold tabular-nums whitespace-nowrap"
            style={{ color: deltaColor }}
          >
            {deltaText}
          </span>
        </div>
      </motion.button>
    );
  };

  return (
    <motion.div
      key="insights"
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
      transition={{ duration: prefersReduced ? 0.01 : timings.normalMs / 1000, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-5"
    >
      {/* 1. Scope & Confidence Header */}
      <div className="rounded-3xl p-4 sm:p-5 glass-card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden="true" className="text-lg">
                {current.icon}
              </span>
              <h2 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                {current.title} — Intelligence Summary
              </h2>
              {current.isArchived && (
                <span className="text-xs font-medium" style={{ color: warnSafe }}>
                  · Archived record
                </span>
              )}
              {report.isViewingDemo && (
                <span className="text-xs font-medium" style={{ color: warnSafe }}>
                  · Sample habit mode
                </span>
              )}
            </div>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              {report.confidenceNote}
              {report.totalPausedDays > 0 &&
                ` · ${report.totalPausedDays} paused day${report.totalPausedDays === 1 ? '' : 's'} excluded from misses.`}
              {report.demoExcludedCount > 0 &&
                ' · Sample demo habit excluded from real insights.'}
            </p>
          </div>

          <div className="flex items-center gap-4 text-right tabular-nums">
            <div>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                History span
              </p>
              <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                {report.totalSpanDays}d
              </p>
            </div>
            <div>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Scheduled
              </p>
              <p className="text-sm font-bold" style={{ color: habitAccentSafe }}>
                {report.totalScheduledDays}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. All-Time Consistency Trajectory (Monthly & Yearly) */}
      <div className="rounded-3xl p-5 glass-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                All-Time Consistency Trajectory
              </h2>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Full recorded history ({activeMonthlyTrends.length} month
                {activeMonthlyTrends.length === 1 ? '' : 's'}) · Missing/paused periods never count as misses
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!report.isViewingDemo && report.activePortfolioCount > 1 && (
              <div
                className="flex items-center gap-1 rounded-xl p-1 glass-subtle"
                role="group"
                aria-label="Trend scope"
              >
                <button
                  type="button"
                  aria-pressed={trendScope === 'habit'}
                  onClick={() => {
                    setTrendScope('habit');
                    setSelectedPeriodInfo(null);
                  }}
                  className="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: trendScope === 'habit' ? habitAccent : 'transparent',
                    color: trendScope === 'habit' ? contrastOn(habitAccent) : theme.textSecondary,
                  }}
                >
                  This Habit
                </button>
                <button
                  type="button"
                  aria-pressed={trendScope === 'portfolio'}
                  onClick={() => {
                    setTrendScope('portfolio');
                    setSelectedPeriodInfo(null);
                  }}
                  className="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: trendScope === 'portfolio' ? habitAccent : 'transparent',
                    color:
                      trendScope === 'portfolio' ? contrastOn(habitAccent) : theme.textSecondary,
                  }}
                >
                  All Active ({report.activePortfolioCount})
                </button>
              </div>
            )}

            <div
              className="flex items-center gap-1 rounded-xl p-1 glass-subtle"
              role="group"
              aria-label="Trend granularity"
            >
              <button
                type="button"
                aria-pressed={trendGranularity === 'monthly'}
                onClick={() => {
                  setTrendGranularity('monthly');
                  setSelectedPeriodInfo(null);
                }}
                className="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: trendGranularity === 'monthly' ? habitAccent : 'transparent',
                  color:
                    trendGranularity === 'monthly'
                      ? contrastOn(habitAccent)
                      : theme.textSecondary,
                }}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={trendGranularity === 'yearly'}
                onClick={() => {
                  setTrendGranularity('yearly');
                  setSelectedPeriodInfo(null);
                }}
                className="min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: trendGranularity === 'yearly' ? habitAccent : 'transparent',
                  color:
                    trendGranularity === 'yearly'
                      ? contrastOn(habitAccent)
                      : theme.textSecondary,
                }}
              >
                Yearly
              </button>
            </div>
          </div>
        </div>

        {/* MoM & YoY Summary Comparison Strip */}
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-2xl p-3.5 glass-subtle"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: theme.textPrimary }}>
                Month-over-Month
              </span>
              {activeMom.deltaPct !== null && (
                <span
                  className="font-bold tabular-nums"
                  style={{ color: renderDeltaColor(activeMom.deltaPct) }}
                >
                  {activeMom.deltaPct > 0 ? '+' : ''}
                  {activeMom.deltaPct} pts
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
              {activeMom.summary}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: theme.textPrimary }}>
                Year-over-Year
              </span>
              {activeYoy.deltaPct !== null && (
                <span
                  className="font-bold tabular-nums"
                  style={{ color: renderDeltaColor(activeYoy.deltaPct) }}
                >
                  {activeYoy.deltaPct > 0 ? '+' : ''}
                  {activeYoy.deltaPct} pts
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
              {activeYoy.summary}
            </p>
          </div>
        </div>

        {/* Period detail readout */}
        <AnimatePresence>
          {selectedPeriodInfo && (
            <motion.div
              key={selectedPeriodInfo}
              role="status"
              aria-live="polite"
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={timings.backdropTransition}
              className="rounded-xl px-3 py-2 text-xs font-semibold tabular-nums glass-subtle"
              style={{ color: theme.textPrimary }}
            >
              {selectedPeriodInfo}
            </motion.div>
          )}
        </AnimatePresence>

        {/* All-Time Scrollable Chart */}
        <AnimatePresence mode="wait">
          {trendGranularity === 'monthly' ? (
            <motion.div
              key={`monthly_${trendScope}_${current.id}`}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={timings.backdropTransition}
            >
              {activeMonthlyTrends.length === 0 ? (
                <p className="py-6 text-center text-xs" style={{ color: theme.textSecondary }}>
                  No monthly history recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto pb-2">
                  <div
                    role="img"
                    aria-label="All-time monthly consistency percentage chart"
                    className="flex h-48 items-end gap-2 pt-2"
                    style={{
                      minWidth: `${Math.max(100, activeMonthlyTrends.length * 42)}px`,
                    }}
                  >
                    {activeMonthlyTrends.map((m, idx) => {
                      const pct = m.pct;
                      const barHeight = pct === null ? 14 : Math.max(8, pct);
                      const detailStr =
                        pct === null
                          ? `${m.label}: Paused / Inactive (${m.pausedDays} paused day${m.pausedDays === 1 ? '' : 's'})`
                          : `${m.label}${m.isPartialCurrentMonth ? ' (in progress)' : ''}: ${pct}% (${m.hits}/${m.scheduled} scheduled${m.pausedDays > 0 ? ` · ${m.pausedDays} paused` : ''})`;

                      return (
                        <motion.button
                          key={m.monthKey}
                          type="button"
                          whileHover={!prefersReduced ? { y: -2 } : undefined}
                          whileTap={!prefersReduced ? { scale: 0.95 } : undefined}
                          onClick={() => setSelectedPeriodInfo(detailStr)}
                          onFocus={() => setSelectedPeriodInfo(detailStr)}
                          title={detailStr}
                          aria-label={detailStr}
                          className="flex h-full min-w-[34px] flex-1 flex-col items-center gap-1.5 rounded-lg p-0.5 text-center"
                        >
                          <span
                            className="h-4 text-[10px] font-semibold tabular-nums leading-4"
                            style={{ color: theme.textSecondary }}
                          >
                            {pct === null ? '—' : `${pct}%`}
                          </span>
                          <div className="flex w-full flex-1 items-end">
                            <motion.div
                              initial={prefersReduced ? false : { scaleY: 0, opacity: 0.4 }}
                              animate={{ scaleY: 1, opacity: 1 }}
                              transition={
                                prefersReduced
                                  ? { duration: 0.01 }
                                  : {
                                      delay: Math.min(idx * 0.018, 0.28),
                                      duration: 0.28,
                                      ease: [0.16, 1, 0.3, 1],
                                    }
                              }
                              className="w-full rounded-t-lg"
                              style={{
                                transformOrigin: 'bottom',
                                height: `${barHeight}%`,
                                backgroundColor:
                                  pct === null
                                    ? rgba(theme.border, 0.16)
                                    : isAvoidance && trendScope === 'habit' && pct < 70
                                    ? rgba('#DC2626', 0.78)
                                    : rgba(habitAccent, pct >= 75 ? 0.92 : pct >= 45 ? 0.62 : 0.38),
                                border:
                                  pct === null
                                    ? `1px dashed ${rgba(theme.border, 0.38)}`
                                    : undefined,
                              }}
                            />
                          </div>
                          <span
                            className="text-[10px] font-medium whitespace-nowrap"
                            style={{ color: theme.textSecondary }}
                          >
                            {m.label}
                          </span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key={`yearly_${trendScope}_${current.id}`}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={timings.backdropTransition}
            >
              {activeYearlyTrends.length === 0 ? (
                <p className="py-6 text-center text-xs" style={{ color: theme.textSecondary }}>
                  No yearly history recorded yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {activeYearlyTrends.map((y) => {
                    const pct = y.pct;
                    return (
                      <div
                        key={y.year}
                        className="rounded-2xl p-3.5 glass-subtle space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span style={{ color: theme.textPrimary }}>
                            {y.label}
                            {y.isPartialCurrentYear ? ' (YTD)' : ''}
                          </span>
                          <span className="tabular-nums" style={{ color: habitAccentSafe }}>
                            {pct === null ? 'Paused' : `${pct}%`}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                          <motion.div
                            initial={prefersReduced ? false : { scaleX: 0 }}
                            animate={{ scaleX: Math.max(0, Math.min(1, (pct ?? 0) / 100)) }}
                            transition={timings.progressTransition}
                            className="h-full w-full rounded-full"
                            style={{
                              transformOrigin: 'left center',
                              backgroundColor: habitAccent,
                            }}
                          />
                        </div>
                        <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                          {y.hits}/{y.scheduled} scheduled · {y.activeMonths} active mo
                          {y.pausedDays > 0 ? ` · ${y.pausedDays} paused` : ''}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 3. Habit-Level Improvement & Decline Detection */}
      <div className="rounded-3xl p-5 glass-card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                Habit Momentum & Trajectory
              </h2>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Compares recent 28 days vs prior 28 days (or split halves for habits aged 20–55 days)
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-transparent">
          {report.habitMomentum.map(renderMomentumRow)}
        </div>
      </div>

      {/* 4. Strongest & Weakest Rhythm + Streak & Recovery Patterns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* Weekday & Period Rhythm */}
        <div className="rounded-3xl p-5 glass-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
              <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                Strongest & Weakest Rhythm
              </h2>
            </div>
            <span className="text-[11px]" style={{ color: theme.textSecondary }}>
              All-time eligible days
            </span>
          </div>

          <div className="space-y-2">
            {report.weekdayStats.map((w) => {
              const rate = w.ratePct;
              const isRest = w.eligible === 0;
              return (
                <div key={w.label} className="flex items-center gap-3 text-xs">
                  <span
                    className="w-8 shrink-0 font-semibold"
                    style={{ color: theme.textPrimary }}
                  >
                    {w.label}
                  </span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full glass-subtle">
                    <motion.div
                      key={`${current.id}_${w.label}_${rate ?? 'na'}`}
                      initial={prefersReduced ? false : { scaleX: 0 }}
                      animate={{ scaleX: Math.max(0, Math.min(1, (rate ?? 0) / 100)) }}
                      transition={timings.progressTransition}
                      className="h-full w-full rounded-full"
                      style={{
                        transformOrigin: 'left center',
                        backgroundColor:
                          rate === null
                            ? 'transparent'
                            : !w.sufficient
                            ? rgba(habitAccent, 0.4)
                            : rate >= 75
                            ? habitAccent
                            : rate >= 45
                            ? rgba(habitAccent, 0.65)
                            : isAvoidance
                            ? errorSafe
                            : warnSafe,
                      }}
                    />
                  </div>
                  <span
                    className="w-24 shrink-0 text-right font-semibold tabular-nums"
                    style={{ color: isRest ? theme.textSecondary : theme.textPrimary }}
                  >
                    {isRest ? 'Rest / N/A' : `${rate}% (${w.hits}/${w.eligible})`}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
            {report.weekdayStatus === 'insufficient_data' ? (
              <div className="sm:col-span-2 rounded-2xl p-3 text-xs glass-subtle" style={{ color: theme.textSecondary }}>
                Need at least 3 eligible occurrences on two or more weekdays before ranking strongest vs weakest day.
              </div>
            ) : report.weekdayStatus === 'even_rhythm' && report.strongestWeekday ? (
              <div className="sm:col-span-2 rounded-2xl p-3 text-xs glass-subtle" style={{ color: theme.textPrimary }}>
                Balanced weekly rhythm: all scheduled weekdays sit within 5 percentage points of each other (lead: {report.strongestWeekday.label} at {report.strongestWeekday.ratePct}%).
              </div>
            ) : (
              <>
                {report.strongestWeekday && (
                  <div className="rounded-2xl p-3 glass-subtle">
                    <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                      {isAvoidance ? 'Steadiest weekday' : 'Strongest weekday'}
                    </p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: successSafe }}>
                      {report.strongestWeekday.label} · {report.strongestWeekday.ratePct}%
                    </p>
                    <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                      {report.strongestWeekday.hits}/{report.strongestWeekday.eligible} scheduled
                    </p>
                  </div>
                )}
                {report.weakestWeekday && (
                  <div className="rounded-2xl p-3 glass-subtle">
                    <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                      {isAvoidance ? 'Highest-risk weekday' : 'Weakest weekday'}
                    </p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: errorSafe }}>
                      {report.weakestWeekday.label} · {report.weakestWeekday.ratePct}%
                    </p>
                    <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                      {report.weakestWeekday.hits}/{report.weakestWeekday.eligible} scheduled
                    </p>
                  </div>
                )}
              </>
            )}

            {report.strongestPeriod && (
              <div className="rounded-2xl p-3 glass-subtle">
                <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                  Best month (7+ scheduled)
                </p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                  {report.strongestPeriod.label} · {report.strongestPeriod.pct}%
                </p>
                <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                  {report.strongestPeriod.hits}/{report.strongestPeriod.scheduled} scheduled
                </p>
              </div>
            )}
            {report.weakestPeriod && (
              <div className="rounded-2xl p-3 glass-subtle">
                <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                  Hardest month (7+ scheduled)
                </p>
                <p className="mt-0.5 text-sm font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                  {report.weakestPeriod.label} · {report.weakestPeriod.pct}%
                </p>
                <p className="text-[11px] tabular-nums" style={{ color: theme.textSecondary }}>
                  {report.weakestPeriod.hits}/{report.weakestPeriod.scheduled} scheduled
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Streak, Relapse & Recovery Patterns */}
        <div className="rounded-3xl p-5 glass-card space-y-4">
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
            <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
              {isAvoidance ? 'Avoidance, Relapse & Recovery Patterns' : 'Streak, Recovery & Completion Patterns'}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="rounded-2xl p-3 glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Typical streak run
              </p>
              <p className="mt-1 text-lg font-bold" style={{ color: theme.textPrimary }}>
                {report.patterns.streakRunsCount > 0
                  ? `${report.patterns.averageStreakLength}${streakUnit}`
                  : '—'}
              </p>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Across {report.patterns.streakRunsCount} run
                {report.patterns.streakRunsCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-2xl p-3 glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Best streak span
              </p>
              <p className="mt-1 text-lg font-bold" style={{ color: habitAccentSafe }}>
                {report.patterns.longestStreak}
                {streakUnit}
              </p>
              <p className="truncate text-[11px]" style={{ color: theme.textSecondary }}>
                {report.patterns.longestStreakRange
                  ? `${report.patterns.longestStreakRange.start} → ${report.patterns.longestStreakRange.end}`
                  : 'No completed run yet'}
              </p>
            </div>

            <div className="rounded-2xl p-3 glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Next-day recovery
              </p>
              <p className="mt-1 text-lg font-bold" style={{ color: theme.textPrimary }}>
                {report.patterns.immediateBounceBackPct !== null
                  ? `${report.patterns.immediateBounceBackPct}%`
                  : '—'}
              </p>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                {report.patterns.recoveredEpisodes >= 2
                  ? `${report.patterns.recoveredEpisodes} recovered setbacks`
                  : 'Needs 2+ resolved setbacks'}
              </p>
            </div>

            <div className="rounded-2xl p-3 glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                {isAvoidance ? 'Avg relapse cluster' : 'Avg miss cluster'}
              </p>
              <p className="mt-1 text-lg font-bold" style={{ color: theme.textPrimary }}>
                {report.patterns.avgSetbackLength !== null
                  ? `${report.patterns.avgSetbackLength}d`
                  : '—'}
              </p>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                {report.patterns.avgCleanRunBetweenRelapses !== null
                  ? `Avg clean gap: ${report.patterns.avgCleanRunBetweenRelapses}d`
                  : `${report.patterns.missOrRelapseEpisodes} total episode${report.patterns.missOrRelapseEpisodes === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          {/* Weekend vs Weekday + Multi-count + Mood rows */}
          <div className="space-y-2 text-xs">
            {report.patterns.weekdayRatePct !== null && report.patterns.weekendRatePct !== null && (
              <div className="flex items-center justify-between rounded-2xl px-3.5 py-2.5 glass-subtle">
                <span style={{ color: theme.textSecondary }}>Weekdays vs Weekends</span>
                <span className="font-semibold tabular-nums" style={{ color: theme.textPrimary }}>
                  {report.patterns.weekdayRatePct}% Mon–Fri · {report.patterns.weekendRatePct}% Sat–Sun
                </span>
              </div>
            )}

            {report.patterns.multiCountStats && (
              <div className="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 glass-subtle">
                <span style={{ color: theme.textSecondary }}>
                  Target depth ({report.patterns.multiCountStats.targetCount}×)
                </span>
                <span className="font-semibold tabular-nums text-right" style={{ color: theme.textPrimary }}>
                  {report.patterns.multiCountStats.fullOrOverPct}% full target · avg{' '}
                  {report.patterns.multiCountStats.avgCountWhenLogged}×
                </span>
              </div>
            )}

            {report.patterns.moodAssociation && (
              <div className="rounded-2xl px-3.5 py-2.5 glass-subtle" style={{ color: theme.textPrimary }}>
                {report.patterns.moodAssociation.summary}
              </div>
            )}

            {report.notablePeakDay && report.notablePeakDay.count > 1 && (
              <div className="flex items-center justify-between rounded-2xl px-3.5 py-2.5 glass-subtle">
                <span style={{ color: theme.textSecondary }}>{report.notablePeakDay.label}</span>
                <span className="font-semibold tabular-nums" style={{ color: theme.textPrimary }}>
                  {report.notablePeakDay.dateString}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Cross-Habit Correlations (Non-Causal) */}
      <div className="rounded-3xl p-5 glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                Cross-Habit Associations
              </h2>
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Co-occurrence across overlapping non-paused scheduled days · Correlation is not causation
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: theme.textSecondary }}>
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            14+ shared days required
          </span>
        </div>

        {report.correlations.length === 0 ? (
          <div className="flex items-start gap-2.5 rounded-2xl p-3.5 glass-subtle">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: theme.textSecondary }}
              aria-hidden="true"
            />
            <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
              {report.correlationEmptyReason ??
                'Not enough overlapping data across habits yet to detect a reliable association.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {report.correlations.map((c) => (
              <div key={c.partnerId} className="rounded-2xl p-3.5 glass-subtle space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true">{c.partnerIcon}</span>
                    <span className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                      {c.partnerTitle}
                    </span>
                    {c.partnerArchived && (
                      <span className="text-[11px]" style={{ color: theme.textSecondary }}>
                        · Archived
                      </span>
                    )}
                    <span className="text-[11px]" style={{ color: theme.textSecondary }}>
                      · {c.strength} {c.direction === 'positive' ? 'positive' : 'inverse'} link
                    </span>
                  </div>
                  <span
                    className="text-xs font-bold tabular-nums"
                    style={{ color: c.deltaPct >= 0 ? successSafe : errorSafe }}
                  >
                    {c.deltaPct > 0 ? '+' : ''}
                    {c.deltaPct} pts · {c.sharedDays}d
                  </span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: theme.textPrimary }}>
                  {c.explanation}
                </p>
                <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                  {c.disclaimer}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 6. Grounded Actionable Suggestions */}
      <div className="rounded-3xl p-5 glass-card space-y-3">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4" style={{ color: habitAccentSafe }} aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
              Actionable Next Steps
            </h2>
            <p className="text-[11px]" style={{ color: theme.textSecondary }}>
              Recommendations derived directly from your recorded schedule and completion history
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {report.suggestions.map((s) => (
            <div key={s.id} className="rounded-2xl p-3.5 glass-subtle space-y-1.5">
              <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                {s.title}
              </p>
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                {s.detail}
              </p>
              <p className="text-[11px] font-medium tabular-nums" style={{ color: habitAccentSafe }}>
                Basis: {s.basis}
              </p>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
};
