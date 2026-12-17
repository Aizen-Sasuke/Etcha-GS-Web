import { HabitEntry, PreferencesMap, Tracker } from '../types/etcha';
import {
  buildEntryAggregates,
  buildFrozenEpochSet,
  buildPauseChecker,
  buildScheduleChecker,
  computeConsistencyWithContext,
  computeTrackerMetrics,
  ConsistencyContext,
  dateKeyToEpochDay,
  DEMO_TRACKER_ID,
  EntryAggregates,
  epochDayToDateKey,
  getEffectiveStartEpoch,
  getEffectiveTodayDate,
  getMoodLabel,
  getVacationEpochBounds,
  getWeekStartEpochDay,
  getWeekdayFromEpochDay,
  isValidDateKey,
  normalizeFrequencyType,
  pad2,
  parseMoodFromNotes,
  TrackerMetrics,
} from './habits';

export type MomentumStatus = 'improving' | 'declining' | 'steady' | 'insufficient_data';

export interface MonthlyTrendPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "Jan '26"
  year: number;
  month: number; // 1..12
  hits: number;
  scheduled: number;
  eligibleDays: number;
  pausedDays: number;
  relapses: number;
  totalCount: number;
  pct: number | null; // null when scheduled === 0 (e.g. fully paused month)
  isPartialCurrentMonth: boolean;
  habitCount?: number;
}

export interface YearlyTrendPoint {
  year: number;
  label: string;
  hits: number;
  scheduled: number;
  eligibleDays: number;
  pausedDays: number;
  relapses: number;
  totalCount: number;
  activeMonths: number;
  pct: number | null;
  isPartialCurrentYear: boolean;
  habitCount?: number;
}

export interface PeriodComparison {
  status: 'ready' | 'early_period' | 'insufficient_data';
  currentLabel: string;
  previousLabel: string;
  currentPct: number | null;
  previousPct: number | null;
  deltaPct: number | null;
  currentScheduled: number;
  previousScheduled: number;
  summary: string;
}

export interface WeekdayStat {
  dowMonIndex: number; // 0=Mon..6=Sun
  jsDow: number; // 0=Sun..6=Sat
  label: string; // Mon..Sun
  eligible: number;
  hits: number;
  missesOrRelapses: number;
  ratePct: number | null;
  sufficient: boolean;
}

export interface PeriodHighlight {
  monthKey: string;
  label: string;
  pct: number;
  hits: number;
  scheduled: number;
}

export interface NotableDayHighlight {
  dateString: string;
  count: number;
  label: string;
}

export interface HabitMomentumItem {
  trackerId: string;
  title: string;
  icon: string;
  type: Tracker['type'];
  isArchived: boolean;
  status: MomentumStatus;
  recentPct: number | null;
  priorPct: number | null;
  deltaPct: number | null;
  recentScheduled: number;
  priorScheduled: number;
  windowLabel: string;
  summary: string;
}

export interface PatternSummary {
  streakRunsCount: number;
  averageStreakLength: number;
  longestStreak: number;
  longestStreakRange: { start: string; end: string } | null;
  missOrRelapseEpisodes: number;
  recoveredEpisodes: number;
  immediateBounceBackPct: number | null;
  avgSetbackLength: number | null; // avg consecutive missed/relapse days per episode
  avgCleanRunBetweenRelapses: number | null;
  weekendRatePct: number | null;
  weekdayRatePct: number | null;
  weekendEligible: number;
  weekdayEligible: number;
  multiCountStats: {
    targetCount: number;
    loggedDays: number;
    fullOrOverPct: number;
    partialOnlyPct: number;
    exceededPct: number;
    avgCountWhenLogged: number;
  } | null;
  moodAssociation: {
    mood: string;
    label: string;
    totalTagged: number;
    summary: string;
  } | null;
}

export interface CrossHabitCorrelation {
  partnerId: string;
  partnerTitle: string;
  partnerIcon: string;
  partnerType: Tracker['type'];
  partnerArchived: boolean;
  direction: 'positive' | 'inverse';
  strength: 'Strong' | 'Moderate' | 'Notable';
  phi: number;
  sharedDays: number;
  rateWhenPartnerSuccess: number;
  rateWhenPartnerOther: number;
  deltaPct: number;
  explanation: string;
  disclaimer: string;
}

export interface ActionableSuggestion {
  id: string;
  category: 'rhythm' | 'recovery' | 'momentum' | 'pairing' | 'calibration' | 'data';
  title: string;
  detail: string;
  basis: string;
}

export interface Phase6InsightsReport {
  today: string;
  isViewingDemo: boolean;
  demoExcludedCount: number;
  scopeTrackersCount: number;
  activePortfolioCount: number;
  selectedTracker: Tracker | null;
  selectedMetrics: TrackerMetrics | null;
  selectedStartDate: string | null;
  totalSpanDays: number;
  totalEligibleDays: number;
  totalScheduledDays: number;
  totalPausedDays: number;
  confidenceLevel: 'none' | 'early' | 'moderate' | 'high';
  confidenceNote: string;
  monthlyTrends: MonthlyTrendPoint[];
  yearlyTrends: YearlyTrendPoint[];
  momComparison: PeriodComparison;
  yoyComparison: PeriodComparison;
  portfolioMonthlyTrends: MonthlyTrendPoint[];
  portfolioYearlyTrends: YearlyTrendPoint[];
  portfolioMomComparison: PeriodComparison;
  portfolioYoyComparison: PeriodComparison;
  weekdayStats: WeekdayStat[];
  weekdayStatus: 'ready' | 'even_rhythm' | 'insufficient_data';
  strongestWeekday: WeekdayStat | null;
  weakestWeekday: WeekdayStat | null;
  strongestPeriod: PeriodHighlight | null;
  weakestPeriod: PeriodHighlight | null;
  notablePeakDay: NotableDayHighlight | null;
  habitMomentum: HabitMomentumItem[];
  selectedMomentum: HabitMomentumItem | null;
  patterns: PatternSummary;
  correlations: CrossHabitCorrelation[];
  correlationEmptyReason: string | null;
  suggestions: ActionableSuggestion[];
}

const WEEKDAY_LABELS_MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MIN_WEEKDAY_ELIGIBLE = 3;
const MIN_PERIOD_SCHEDULED = 7;
const MIN_YOY_SCHEDULED = 14;
const MIN_MOMENTUM_WINDOW_SCHEDULED = 10;
const MIN_CORRELATION_SHARED_DAYS = 14;

function epochDayToYearMonth(epochDay: number): { year: number; month: number; day: number } {
  const d = new Date(epochDay * 86400000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function formatMonthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

function formatMonthLabel(year: number, month: number): string {
  const shortYear = String(year).slice(-2);
  return `${MONTH_SHORT_NAMES[month - 1]} '${shortYear}`;
}

function monthLastEpochDay(year: number, month: number): number {
  const nextMonthUtc = Date.UTC(year, month, 1); // 1st of next month
  return Math.floor(nextMonthUtc / 86400000) - 1;
}

function nextYearMonth(year: number, month: number): { year: number; month: number } {
  if (month === 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

function jsDowToMonIndex(jsDow: number): number {
  return jsDow === 0 ? 6 : jsDow - 1;
}

interface PreparedTracker {
  tracker: Tracker;
  trackerEntries: HabitEntry[];
  agg: EntryAggregates;
  startEpoch: number;
  startDate: string;
  freq: ReturnType<typeof normalizeFrequencyType>;
  target: number;
  isAvoidance: boolean;
  isPaused: (epochDay: number) => boolean;
  isScheduled: (epochDay: number) => boolean;
  moodByDay: Map<number, string>;
}

function prepareTracker(
  tracker: Tracker,
  trackerEntries: HabitEntry[],
  todayEpoch: number
): PreparedTracker {
  const agg = buildEntryAggregates(tracker.id, trackerEntries, todayEpoch);
  const startEpoch = getEffectiveStartEpoch(tracker, agg, todayEpoch);
  const moodByDay = new Map<number, string>();
  for (const e of trackerEntries) {
    if (!isValidDateKey(e.dateString)) continue;
    const d = dateKeyToEpochDay(e.dateString);
    if (d > todayEpoch) continue;
    const { mood } = parseMoodFromNotes(e.notes);
    if (mood) {
      moodByDay.set(d, mood);
    }
  }

  return {
    tracker,
    trackerEntries,
    agg,
    startEpoch,
    startDate: epochDayToDateKey(startEpoch),
    freq: normalizeFrequencyType(tracker.frequencyType),
    target: Math.max(1, tracker.targetCount || 1),
    isAvoidance: tracker.type === 'bad',
    isPaused: buildPauseChecker(tracker),
    isScheduled: buildScheduleChecker(tracker),
    moodByDay,
  };
}

interface TrackerAnalysisBundle {
  monthlyTrends: MonthlyTrendPoint[];
  yearlyTrends: YearlyTrendPoint[];
  totalEligibleDays: number;
  totalScheduledDays: number;
  totalPausedDays: number;
  weekdayStats: WeekdayStat[];
  patterns: PatternSummary;
  notablePeakDay: NotableDayHighlight | null;
}

function analyzeSingleTracker(
  prep: PreparedTracker,
  _prefs: PreferencesMap,
  _today: string,
  todayEpoch: number,
  frozenSet: Set<number>,
  isVacation: (epochDay: number) => boolean
): TrackerAnalysisBundle {
  const { tracker, agg, startEpoch, freq, target, isAvoidance, isPaused, isScheduled } =
    prep;
  const ctx: ConsistencyContext = {
    todayEpoch,
    startEpoch,
    agg,
    isPaused,
    isScheduled,
    frozenSet,
    isVacation,
  };

  const currentYm = epochDayToYearMonth(todayEpoch);
  const currentMonthKey = formatMonthKey(currentYm.year, currentYm.month);
  const startYm = epochDayToYearMonth(Math.min(startEpoch, todayEpoch));

  // Weekday accumulators (0=Mon..6=Sun)
  const dowEligible = new Array(7).fill(0);
  const dowHits = new Array(7).fill(0);
  const dowMisses = new Array(7).fill(0);

  // Weekend vs Weekday accumulators
  let weekdayEligible = 0;
  let weekdayHits = 0;
  let weekendEligible = 0;
  let weekendHits = 0;

  // Multi-count accumulators (non-bad habits with target > 1)
  let multiLoggedDays = 0;
  let multiFullOrOver = 0;
  let multiPartialOnly = 0;
  let multiExceeded = 0;
  let multiCountSum = 0;

  // Peak single day
  let peakDayEpoch: number | null = null;
  let peakDayCount = 0;

  // Mood accumulators on eligible days
  const moodStats = new Map<string, { eligible: number; hits: number; relapses: number }>();

  // Streak run & setback recovery tracking
  let totalEligibleDays = 0;
  let totalPausedDays = 0;

  const monthlySlices: Array<{
    bucket: MonthlyTrendPoint;
    sliceStart: number;
    sliceEnd: number;
  }> = [];
  let ymCursor = { year: startYm.year, month: startYm.month };
  while (
    ymCursor.year < currentYm.year ||
    (ymCursor.year === currentYm.year && ymCursor.month <= currentYm.month)
  ) {
    const key = formatMonthKey(ymCursor.year, ymCursor.month);
    const monthFirstEpoch = Math.floor(
      Date.UTC(ymCursor.year, ymCursor.month - 1, 1) / 86400000
    );
    const monthLastEpoch = monthLastEpochDay(ymCursor.year, ymCursor.month);
    monthlySlices.push({
      bucket: {
        monthKey: key,
        label: formatMonthLabel(ymCursor.year, ymCursor.month),
        year: ymCursor.year,
        month: ymCursor.month,
        hits: 0,
        scheduled: 0,
        eligibleDays: 0,
        pausedDays: 0,
        relapses: 0,
        totalCount: 0,
        pct: null,
        isPartialCurrentMonth: key === currentMonthKey,
      },
      sliceStart: Math.max(startEpoch, monthFirstEpoch),
      sliceEnd: Math.min(todayEpoch, monthLastEpoch),
    });
    ymCursor = nextYearMonth(ymCursor.year, ymCursor.month);
  }

  // Day-level scan over [startEpoch .. todayEpoch] stepped by month slice
  let streakRunLen = 0;
  let streakRunStartEpoch: number | null = null;
  const completedRuns: Array<{ length: number; startEpoch: number; endEpoch: number }> = [];

  // Setback tracking: miss episodes (for good/misc) or relapse episodes (for bad)
  let inSetback = false;
  let currentSetbackLen = 0;
  let setbackEpisodes = 0;
  let recoveredEpisodes = 0;
  let immediateBounceBacks = 0;
  let totalResolvedSetbackDays = 0;
  const cleanRunsBetweenRelapses: number[] = [];
  let runningCleanDays = 0;

  for (const { bucket: mBucket, sliceStart, sliceEnd } of monthlySlices) {
    for (let d = sliceStart; d <= sliceEnd; d++) {
      const count = agg.countByDay.get(d) ?? 0;

      if (count > 0 && count > peakDayCount) {
        peakDayCount = count;
        peakDayEpoch = d;
      }

      if (isPaused(d)) {
        totalPausedDays++;
        mBucket.pausedDays++;
        continue;
      }

    const scheduled = freq === 'weekly_quota' ? true : isScheduled(d);
    const hit = isAvoidance ? count === 0 : count >= target;
    const isProtected = (isVacation(d) || frozenSet.has(d)) && !hit;

    if (freq !== 'weekly_quota') {
      if (!scheduled || isProtected) {
        continue;
      }

      totalEligibleDays++;
      if (mBucket) {
        mBucket.eligibleDays++;
        mBucket.scheduled++;
        if (hit) mBucket.hits++;
        if (isAvoidance && count > 0) mBucket.relapses += count;
        mBucket.totalCount += count;
      }

      // Weekday stats (do not penalize unlogged today as a miss before day ends)
      const isUnloggedTodayGood = !isAvoidance && d === todayEpoch && !hit;
      const jsDow = getWeekdayFromEpochDay(d);
      const monIdx = jsDowToMonIndex(jsDow);

      if (!isUnloggedTodayGood) {
        dowEligible[monIdx]++;
        if (hit) dowHits[monIdx]++;
        else dowMisses[monIdx]++;

        if (jsDow === 0 || jsDow === 6) {
          weekendEligible++;
          if (hit) weekendHits++;
        } else {
          weekdayEligible++;
          if (hit) weekdayHits++;
        }
      }

      if (!isAvoidance && target > 1 && count > 0) {
        multiLoggedDays++;
        multiCountSum += count;
        if (count >= target) multiFullOrOver++;
        else multiPartialOnly++;
        if (count > target) multiExceeded++;
      }

      const mood = prep.moodByDay.get(d);
      if (mood && !isUnloggedTodayGood) {
        const cur = moodStats.get(mood) ?? { eligible: 0, hits: 0, relapses: 0 };
        cur.eligible++;
        if (hit) cur.hits++;
        if (isAvoidance && count > 0) cur.relapses++;
        moodStats.set(mood, cur);
      }

      // Streak run & recovery tracking (for non-weekly habits)
      if (hit) {
        if (streakRunLen === 0) streakRunStartEpoch = d;
        streakRunLen++;
        if (isAvoidance) runningCleanDays++;

        if (inSetback) {
          recoveredEpisodes++;
          totalResolvedSetbackDays += currentSetbackLen;
          if (currentSetbackLen === 1) immediateBounceBacks++;
          inSetback = false;
          currentSetbackLen = 0;
        }
      } else if (!isUnloggedTodayGood) {
        if (streakRunLen > 0 && streakRunStartEpoch !== null) {
          completedRuns.push({
            length: streakRunLen,
            startEpoch: streakRunStartEpoch,
            endEpoch: d - 1,
          });
          streakRunLen = 0;
          streakRunStartEpoch = null;
        }
        if (isAvoidance && runningCleanDays > 0) {
          cleanRunsBetweenRelapses.push(runningCleanDays);
          runningCleanDays = 0;
        }
        if (!inSetback) {
          inSetback = true;
          currentSetbackLen = 1;
          setbackEpisodes++;
        } else {
          currentSetbackLen++;
        }
      }
    } else {
      // Weekly quota: evaluate actual daily engagement for weekday/mood/multi-count patterns
      if (isProtected) continue;
      totalEligibleDays++;

      const isUnloggedTodayGood = !isAvoidance && d === todayEpoch && !hit;
      const jsDow = getWeekdayFromEpochDay(d);
      const monIdx = jsDowToMonIndex(jsDow);

      if (!isUnloggedTodayGood) {
        dowEligible[monIdx]++;
        if (hit) dowHits[monIdx]++;
        else dowMisses[monIdx]++;

        if (jsDow === 0 || jsDow === 6) {
          weekendEligible++;
          if (hit) weekendHits++;
        } else {
          weekdayEligible++;
          if (hit) weekdayHits++;
        }
      }

      if (!isAvoidance && target > 1 && count > 0) {
        multiLoggedDays++;
        multiCountSum += count;
        if (count >= target) multiFullOrOver++;
        else multiPartialOnly++;
        if (count > target) multiExceeded++;
      }

      const mood = prep.moodByDay.get(d);
      if (mood && !isUnloggedTodayGood) {
        const cur = moodStats.get(mood) ?? { eligible: 0, hits: 0, relapses: 0 };
        cur.eligible++;
        if (hit) cur.hits++;
        if (isAvoidance && count > 0) cur.relapses++;
        moodStats.set(mood, cur);
      }

      if (isAvoidance && count > 0) mBucket.relapses += count;
      mBucket.totalCount += count;
    }
    }
  }

  if (freq !== 'weekly_quota' && streakRunLen > 0 && streakRunStartEpoch !== null) {
    completedRuns.push({
      length: streakRunLen,
      startEpoch: streakRunStartEpoch,
      endEpoch: todayEpoch,
    });
  }
  if (isAvoidance && runningCleanDays > 0 && cleanRunsBetweenRelapses.length > 0) {
    cleanRunsBetweenRelapses.push(runningCleanDays);
  }

  // Finalize weekly_quota monthly metrics using exact computeConsistencyWithContext (matching Phase 2 prorating)
  if (freq === 'weekly_quota') {
    for (const { bucket: m, sliceStart, sliceEnd } of monthlySlices) {
      const cons = computeConsistencyWithContext(tracker, ctx, sliceStart, sliceEnd);
      m.hits = cons.hits;
      m.scheduled = cons.scheduled;
      m.eligibleDays = cons.eligibleDays;
      m.pausedDays = cons.pausedDays;
      m.pct = cons.scheduled > 0 ? cons.pct : null;
    }

    // Weekly streak runs for weekly_quota
    const startWeek = getWeekStartEpochDay(startEpoch);
    const currentWeekStart = getWeekStartEpochDay(todayEpoch);
    const wTarget = Math.max(1, tracker.weeklyTarget || 3);
    let wRunLen = 0;
    let wRunStart: number | null = null;

    for (let wStart = startWeek; wStart <= currentWeekStart; wStart += 7) {
      const wEnd = wStart + 6;
      const effStart = Math.max(wStart, startEpoch);
      const effEnd = Math.min(wEnd, todayEpoch);
      let activeDays = 0;
      let hitsInWeek = 0;
      for (let d = effStart; d <= effEnd; d++) {
        if (isPaused(d)) continue;
        const c = agg.countByDay.get(d) ?? 0;
        const hit = isAvoidance ? c === 0 : c >= target;
        if ((isVacation(d) || frozenSet.has(d)) && !hit) continue;
        activeDays++;
        if (hit) hitsInWeek++;
      }
      if (activeDays === 0) continue;

      if (wStart === currentWeekStart) {
        let remainingActive = 0;
        for (let d = todayEpoch + 1; d <= wEnd; d++) {
          if (isPaused(d) || isVacation(d) || frozenSet.has(d)) continue;
          remainingActive++;
        }
        const totalCap = activeDays + remainingActive;
        const goal =
          totalCap === 7
            ? wTarget
            : Math.max(1, Math.min(totalCap, Math.round((wTarget * totalCap) / 7)));
        if (hitsInWeek >= goal) {
          if (wRunLen === 0) wRunStart = wStart;
          wRunLen++;
          if (inSetback) {
            recoveredEpisodes++;
            totalResolvedSetbackDays += currentSetbackLen;
            if (currentSetbackLen === 1) immediateBounceBacks++;
            inSetback = false;
            currentSetbackLen = 0;
          }
        } else if (hitsInWeek + remainingActive + 1 < goal) {
          if (wRunLen > 0 && wRunStart !== null) {
            completedRuns.push({ length: wRunLen, startEpoch: wRunStart, endEpoch: wStart - 1 });
            wRunLen = 0;
            wRunStart = null;
          }
          if (!inSetback) {
            inSetback = true;
            currentSetbackLen = 1;
            setbackEpisodes++;
          } else {
            currentSetbackLen++;
          }
        }
      } else {
        const goal =
          activeDays === 7
            ? wTarget
            : Math.max(1, Math.min(activeDays, Math.round((wTarget * activeDays) / 7)));
        if (hitsInWeek >= goal) {
          if (wRunLen === 0) wRunStart = wStart;
          wRunLen++;
          if (inSetback) {
            recoveredEpisodes++;
            totalResolvedSetbackDays += currentSetbackLen;
            if (currentSetbackLen === 1) immediateBounceBacks++;
            inSetback = false;
            currentSetbackLen = 0;
          }
        } else {
          if (wRunLen > 0 && wRunStart !== null) {
            completedRuns.push({ length: wRunLen, startEpoch: wRunStart, endEpoch: wEnd });
            wRunLen = 0;
            wRunStart = null;
          }
          if (!inSetback) {
            inSetback = true;
            currentSetbackLen = 1;
            setbackEpisodes++;
          } else {
            currentSetbackLen++;
          }
        }
      }
    }
    if (wRunLen > 0 && wRunStart !== null) {
      completedRuns.push({ length: wRunLen, startEpoch: wRunStart, endEpoch: todayEpoch });
    }
  } else {
    for (const { bucket: m } of monthlySlices) {
      m.pct = m.scheduled > 0 ? Math.round((m.hits / m.scheduled) * 100) : null;
    }
  }

  const monthlyTrends = monthlySlices.map((s) => s.bucket);

  // Yearly Trends
  const yearlyMap = new Map<number, YearlyTrendPoint>();
  for (const m of monthlyTrends) {
    let yBucket = yearlyMap.get(m.year);
    if (!yBucket) {
      yBucket = {
        year: m.year,
        label: String(m.year),
        hits: 0,
        scheduled: 0,
        eligibleDays: 0,
        pausedDays: 0,
        relapses: 0,
        totalCount: 0,
        activeMonths: 0,
        pct: null,
        isPartialCurrentYear: m.year === currentYm.year,
      };
      yearlyMap.set(m.year, yBucket);
    }
    if (m.scheduled > 0 || m.eligibleDays > 0) {
      yBucket.activeMonths++;
    }
    yBucket.hits += m.hits;
    yBucket.scheduled += m.scheduled;
    yBucket.eligibleDays += m.eligibleDays;
    yBucket.pausedDays += m.pausedDays;
    yBucket.relapses += m.relapses;
    yBucket.totalCount += m.totalCount;
  }

  if (freq === 'weekly_quota') {
    for (const y of yearlyMap.values()) {
      const yStartEpoch = Math.floor(Date.UTC(y.year, 0, 1) / 86400000);
      const yEndEpoch =
        y.year === currentYm.year
          ? todayEpoch
          : Math.floor(Date.UTC(y.year, 11, 31) / 86400000);
      const cons = computeConsistencyWithContext(tracker, ctx, yStartEpoch, yEndEpoch);
      y.hits = cons.hits;
      y.scheduled = cons.scheduled;
      y.eligibleDays = cons.eligibleDays;
      y.pausedDays = cons.pausedDays;
      y.pct = cons.scheduled > 0 ? cons.pct : null;
    }
  } else {
    for (const y of yearlyMap.values()) {
      y.pct = y.scheduled > 0 ? Math.round((y.hits / y.scheduled) * 100) : null;
    }
  }

  const yearlyTrends = Array.from(yearlyMap.values()).sort((a, b) => a.year - b.year);

  const totalScheduledDays = yearlyTrends.reduce((sum, y) => sum + y.scheduled, 0);

  // Weekday stats Mon..Sun
  const weekdayStats: WeekdayStat[] = WEEKDAY_LABELS_MON_FIRST.map((label, idx) => {
    const jsDow = idx === 6 ? 0 : idx + 1;
    const eligible = dowEligible[idx];
    const hits = dowHits[idx];
    const missesOrRelapses = dowMisses[idx];
    return {
      dowMonIndex: idx,
      jsDow,
      label,
      eligible,
      hits,
      missesOrRelapses,
      ratePct: eligible > 0 ? Math.round((hits / eligible) * 100) : null,
      sufficient: eligible >= MIN_WEEKDAY_ELIGIBLE,
    };
  });

  // Streak run summary
  let longestRun = completedRuns[0] ?? null;
  let totalRunLen = 0;
  for (const r of completedRuns) {
    totalRunLen += r.length;
    if (!longestRun || r.length > longestRun.length) {
      longestRun = r;
    }
  }

  const avgCleanRunBetweenRelapses =
    isAvoidance && cleanRunsBetweenRelapses.length > 0
      ? Math.round(
          (cleanRunsBetweenRelapses.reduce((a, b) => a + b, 0) /
            cleanRunsBetweenRelapses.length) *
            10
        ) / 10
      : null;

  // Mood summary (requires >= 4 tagged eligible days)
  let moodAssociation: PatternSummary['moodAssociation'] = null;
  let totalTaggedMoodDays = 0;
  for (const v of moodStats.values()) totalTaggedMoodDays += v.eligible;

  if (totalTaggedMoodDays >= 4) {
    const sorted = Array.from(moodStats.entries()).sort((a, b) =>
      isAvoidance ? b[1].relapses - a[1].relapses || b[1].eligible - a[1].eligible : b[1].hits - a[1].hits || b[1].eligible - a[1].eligible
    );
    const [topMood, stat] = sorted[0];
    const mLabel = getMoodLabel(topMood);
    const labelStr = mLabel ? `${topMood} ${mLabel}` : topMood;
    if (isAvoidance && stat.relapses > 0) {
      moodAssociation = {
        mood: topMood,
        label: mLabel,
        totalTagged: totalTaggedMoodDays,
        summary: `${labelStr} appeared on ${stat.relapses} of your relapse-tagged days (${totalTaggedMoodDays} mood-tagged days total).`,
      };
    } else if (!isAvoidance && stat.hits > 0) {
      const rate = Math.round((stat.hits / stat.eligible) * 100);
      moodAssociation = {
        mood: topMood,
        label: mLabel,
        totalTagged: totalTaggedMoodDays,
        summary: `Most frequent check-in mood: ${labelStr} (${stat.hits} completions, ${rate}% on tagged days).`,
      };
    }
  }

  const patterns: PatternSummary = {
    streakRunsCount: completedRuns.length,
    averageStreakLength:
      completedRuns.length > 0
        ? Math.round((totalRunLen / completedRuns.length) * 10) / 10
        : 0,
    longestStreak: longestRun ? longestRun.length : 0,
    longestStreakRange: longestRun
      ? {
          start: epochDayToDateKey(longestRun.startEpoch),
          end: epochDayToDateKey(longestRun.endEpoch),
        }
      : null,
    missOrRelapseEpisodes: setbackEpisodes,
    recoveredEpisodes,
    immediateBounceBackPct:
      recoveredEpisodes >= 2
        ? Math.round((immediateBounceBacks / recoveredEpisodes) * 100)
        : null,
    avgSetbackLength:
      recoveredEpisodes >= 2
        ? Math.round((totalResolvedSetbackDays / recoveredEpisodes) * 10) / 10
        : null,
    avgCleanRunBetweenRelapses,
    weekendRatePct:
      weekendEligible >= 4 ? Math.round((weekendHits / weekendEligible) * 100) : null,
    weekdayRatePct:
      weekdayEligible >= 4 ? Math.round((weekdayHits / weekdayEligible) * 100) : null,
    weekendEligible,
    weekdayEligible,
    multiCountStats:
      !isAvoidance && target > 1 && multiLoggedDays > 0
        ? {
            targetCount: target,
            loggedDays: multiLoggedDays,
            fullOrOverPct: Math.round((multiFullOrOver / multiLoggedDays) * 100),
            partialOnlyPct: Math.round((multiPartialOnly / multiLoggedDays) * 100),
            exceededPct: Math.round((multiExceeded / multiLoggedDays) * 100),
            avgCountWhenLogged: Math.round((multiCountSum / multiLoggedDays) * 10) / 10,
          }
        : null,
    moodAssociation,
  };

  const notablePeakDay: NotableDayHighlight | null =
    peakDayEpoch !== null && peakDayCount > 0
      ? {
          dateString: epochDayToDateKey(peakDayEpoch),
          count: peakDayCount,
          label: isAvoidance
            ? `Highest relapse count (${peakDayCount}×)`
            : `Highest single-day count (${peakDayCount}×)`,
        }
      : null;

  return {
    monthlyTrends,
    yearlyTrends,
    totalEligibleDays,
    totalScheduledDays,
    totalPausedDays,
    weekdayStats,
    patterns,
    notablePeakDay,
  };
}

function buildMomComparison(
  monthlyTrends: MonthlyTrendPoint[],
  noun: string
): PeriodComparison {
  const validMonths = monthlyTrends.filter((m) => m.pct !== null && m.scheduled > 0);
  if (validMonths.length < 2) {
    return {
      status: 'insufficient_data',
      currentLabel: validMonths[0]?.label ?? '—',
      previousLabel: '—',
      currentPct: validMonths[0]?.pct ?? null,
      previousPct: null,
      deltaPct: null,
      currentScheduled: validMonths[0]?.scheduled ?? 0,
      previousScheduled: 0,
      summary: 'Need at least two active months to compare month-over-month trends.',
    };
  }

  const latest = validMonths[validMonths.length - 1];
  const prev = validMonths[validMonths.length - 2];

  if (latest.isPartialCurrentMonth && latest.scheduled < 5) {
    if (validMonths.length >= 3) {
      const prevFull = validMonths[validMonths.length - 2];
      const priorFull = validMonths[validMonths.length - 3];
      const deltaFull = (prevFull.pct ?? 0) - (priorFull.pct ?? 0);
      return {
        status: 'early_period',
        currentLabel: `${prevFull.label} (last full)`,
        previousLabel: priorFull.label,
        currentPct: prevFull.pct,
        previousPct: priorFull.pct,
        deltaPct: deltaFull,
        currentScheduled: prevFull.scheduled,
        previousScheduled: priorFull.scheduled,
        summary: `${latest.label} has only ${latest.scheduled} scheduled day${latest.scheduled === 1 ? '' : 's'} so far (${latest.pct ?? 0}%). Last completed month (${prevFull.label}) was ${prevFull.pct}% vs ${priorFull.pct}% in ${priorFull.label} (${deltaFull >= 0 ? '+' : ''}${deltaFull} pts).`,
      };
    }
    return {
      status: 'early_period',
      currentLabel: latest.label,
      previousLabel: prev.label,
      currentPct: latest.pct,
      previousPct: prev.pct,
      deltaPct: null,
      currentScheduled: latest.scheduled,
      previousScheduled: prev.scheduled,
      summary: `${latest.label} is just getting started (${latest.scheduled} scheduled day${latest.scheduled === 1 ? '' : 's'} so far); previous month ${prev.label} finished at ${prev.pct}% ${noun}.`,
    };
  }

  const delta = (latest.pct ?? 0) - (prev.pct ?? 0);
  const sign = delta > 0 ? '+' : '';
  return {
    status: 'ready',
    currentLabel: latest.label,
    previousLabel: prev.label,
    currentPct: latest.pct,
    previousPct: prev.pct,
    deltaPct: delta,
    currentScheduled: latest.scheduled,
    previousScheduled: prev.scheduled,
    summary: `${latest.label} (${latest.pct}% over ${latest.scheduled} scheduled) vs ${prev.label} (${prev.pct}% over ${prev.scheduled}): ${sign}${delta} pts.`,
  };
}

function buildYoyComparison(
  yearlyTrends: YearlyTrendPoint[],
  noun: string
): PeriodComparison {
  const qualifying = yearlyTrends.filter(
    (y) => y.pct !== null && y.scheduled >= MIN_YOY_SCHEDULED
  );
  if (qualifying.length < 2) {
    const only = yearlyTrends[yearlyTrends.length - 1];
    return {
      status: 'insufficient_data',
      currentLabel: only?.label ?? '—',
      previousLabel: '—',
      currentPct: only?.pct ?? null,
      previousPct: null,
      deltaPct: null,
      currentScheduled: only?.scheduled ?? 0,
      previousScheduled: 0,
      summary:
        yearlyTrends.length >= 2
          ? `Year-over-year comparison needs at least ${MIN_YOY_SCHEDULED} scheduled days in two separate calendar years.`
          : 'Year-over-year comparison unlocks once records span across two calendar years.',
    };
  }

  const latest = qualifying[qualifying.length - 1];
  const prev = qualifying[qualifying.length - 2];
  const delta = (latest.pct ?? 0) - (prev.pct ?? 0);
  const sign = delta > 0 ? '+' : '';
  const ytdNote = latest.isPartialCurrentYear ? ' (YTD)' : '';
  return {
    status: 'ready',
    currentLabel: `${latest.label}${ytdNote}`,
    previousLabel: prev.label,
    currentPct: latest.pct,
    previousPct: prev.pct,
    deltaPct: delta,
    currentScheduled: latest.scheduled,
    previousScheduled: prev.scheduled,
    summary: `${latest.label}${ytdNote} ${noun} is ${latest.pct}% (${latest.hits}/${latest.scheduled}) vs ${prev.label} at ${prev.pct}% (${prev.hits}/${prev.scheduled}): ${sign}${delta} pts year-over-year.`,
  };
}

function computeHabitMomentumItem(
  prep: PreparedTracker,
  _prefs: PreferencesMap,
  _today: string,
  todayEpoch: number,
  frozenSet: Set<number>,
  isVacation: (d: number) => boolean
): HabitMomentumItem {
  const { tracker, startEpoch, freq, target, isAvoidance, isPaused, isScheduled, agg } =
    prep;
  const ctx: ConsistencyContext = {
    todayEpoch,
    startEpoch,
    agg,
    isPaused,
    isScheduled,
    frozenSet,
    isVacation,
  };

  const base = {
    trackerId: tracker.id,
    title: tracker.title,
    icon: tracker.icon,
    type: tracker.type,
    isArchived: tracker.isArchived,
  };

  // Standard rolling 28-day windows: [today-27..today] vs [today-55..today-28]
  const recent28Start = Math.max(startEpoch, todayEpoch - 27);
  const prior28End = todayEpoch - 28;
  const prior28Start = Math.max(startEpoch, todayEpoch - 55);

  let recentStats = { hits: 0, scheduled: 0, pct: 0 };
  let priorStats = { hits: 0, scheduled: 0, pct: 0 };
  let windowLabel = 'Last 28d vs prior 28d';

  if (prior28End >= startEpoch) {
    recentStats = computeConsistencyWithContext(tracker, ctx, recent28Start, todayEpoch);
    priorStats = computeConsistencyWithContext(tracker, ctx, prior28Start, prior28End);
  }

  // Fallback for newer habits (20..55 days old): split active eligible history into two halves
  if (
    recentStats.scheduled < MIN_MOMENTUM_WINDOW_SCHEDULED ||
    priorStats.scheduled < MIN_MOMENTUM_WINDOW_SCHEDULED
  ) {
    if (freq !== 'weekly_quota') {
      const eligibleOutcomes: Array<{ epoch: number; hit: boolean }> = [];
      for (let d = startEpoch; d <= todayEpoch; d++) {
        if (isPaused(d) || !isScheduled(d)) continue;
        const c = agg.countByDay.get(d) ?? 0;
        const hit = isAvoidance ? c === 0 : c >= target;
        if ((isVacation(d) || frozenSet.has(d)) && !hit) continue;
        if (!isAvoidance && d === todayEpoch && !hit) continue;
        eligibleOutcomes.push({ epoch: d, hit });
      }
      if (eligibleOutcomes.length < MIN_MOMENTUM_WINDOW_SCHEDULED * 2) {
        return {
          ...base,
          status: 'insufficient_data',
          recentPct:
            recentStats.scheduled >= 5 ? recentStats.pct : null,
          priorPct: null,
          deltaPct: null,
          recentScheduled: eligibleOutcomes.length,
          priorScheduled: 0,
          windowLabel: 'Needs 20+ scheduled days',
          summary: `${eligibleOutcomes.length} of 20 minimum scheduled days recorded to separate real trend from early noise.`,
        };
      }
      const mid = Math.floor(eligibleOutcomes.length / 2);
      const firstHalf = eligibleOutcomes.slice(0, mid);
      const secondHalf = eligibleOutcomes.slice(mid);
      const priorHits = firstHalf.filter((x) => x.hit).length;
      const recentHits = secondHalf.filter((x) => x.hit).length;
      priorStats = {
        hits: priorHits,
        scheduled: firstHalf.length,
        pct: Math.round((priorHits / firstHalf.length) * 100),
      };
      recentStats = {
        hits: recentHits,
        scheduled: secondHalf.length,
        pct: Math.round((recentHits / secondHalf.length) * 100),
      };
      windowLabel = `Recent ${secondHalf.length}d vs earlier ${firstHalf.length}d`;
    } else {
      // Weekly quota: compare whole active span halves using computeConsistencyWithContext
      const totalSpan = todayEpoch - startEpoch + 1;
      if (totalSpan < 28) {
        return {
          ...base,
          status: 'insufficient_data',
          recentPct: null,
          priorPct: null,
          deltaPct: null,
          recentScheduled: 0,
          priorScheduled: 0,
          windowLabel: 'Needs 4+ weeks',
          summary: 'Weekly targets need at least 4 active weeks before comparing trajectory.',
        };
      }
      const midEpoch = startEpoch + Math.floor(totalSpan / 2);
      priorStats = computeConsistencyWithContext(tracker, ctx, startEpoch, midEpoch - 1);
      recentStats = computeConsistencyWithContext(tracker, ctx, midEpoch, todayEpoch);
      if (
        priorStats.scheduled < MIN_MOMENTUM_WINDOW_SCHEDULED ||
        recentStats.scheduled < MIN_MOMENTUM_WINDOW_SCHEDULED
      ) {
        return {
          ...base,
          status: 'insufficient_data',
          recentPct: null,
          priorPct: null,
          deltaPct: null,
          recentScheduled: recentStats.scheduled,
          priorScheduled: priorStats.scheduled,
          windowLabel: 'Needs 20+ scheduled slots',
          summary: 'Not enough scheduled active weeks across both halves to detect a trend yet.',
        };
      }
      windowLabel = 'Recent half vs earlier half';
    }
  }

  const deltaPct = recentStats.pct - priorStats.pct;
  let status: MomentumStatus = 'steady';
  if (deltaPct >= 8) status = 'improving';
  else if (deltaPct <= -8) status = 'declining';

  const metricName = isAvoidance ? 'clean rate' : 'consistency';
  const sign = deltaPct > 0 ? '+' : '';
  let summary = `Steady ${metricName} at ${recentStats.pct}% (${priorStats.pct}% previously; ${sign}${deltaPct} pts).`;
  if (status === 'improving') {
    summary = `${isAvoidance ? 'Clean rate rose' : 'Consistency climbed'} from ${priorStats.pct}% to ${recentStats.pct}% (+${deltaPct} pts).`;
  } else if (status === 'declining') {
    summary = `${isAvoidance ? 'Clean rate dipped' : 'Consistency slipped'} from ${priorStats.pct}% to ${recentStats.pct}% (${deltaPct} pts).`;
  }

  return {
    ...base,
    status,
    recentPct: recentStats.pct,
    priorPct: priorStats.pct,
    deltaPct,
    recentScheduled: recentStats.scheduled,
    priorScheduled: priorStats.scheduled,
    windowLabel,
    summary,
  };
}

function computeCrossHabitCorrelations(
  targetPrep: PreparedTracker,
  candidatePreps: PreparedTracker[],
  todayEpoch: number,
  isVacation: (d: number) => boolean
): { correlations: CrossHabitCorrelation[]; emptyReason: string | null } {
  if (targetPrep.tracker.id === DEMO_TRACKER_ID) {
    return {
      correlations: [],
      emptyReason:
        'Sample habit mode isolates demo data from real habits. Create at least two habits of your own to discover cross-habit correlations.',
    };
  }

  if (candidatePreps.length === 0) {
    return {
      correlations: [],
      emptyReason:
        'Add at least one more active habit so Etcha can evaluate whether habits move together on shared days.',
    };
  }

  const correlations: CrossHabitCorrelation[] = [];
  let maxSharedDaysSeen = 0;
  let hadLowVarianceOnly = false;

  for (const other of candidatePreps) {
    if (other.tracker.id === targetPrep.tracker.id) continue;
    if (other.tracker.id === DEMO_TRACKER_ID) continue;

    const overlapStart = Math.max(targetPrep.startEpoch, other.startEpoch);
    if (overlapStart > todayEpoch) continue;

    let n11 = 0;
    let n10 = 0;
    let n01 = 0;
    let n00 = 0;

    for (let d = overlapStart; d <= todayEpoch; d++) {
      if (isVacation(d)) continue;
      if (targetPrep.isPaused(d) || other.isPaused(d)) continue;
      if (targetPrep.freq !== 'weekly_quota' && !targetPrep.isScheduled(d)) continue;
      if (other.freq !== 'weekly_quota' && !other.isScheduled(d)) continue;

      const cTarget = targetPrep.agg.countByDay.get(d) ?? 0;
      const cOther = other.agg.countByDay.get(d) ?? 0;

      // Avoid counting today's unlogged morning as a "missed both" correlation point
      if (
        d === todayEpoch &&
        !targetPrep.isAvoidance &&
        !other.isAvoidance &&
        cTarget === 0 &&
        cOther === 0
      ) {
        continue;
      }

      const targetSuccess = targetPrep.isAvoidance
        ? cTarget === 0
        : cTarget >= targetPrep.target;
      const otherSuccess = other.isAvoidance
        ? cOther === 0
        : cOther >= other.target;

      if (targetSuccess && otherSuccess) n11++;
      else if (targetSuccess && !otherSuccess) n10++;
      else if (!targetSuccess && otherSuccess) n01++;
      else n00++;
    }

    const sharedDays = n11 + n10 + n01 + n00;
    if (sharedDays > maxSharedDaysSeen) maxSharedDaysSeen = sharedDays;
    if (sharedDays < MIN_CORRELATION_SHARED_DAYS) continue;

    const otherTrue = n11 + n01;
    const otherFalse = n10 + n00;
    const targetTrue = n11 + n10;
    const targetFalse = n01 + n00;

    // Variance guards prevent fake correlation on 100%-done or 0%-done habits
    if (otherTrue < 4 || otherFalse < 4 || targetTrue < 3 || targetFalse < 3) {
      hadLowVarianceOnly = true;
      continue;
    }

    const denom = Math.sqrt(targetTrue * targetFalse * otherTrue * otherFalse);
    if (denom === 0) continue;

    const phi = (n11 * n00 - n10 * n01) / denom;
    const rateWhenOtherTrue = Math.round((n11 / otherTrue) * 100);
    const rateWhenOtherFalse = Math.round((n10 / otherFalse) * 100);
    const deltaPct = rateWhenOtherTrue - rateWhenOtherFalse;

    if (Math.abs(phi) < 0.22 || Math.abs(deltaPct) < 12) continue;

    const direction = phi >= 0 ? 'positive' : 'inverse';
    const absPhi = Math.abs(phi);
    const strength: CrossHabitCorrelation['strength'] =
      absPhi >= 0.45 ? 'Strong' : absPhi >= 0.30 ? 'Moderate' : 'Notable';

    const targetAction = targetPrep.isAvoidance
      ? `${targetPrep.tracker.title} stayed clean`
      : `${targetPrep.tracker.title} was completed`;
    const otherYes = other.isAvoidance
      ? `avoided ${other.tracker.title}`
      : `completed ${other.tracker.title}`;
    const otherNo = other.isAvoidance
      ? `relapsed on ${other.tracker.title}`
      : `missed ${other.tracker.title}`;

    const sign = deltaPct > 0 ? '+' : '';
    const explanation = `${targetAction} ${rateWhenOtherTrue}% of days when you ${otherYes}, vs ${rateWhenOtherFalse}% when you ${otherNo} (${sign}${deltaPct} pts across ${sharedDays} shared days).`;

    correlations.push({
      partnerId: other.tracker.id,
      partnerTitle: other.tracker.title,
      partnerIcon: other.tracker.icon,
      partnerType: other.tracker.type,
      partnerArchived: other.tracker.isArchived,
      direction,
      strength,
      phi: Math.round(phi * 100) / 100,
      sharedDays,
      rateWhenPartnerSuccess: rateWhenOtherTrue,
      rateWhenPartnerOther: rateWhenOtherFalse,
      deltaPct,
      explanation,
      disclaimer:
        'Observed association across shared eligible days — correlation does not prove causation.',
    });
  }

  correlations.sort(
    (a, b) =>
      Math.abs(b.phi) - Math.abs(a.phi) || Math.abs(b.deltaPct) - Math.abs(a.deltaPct)
  );

  let emptyReason: string | null = null;
  if (correlations.length === 0) {
    if (maxSharedDaysSeen < MIN_CORRELATION_SHARED_DAYS) {
      emptyReason = `Need at least ${MIN_CORRELATION_SHARED_DAYS} overlapping active days with another habit (${maxSharedDaysSeen} recorded so far).`;
    } else if (hadLowVarianceOnly) {
      emptyReason =
        'One or more habits are near 100% or 0% across shared days — balanced variation on both habits is needed before comparing co-occurrence.';
    } else {
      emptyReason = `Evaluated ${maxSharedDaysSeen}+ shared active days, and habits currently move largely independently without a strong statistical link.`;
    }
  }

  return { correlations: correlations.slice(0, 5), emptyReason };
}

function buildSuggestions(params: {
  selected: PreparedTracker;
  totalScheduledDays: number;
  selectedMomentum: HabitMomentumItem | null;
  strongestWeekday: WeekdayStat | null;
  weakestWeekday: WeekdayStat | null;
  patterns: PatternSummary;
  correlations: CrossHabitCorrelation[];
  yearlyTrends: YearlyTrendPoint[];
  allMomentum: HabitMomentumItem[];
}): ActionableSuggestion[] {
  const {
    selected,
    totalScheduledDays,
    selectedMomentum,
    strongestWeekday,
    weakestWeekday,
    patterns,
    correlations,
    allMomentum,
  } = params;
  const suggestions: ActionableSuggestion[] = [];
  const t = selected.tracker;

  if (t.isArchived) {
    suggestions.push({
      id: 'archived_scope',
      category: 'data',
      title: 'Archived habit record',
      detail: `${t.title} is archived, so all historical trends and recovery patterns are preserved here while active schedule recommendations focus on your current habits.`,
      basis: `${totalScheduledDays} historical scheduled days preserved`,
    });
    return suggestions;
  }

  if (totalScheduledDays < 14) {
    suggestions.push({
      id: 'build_baseline',
      category: 'data',
      title: 'Build your baseline sample first',
      detail: `${t.title} has ${totalScheduledDays} eligible scheduled day${totalScheduledDays === 1 ? '' : 's'} so far. Log through 14+ scheduled days for reliable weekday comparisons and 20+ days for trend detection.`,
      basis: `${totalScheduledDays}/14 scheduled days`,
    });
    return suggestions;
  }

  // 1. Weakest weekday gap
  if (
    strongestWeekday &&
    weakestWeekday &&
    strongestWeekday.ratePct !== null &&
    weakestWeekday.ratePct !== null &&
    strongestWeekday.ratePct - weakestWeekday.ratePct >= 15
  ) {
    const gap = strongestWeekday.ratePct - weakestWeekday.ratePct;
    suggestions.push({
      id: 'weekday_gap',
      category: 'rhythm',
      title: selected.isAvoidance
        ? `Protect ${weakestWeekday.label}s`
        : `Anchor ${weakestWeekday.label}s more tightly`,
      detail: selected.isAvoidance
        ? `${weakestWeekday.label}s have your lowest clean rate (${weakestWeekday.ratePct}%, ${weakestWeekday.hits}/${weakestWeekday.eligible}) compared to ${strongestWeekday.label}s (${strongestWeekday.ratePct}%). Plan a lighter alternative or earlier check-in on ${weakestWeekday.label}s.`
        : `${weakestWeekday.label}s trail ${strongestWeekday.label}s by ${gap} pts (${weakestWeekday.ratePct}% across ${weakestWeekday.eligible} days vs ${strongestWeekday.ratePct}%). Consider lowering friction or adjusting your reminder specifically for ${weakestWeekday.label}s.`,
      basis: `${weakestWeekday.label}: ${weakestWeekday.hits}/${weakestWeekday.eligible} vs ${strongestWeekday.label}: ${strongestWeekday.hits}/${strongestWeekday.eligible}`,
    });
  }

  // 2. Recovery / slump prevention
  if (
    patterns.recoveredEpisodes >= 3 &&
    patterns.immediateBounceBackPct !== null &&
    patterns.avgSetbackLength !== null &&
    patterns.immediateBounceBackPct < 55 &&
    patterns.avgSetbackLength >= 1.6
  ) {
    suggestions.push({
      id: 'recovery_bounce',
      category: 'recovery',
      title: selected.isAvoidance
        ? 'Contain back-to-back relapse clusters'
        : 'Prioritize next-day recovery after a miss',
      detail: selected.isAvoidance
        ? `When a relapse occurs, only ${patterns.immediateBounceBackPct}% recover to a clean day immediately (averaging ${patterns.avgSetbackLength} days per slip). A same-evening reset log can break multi-day clusters.`
        : `Your next-day bounce-back rate is ${patterns.immediateBounceBackPct}%, with misses averaging ${patterns.avgSetbackLength} scheduled days in a row. Treat the first day back as a small 1-unit win to stop 1-day slips from becoming multi-day slumps.`,
      basis: `${patterns.immediateBounceBackPct}% next-day recovery across ${patterns.recoveredEpisodes} setbacks`,
    });
  }

  // 3. Declining habit warning
  if (selectedMomentum && selectedMomentum.status === 'declining' && selectedMomentum.deltaPct !== null) {
    suggestions.push({
      id: 'momentum_decline',
      category: 'momentum',
      title: `Address recent dip on ${t.title}`,
      detail: `Recent ${selected.isAvoidance ? 'clean rate' : 'consistency'} dropped ${Math.abs(selectedMomentum.deltaPct)} pts (${selectedMomentum.priorPct}% → ${selectedMomentum.recentPct}%). If your current schedule feels heavy, pausing intentionally or trimming target count preserves accuracy.`,
      basis: `${selectedMomentum.windowLabel} (${selectedMomentum.recentScheduled} scheduled days)`,
    });
  } else {
    const otherDeclining = allMomentum.find(
      (m) => !m.isArchived && m.trackerId !== t.id && m.status === 'declining'
    );
    if (otherDeclining && otherDeclining.deltaPct !== null) {
      suggestions.push({
        id: 'portfolio_decline',
        category: 'momentum',
        title: `Check in on ${otherDeclining.icon} ${otherDeclining.title}`,
        detail: `${otherDeclining.title} dipped ${Math.abs(otherDeclining.deltaPct)} pts recently (${otherDeclining.priorPct}% → ${otherDeclining.recentPct}%). Reviewing its schedule or target could stabilize your wider routine.`,
        basis: otherDeclining.windowLabel,
      });
    }
  }

  // 4. Multi-count target calibration
  if (
    patterns.multiCountStats &&
    patterns.multiCountStats.loggedDays >= 7 &&
    patterns.multiCountStats.partialOnlyPct >= 35
  ) {
    suggestions.push({
      id: 'target_calibration',
      category: 'calibration',
      title: `Target (${patterns.multiCountStats.targetCount}×) often ends partial`,
      detail: `On ${patterns.multiCountStats.partialOnlyPct}% of your ${patterns.multiCountStats.loggedDays} active days you logged progress without reaching ${patterns.multiCountStats.targetCount}× (averaging ${patterns.multiCountStats.avgCountWhenLogged}×). Lowering the daily target closer to your typical rhythm may better reflect real consistency.`,
      basis: `${patterns.multiCountStats.partialOnlyPct}% partial out of ${patterns.multiCountStats.loggedDays} logged days`,
    });
  }

  // 5. Positive pairing suggestion (non-causal)
  const bestPositive = correlations.find((c) => c.direction === 'positive' && c.phi >= 0.25 && !c.partnerArchived);
  if (bestPositive) {
    suggestions.push({
      id: 'positive_pairing',
      category: 'pairing',
      title: `Pair with ${bestPositive.partnerIcon} ${bestPositive.partnerTitle}`,
      detail: `Across ${bestPositive.sharedDays} shared days, ${t.title} succeeds ${bestPositive.rateWhenPartnerSuccess}% of the time alongside ${bestPositive.partnerTitle} vs ${bestPositive.rateWhenPartnerOther}% otherwise. Keeping them in the same time-of-day routine may reinforce both (observational pattern, not proof of cause).`,
      basis: `+${bestPositive.deltaPct} pts co-occurrence (φ=${bestPositive.phi})`,
    });
  }

  // 6. Strong steady reinforcement if few friction flags exist
  if (
    suggestions.length === 0 &&
    selectedMomentum &&
    selectedMomentum.recentPct !== null
  ) {
    suggestions.push({
      id: 'steady_keep_going',
      category: 'momentum',
      title:
        selectedMomentum.recentPct >= 80
          ? `${t.title} is running in an established groove`
          : `${t.title} shows steady baseline rhythm`,
      detail: `Holding at ${selectedMomentum.recentPct}% recently across ${selectedMomentum.recentScheduled} scheduled days${patterns.longestStreak > 0 ? `, with an all-time best streak of ${patterns.longestStreak} ${selected.freq === 'weekly_quota' ? 'weeks' : 'days'}` : ''}. Keep logging consistently to sharpen weekday and cross-habit patterns.`,
      basis: `${totalScheduledDays} total scheduled days analyzed`,
    });
  }

  return suggestions.slice(0, 4);
}

export function computePhase6Insights(
  trackers: Tracker[],
  entries: HabitEntry[],
  prefs: PreferencesMap,
  selectedTrackerId?: string,
  todayOverride?: string
): Phase6InsightsReport {
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = isValidDateKey(todayOverride)
    ? todayOverride
    : getEffectiveTodayDate(rollover);
  const todayEpoch = dateKeyToEpochDay(today);

  const frozenSet = buildFrozenEpochSet(prefs);
  const vacationBounds = getVacationEpochBounds(prefs);
  const isVacation = (d: number) =>
    vacationBounds !== null && d >= vacationBounds.start && d <= vacationBounds.end;

  const hasDemoInList = trackers.some((t) => t.id === DEMO_TRACKER_ID);
  const realTrackers = trackers.filter((t) => t.id !== DEMO_TRACKER_ID);

  const explicitSelected =
    (selectedTrackerId
      ? trackers.find((t) => t.id === selectedTrackerId)
      : undefined) ??
    realTrackers[0] ??
    trackers[0] ??
    null;

  const isViewingDemo = explicitSelected?.id === DEMO_TRACKER_ID;
  const scopedTrackers = isViewingDemo
    ? explicitSelected
      ? [explicitSelected]
      : []
    : realTrackers;
  const demoExcludedCount = !isViewingDemo && hasDemoInList ? 1 : 0;

  // Group entries once by trackerId for O(E) lookup
  const entriesByTracker = new Map<string, HabitEntry[]>();
  for (const e of entries) {
    let arr = entriesByTracker.get(e.trackerId);
    if (!arr) {
      arr = [];
      entriesByTracker.set(e.trackerId, arr);
    }
    arr.push(e);
  }

  const emptyComparison = (msg: string): PeriodComparison => ({
    status: 'insufficient_data',
    currentLabel: '—',
    previousLabel: '—',
    currentPct: null,
    previousPct: null,
    deltaPct: null,
    currentScheduled: 0,
    previousScheduled: 0,
    summary: msg,
  });

  if (!explicitSelected || scopedTrackers.length === 0) {
    return {
      today,
      isViewingDemo,
      demoExcludedCount,
      scopeTrackersCount: 0,
      activePortfolioCount: 0,
      selectedTracker: null,
      selectedMetrics: null,
      selectedStartDate: null,
      totalSpanDays: 0,
      totalEligibleDays: 0,
      totalScheduledDays: 0,
      totalPausedDays: 0,
      confidenceLevel: 'none',
      confidenceNote: 'Add a habit and start logging to unlock behavioral insights.',
      monthlyTrends: [],
      yearlyTrends: [],
      momComparison: emptyComparison('No habit history yet.'),
      yoyComparison: emptyComparison('No yearly history yet.'),
      portfolioMonthlyTrends: [],
      portfolioYearlyTrends: [],
      portfolioMomComparison: emptyComparison('No active habit history yet.'),
      portfolioYoyComparison: emptyComparison('No active yearly history yet.'),
      weekdayStats: WEEKDAY_LABELS_MON_FIRST.map((label, idx) => ({
        dowMonIndex: idx,
        jsDow: idx === 6 ? 0 : idx + 1,
        label,
        eligible: 0,
        hits: 0,
        missesOrRelapses: 0,
        ratePct: null,
        sufficient: false,
      })),
      weekdayStatus: 'insufficient_data',
      strongestWeekday: null,
      weakestWeekday: null,
      strongestPeriod: null,
      weakestPeriod: null,
      notablePeakDay: null,
      habitMomentum: [],
      selectedMomentum: null,
      patterns: {
        streakRunsCount: 0,
        averageStreakLength: 0,
        longestStreak: 0,
        longestStreakRange: null,
        missOrRelapseEpisodes: 0,
        recoveredEpisodes: 0,
        immediateBounceBackPct: null,
        avgSetbackLength: null,
        avgCleanRunBetweenRelapses: null,
        weekendRatePct: null,
        weekdayRatePct: null,
        weekendEligible: 0,
        weekdayEligible: 0,
        multiCountStats: null,
        moodAssociation: null,
      },
      correlations: [],
      correlationEmptyReason: 'Add at least two habits to compare cross-habit patterns.',
      suggestions: [],
    };
  }

  const preparedById = new Map<string, PreparedTracker>();
  for (const t of scopedTrackers) {
    const tEntries = entriesByTracker.get(t.id) ?? [];
    preparedById.set(t.id, prepareTracker(t, tEntries, todayEpoch));
  }

  const selectedPrep = preparedById.get(explicitSelected.id)!;
  const selectedMetrics = computeTrackerMetrics(
    explicitSelected,
    selectedPrep.trackerEntries,
    prefs,
    today
  );

  const selectedBundle = analyzeSingleTracker(
    selectedPrep,
    prefs,
    today,
    todayEpoch,
    frozenSet,
    isVacation
  );

  const noun = selectedPrep.isAvoidance ? 'clean rate' : 'consistency';
  const momComparison = buildMomComparison(selectedBundle.monthlyTrends, noun);
  const yoyComparison = buildYoyComparison(selectedBundle.yearlyTrends, noun);

  // Portfolio (active non-demo habits, or demo alone if explicitly viewing demo)
  const portfolioPreps = isViewingDemo
    ? [selectedPrep]
    : scopedTrackers
        .filter((t) => !t.isArchived)
        .map((t) => preparedById.get(t.id)!)
        .filter(Boolean);

  const portfolioMonthMap = new Map<string, MonthlyTrendPoint>();
  const portfolioYearMap = new Map<number, YearlyTrendPoint>();

  for (const prep of portfolioPreps) {
    const bundle =
      prep.tracker.id === selectedPrep.tracker.id
        ? selectedBundle
        : analyzeSingleTracker(prep, prefs, today, todayEpoch, frozenSet, isVacation);

    for (const m of bundle.monthlyTrends) {
      let pm = portfolioMonthMap.get(m.monthKey);
      if (!pm) {
        pm = {
          monthKey: m.monthKey,
          label: m.label,
          year: m.year,
          month: m.month,
          hits: 0,
          scheduled: 0,
          eligibleDays: 0,
          pausedDays: 0,
          relapses: 0,
          totalCount: 0,
          pct: null,
          isPartialCurrentMonth: m.isPartialCurrentMonth,
          habitCount: 0,
        };
        portfolioMonthMap.set(m.monthKey, pm);
      }
      if (m.scheduled > 0 || m.eligibleDays > 0) {
        pm.habitCount = (pm.habitCount ?? 0) + 1;
      }
      pm.hits += m.hits;
      pm.scheduled += m.scheduled;
      pm.eligibleDays += m.eligibleDays;
      pm.pausedDays += m.pausedDays;
      pm.relapses += m.relapses;
      pm.totalCount += m.totalCount;
    }

    for (const y of bundle.yearlyTrends) {
      let py = portfolioYearMap.get(y.year);
      if (!py) {
        py = {
          year: y.year,
          label: y.label,
          hits: 0,
          scheduled: 0,
          eligibleDays: 0,
          pausedDays: 0,
          relapses: 0,
          totalCount: 0,
          activeMonths: y.activeMonths,
          pct: null,
          isPartialCurrentYear: y.isPartialCurrentYear,
          habitCount: 0,
        };
        portfolioYearMap.set(y.year, py);
      }
      if (y.scheduled > 0 || y.eligibleDays > 0) {
        py.habitCount = (py.habitCount ?? 0) + 1;
      }
      py.activeMonths = Math.max(py.activeMonths, y.activeMonths);
      py.hits += y.hits;
      py.scheduled += y.scheduled;
      py.eligibleDays += y.eligibleDays;
      py.pausedDays += y.pausedDays;
      py.relapses += y.relapses;
      py.totalCount += y.totalCount;
    }
  }

  const portfolioMonthlyTrends = Array.from(portfolioMonthMap.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((m) => ({
      ...m,
      pct: m.scheduled > 0 ? Math.round((m.hits / m.scheduled) * 100) : null,
    }));

  const portfolioYearlyTrends = Array.from(portfolioYearMap.values())
    .sort((a, b) => a.year - b.year)
    .map((y) => ({
      ...y,
      pct: y.scheduled > 0 ? Math.round((y.hits / y.scheduled) * 100) : null,
    }));

  const portfolioMomComparison = buildMomComparison(
    portfolioMonthlyTrends,
    'overall consistency'
  );
  const portfolioYoyComparison = buildYoyComparison(
    portfolioYearlyTrends,
    'overall consistency'
  );

  // Strongest & Weakest Weekdays
  const sufficientWeekdays = selectedBundle.weekdayStats.filter(
    (w) => w.sufficient && w.ratePct !== null
  );
  let weekdayStatus: Phase6InsightsReport['weekdayStatus'] = 'insufficient_data';
  let strongestWeekday: WeekdayStat | null = null;
  let weakestWeekday: WeekdayStat | null = null;

  if (sufficientWeekdays.length >= 2) {
    const sorted = [...sufficientWeekdays].sort(
      (a, b) =>
        (b.ratePct ?? 0) - (a.ratePct ?? 0) ||
        b.eligible - a.eligible ||
        a.dowMonIndex - b.dowMonIndex
    );
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    strongestWeekday = best;
    if ((best.ratePct ?? 0) - (worst.ratePct ?? 0) < 5) {
      weekdayStatus = 'even_rhythm';
      weakestWeekday = null;
    } else {
      weekdayStatus = 'ready';
      weakestWeekday = worst;
    }
  }

  // Strongest & Weakest Periods (Months with >= MIN_PERIOD_SCHEDULED scheduled days)
  const qualifiedMonths = selectedBundle.monthlyTrends.filter(
    (m) => m.pct !== null && m.scheduled >= MIN_PERIOD_SCHEDULED
  );
  let strongestPeriod: PeriodHighlight | null = null;
  let weakestPeriod: PeriodHighlight | null = null;
  if (qualifiedMonths.length >= 1) {
    const sorted = [...qualifiedMonths].sort(
      (a, b) =>
        (b.pct ?? 0) - (a.pct ?? 0) ||
        b.scheduled - a.scheduled ||
        b.monthKey.localeCompare(a.monthKey)
    );
    const top = sorted[0];
    strongestPeriod = {
      monthKey: top.monthKey,
      label: top.label,
      pct: top.pct ?? 0,
      hits: top.hits,
      scheduled: top.scheduled,
    };
    const bottom = sorted[sorted.length - 1];
    if (qualifiedMonths.length >= 2 && (top.pct ?? 0) > (bottom.pct ?? 0)) {
      weakestPeriod = {
        monthKey: bottom.monthKey,
        label: bottom.label,
        pct: bottom.pct ?? 0,
        hits: bottom.hits,
        scheduled: bottom.scheduled,
      };
    }
  }

  // Habit Momentum across scoped habits (active first, archived below)
  const habitMomentum = scopedTrackers
    .map((t) =>
      computeHabitMomentumItem(
        preparedById.get(t.id)!,
        prefs,
        today,
        todayEpoch,
        frozenSet,
        isVacation
      )
    )
    .sort((a, b) => {
      if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
      const rank = (s: MomentumStatus) =>
        s === 'improving' ? 0 : s === 'declining' ? 1 : s === 'steady' ? 2 : 3;
      if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
      return Math.abs(b.deltaPct ?? 0) - Math.abs(a.deltaPct ?? 0);
    });

  const selectedMomentum =
    habitMomentum.find((m) => m.trackerId === explicitSelected.id) ?? null;

  // Cross-habit correlations
  const correlationCandidates = isViewingDemo
    ? []
    : scopedTrackers
        .filter((t) => t.id !== explicitSelected.id)
        .map((t) => preparedById.get(t.id)!)
        .filter(Boolean);

  const { correlations, emptyReason: correlationEmptyReason } =
    computeCrossHabitCorrelations(
      selectedPrep,
      correlationCandidates,
      todayEpoch,
      isVacation
    );

  // Confidence indicator for transparent explanations
  const totalScheduledDays = selectedBundle.totalScheduledDays;
  const totalSpanDays = Math.max(1, todayEpoch - selectedPrep.startEpoch + 1);
  let confidenceLevel: Phase6InsightsReport['confidenceLevel'] = 'early';
  let confidenceNote = `Early sample (${totalScheduledDays} scheduled day${totalScheduledDays === 1 ? '' : 's'}) — directional patterns strengthen after 21+ scheduled days.`;

  if (totalScheduledDays === 0) {
    confidenceLevel = 'none';
    confidenceNote =
      selectedBundle.totalPausedDays > 0
        ? `All ${selectedBundle.totalPausedDays} days since start are paused or vacationed — no missed completions recorded.`
        : 'No scheduled days elapsed yet — insights will populate once you start logging.';
  } else if (totalScheduledDays >= 60) {
    confidenceLevel = 'high';
    confidenceNote = `High confidence across ${totalScheduledDays} scheduled days (${selectedBundle.monthlyTrends.length} months of full history).`;
  } else if (totalScheduledDays >= 21) {
    confidenceLevel = 'moderate';
    confidenceNote = `Moderate confidence across ${totalScheduledDays} scheduled days (${selectedBundle.monthlyTrends.length} month${selectedBundle.monthlyTrends.length === 1 ? '' : 's'}).`;
  }

  if (isViewingDemo) {
    confidenceNote = `Sample habit mode: analyzing ${explicitSelected.title} alone; real habits are excluded.`;
  }

  const suggestions = buildSuggestions({
    selected: selectedPrep,
    totalScheduledDays,
    selectedMomentum,
    strongestWeekday,
    weakestWeekday,
    patterns: selectedBundle.patterns,
    correlations,
    yearlyTrends: selectedBundle.yearlyTrends,
    allMomentum: habitMomentum,
  });

  return {
    today,
    isViewingDemo,
    demoExcludedCount,
    scopeTrackersCount: scopedTrackers.length,
    activePortfolioCount: portfolioPreps.length,
    selectedTracker: explicitSelected,
    selectedMetrics,
    selectedStartDate: selectedPrep.startDate,
    totalSpanDays,
    totalEligibleDays: selectedBundle.totalEligibleDays,
    totalScheduledDays,
    totalPausedDays: selectedBundle.totalPausedDays,
    confidenceLevel,
    confidenceNote,
    monthlyTrends: selectedBundle.monthlyTrends,
    yearlyTrends: selectedBundle.yearlyTrends,
    momComparison,
    yoyComparison,
    portfolioMonthlyTrends,
    portfolioYearlyTrends,
    portfolioMomComparison,
    portfolioYoyComparison,
    weekdayStats: selectedBundle.weekdayStats,
    weekdayStatus,
    strongestWeekday,
    weakestWeekday,
    strongestPeriod,
    weakestPeriod,
    notablePeakDay: selectedBundle.notablePeakDay,
    habitMomentum,
    selectedMomentum,
    patterns: selectedBundle.patterns,
    correlations,
    correlationEmptyReason,
    suggestions,
  };
}
