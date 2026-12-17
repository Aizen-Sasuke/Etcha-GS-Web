import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  Award,
  BarChart3,
  BookOpen,
  Calendar as CalendarIcon,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Flame,
  Minus,
  MoreHorizontal,
  Pause,
  Plane,
  Plus,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Timer,
  Undo2,
  ArrowLeftRight,
  X,
} from 'lucide-react';
import {
  CellShape,
  CheckmarkStyle,
  HabitEntry,
  MOOD_OPTIONS,
  PreferencesMap,
  TimeOfDay,
  Tracker,
} from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { accentOnSurface, contrastOn, rgba } from '../theme/contrast';
import {
  addDays,
  buildFrozenEpochSet,
  buildPauseChecker,
  buildScheduleChecker,
  computeTrackerMetrics,
  dateKeyToEpochDay,
  getEffectiveTodayDate,
  getStartOfWeek,
  getVacationEpochBounds,
  groupEntriesByTracker,
  isDateInVacation,
  isFrozenOnDate,
  isTrackerPausedOnDate,
  pad2,
  parseDateKey,
  parseMoodFromNotes,
} from '../utils/habits';
import { CalendarCell } from './CalendarCell';
import { useDialogFocus } from '../utils/a11y';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { CheckInFeedbackKind, getMotionTimings } from '../utils/motion';

export interface CheckInFeedbackBanner {
  id: number;
  kind: CheckInFeedbackKind;
  message: string;
  milestoneValue: number | null;
}

interface HomeViewProps {
  trackers: Tracker[];
  archivedCount: number;
  entries: HabitEntry[];
  prefs: PreferencesMap;
  selectedTracker: Tracker | null;
  onSelectTracker: (id: string) => void;
  onReorderTracker: (id: string, dir: -1 | 1) => void;
  onQuickCheckIn: (tracker: Tracker, moodOverride?: string | null) => void;
  onStepCheckIn?: (tracker: Tracker, delta: number) => void;
  onBatchCompleteDue?: (dueTrackers: Tracker[]) => void;
  onOpenDayDetail: (tracker: Tracker, dateString: string) => void;
  onOpenHabitEditor: (tracker?: Tracker | null) => void;
  onOpenArchived: () => void;
  onOpenJournal: (dateString: string) => void;
  onOpenFocusTimer: () => void;
  onOpenSupporterVault: () => void;
  onToggleSupporterBadge: () => void;
  onClearDemo: () => void;
  onDismissDemoBanner: () => void;
  onSelectMoodToday: (emoji: string) => void;
  undoBanner: { trackerTitle: string; dateString: string; label?: string } | null;
  onUndoLastCheckIn: () => void;
  onDismissUndo?: () => void;
  checkInFeedback?: CheckInFeedbackBanner | null;
  onDismissFeedback?: () => void;
  onOpenAnalytics?: (subTab?: 'overview' | 'heatmap' | 'insights') => void;
}

const TIME_FILTERS: { id: 'all' | TimeOfDay; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'evening', label: 'Evening' },
  { id: 'anytime', label: 'Anytime' },
];

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  trackers,
  archivedCount,
  entries,
  prefs,
  selectedTracker,
  onSelectTracker,
  onReorderTracker,
  onQuickCheckIn,
  onStepCheckIn,
  onBatchCompleteDue,
  onOpenDayDetail,
  onOpenHabitEditor,
  onOpenArchived,
  onOpenJournal,
  onOpenFocusTimer,
  onOpenSupporterVault,
  onToggleSupporterBadge,
  onClearDemo,
  onDismissDemoBanner,
  onSelectMoodToday,
  undoBanner,
  onUndoLastCheckIn,
  onDismissUndo,
  checkInFeedback,
  onDismissFeedback,
  onOpenAnalytics,
}) => {
  const { theme, accentSafe, onPrimary, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const [timeFilter, setTimeFilter] = useState<'all' | TimeOfDay>('all');
  const [queueFilter, setQueueFilter] = useState<'all' | 'due'>('all');
  const [calendarMode, setCalendarMode] = useState<'month' | 'week'>('month');
  const [monthDirection, setMonthDirection] = useState<-1 | 1>(1);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const monthPickerRef = useRef<HTMLDivElement>(null);
  useDialogFocus(monthPickerRef, showMonthPicker);

  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const todayStr = getEffectiveTodayDate(rollover);
  const todayDateObj = parseDateKey(todayStr);

  const [viewYear, setViewYear] = useState(todayDateObj.getFullYear());
  const [viewMonth, setViewMonth] = useState(todayDateObj.getMonth());

  const activeTrackers = useMemo(
    () => trackers.filter((t) => !t.isArchived).sort((a, b) => a.sortOrder - b.sortOrder),
    [trackers]
  );

  const filteredTrackers = useMemo(() => {
    if (timeFilter === 'all') return activeTrackers;
    return activeTrackers.filter((t) => t.timeOfDay === timeFilter);
  }, [activeTrackers, timeFilter]);

  const showDemoBanner =
    prefs.demo_banner_dismissed !== 'true' &&
    activeTrackers.some((t) => t.id === 'sample_mindful');

  const isSupporter = prefs.is_supporter === 'true';
  const supporterBadgeEnabled = prefs.supporter_badge_enabled !== 'true' ? false : true;
  const vaultFreezes = parseInt(prefs.supporter_vault_freezes || '0', 10) || 0;

  const current = selectedTracker ?? activeTrackers[0] ?? null;

  const habitAccent = useMemo(() => {
    if (!current?.accentColor) return theme.primary;
    return current.accentColor;
  }, [current, theme.primary]);

  const habitAccentSafe = useMemo(
    () => accentOnSurface(habitAccent, theme.card, theme.textPrimary, 4.5),
    [habitAccent, theme.card, theme.textPrimary]
  );

  const entriesByTracker = useMemo(
    () => groupEntriesByTracker(entries),
    [entries]
  );

  const currentEntries = useMemo(
    () => (current ? entriesByTracker.get(current.id) ?? [] : []),
    [current, entriesByTracker]
  );

  const frozenSet = useMemo(() => buildFrozenEpochSet(prefs), [prefs]);
  const vacationBounds = useMemo(() => getVacationEpochBounds(prefs), [prefs]);

  // Routine Queue summary for today (O(T + E) using pre-grouped entries)
  const routineQueue = useMemo(() => {
    const todayEpoch = dateKeyToEpochDay(todayStr);
    const vacation =
      vacationBounds !== null &&
      todayEpoch >= vacationBounds.start &&
      todayEpoch <= vacationBounds.end;
    const metricsMap = new Map<string, ReturnType<typeof computeTrackerMetrics>>();

    const list = activeTrackers.map((t) => {
      const tEntries = entriesByTracker.get(t.id) ?? [];
      const m = computeTrackerMetrics(t, tEntries, prefs, todayStr);
      metricsMap.set(t.id, m);
      const scheduled = buildScheduleChecker(t)(todayEpoch);
      const paused = buildPauseChecker(t)(todayEpoch);
      return { tracker: t, metrics: m, scheduled, paused, vacation };
    });
    const scheduledItems = list.filter((item) => item.scheduled && !item.paused && !item.vacation);
    const dueTrackers = scheduledItems
      .filter((item) => item.tracker.type !== 'bad' && !item.metrics.isCompletedToday)
      .map((item) => item.tracker);
    const completedCount = scheduledItems.filter((item) =>
      item.tracker.type === 'bad'
        ? item.metrics.todayCount === 0
        : item.metrics.isCompletedToday
    ).length;
    return {
      list,
      dueTrackers,
      completedCount,
      totalScheduled: scheduledItems.length,
      metricsMap,
    };
  }, [activeTrackers, entriesByTracker, prefs, todayStr, vacationBounds]);

  const currentMetrics = useMemo(() => {
    if (!current) return null;
    const cached = routineQueue.metricsMap.get(current.id);
    if (cached) return cached;
    return computeTrackerMetrics(current, currentEntries, prefs, todayStr);
  }, [current, currentEntries, prefs, routineQueue.metricsMap, todayStr]);

  // Today entry for current habit
  const currentTodayEntry = useMemo(() => {
    if (!current) return null;
    return currentEntries.find((e) => e.dateString === todayStr) ?? null;
  }, [current, currentEntries, todayStr]);

  const currentTodayMood = useMemo(
    () => parseMoodFromNotes(currentTodayEntry?.notes).mood,
    [currentTodayEntry]
  );

  // Calendar grid generation with pre-built schedule/pause/freeze/vacation checkers
  const calendarDays = useMemo(() => {
    if (!current) return { days: [], monthCount: 0, title: '', leadingBlanks: 0 };

    const entryMap = new Map<string, HabitEntry>();
    for (const e of currentEntries) {
      entryMap.set(e.dateString, e);
    }

    const isScheduled = buildScheduleChecker(current);
    const isPaused = buildPauseChecker(current);
    const isVacationDay = (epoch: number) =>
      vacationBounds !== null &&
      epoch >= vacationBounds.start &&
      epoch <= vacationBounds.end;

    if (calendarMode === 'week') {
      const weekStart = getStartOfWeek(todayStr);
      const days = Array.from({ length: 7 }, (_, i) => {
        const ds = addDays(weekStart, i);
        const epoch = dateKeyToEpochDay(ds);
        const d = parseDateKey(ds);
        const entry = entryMap.get(ds);
        const parsed = parseMoodFromNotes(entry?.notes);
        return {
          dateString: ds,
          dayNum: d.getDate(),
          count: entry?.count ?? 0,
          moodEmoji: parsed.mood,
          hasNotes: Boolean(parsed.text.trim()),
          isFuture: ds > todayStr,
          isToday: ds === todayStr,
          isScheduled: isScheduled(epoch),
          isFrozen: frozenSet.has(epoch),
          isVacation: isVacationDay(epoch),
          isPaused: isPaused(epoch),
        };
      });
      const monthCount = days.filter((d) => d.count > 0).length;
      const startD = parseDateKey(weekStart);
      const endD = parseDateKey(addDays(weekStart, 6));
      const title = `${startD.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })} – ${endD.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })}`;
      return { days, monthCount, title, leadingBlanks: 0 };
    }

    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Monday = 0 ... Sunday = 6
    const jsDow = firstDay.getDay();
    const leadingBlanks = jsDow === 0 ? 6 : jsDow - 1;
    const prefix = `${viewYear}-${pad2(viewMonth + 1)}`;
    const firstEpoch = dateKeyToEpochDay(`${prefix}-01`);

    let monthCount = 0;
    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const ds = `${prefix}-${pad2(dayNum)}`;
      const epoch = firstEpoch + i;
      const entry = entryMap.get(ds);
      const count = entry?.count ?? 0;
      if (count > 0) monthCount++;
      const parsed = parseMoodFromNotes(entry?.notes);
      return {
        dateString: ds,
        dayNum,
        count,
        moodEmoji: parsed.mood,
        hasNotes: Boolean(parsed.text.trim()),
        isFuture: ds > todayStr,
        isToday: ds === todayStr,
        isScheduled: isScheduled(epoch),
        isFrozen: frozenSet.has(epoch),
        isVacation: isVacationDay(epoch),
        isPaused: isPaused(epoch),
      };
    });

    const title = firstDay.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    });
    return { days, monthCount, title, leadingBlanks };
  }, [current, currentEntries, calendarMode, viewYear, viewMonth, todayStr, frozenSet, vacationBounds]);

  const recentNotes = useMemo(() => {
    if (!currentEntries.length) return [];
    return currentEntries
      .filter((e) => e.notes && e.notes.trim())
      .sort((a, b) => b.dateString.localeCompare(a.dateString))
      .slice(0, 3)
      .map((note) => ({
        note,
        parsed: parseMoodFromNotes(note.notes),
      }));
  }, [currentEntries]);

  const shiftMonth = (delta: number) => {
    setMonthDirection(delta < 0 ? -1 : 1);
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleToggleQuickCell = async (dateString: string) => {
    if (!current) return;
    const existing = entries.find(
      (e) => e.trackerId === current.id && e.dateString === dateString
    );
    if (existing && existing.count > 0) {
      onOpenDayDetail(current, dateString);
    } else {
      onQuickCheckIn(current, null);
    }
  };

  if (!current || !currentMetrics) {
    return (
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={timings.dialogSpring}
        className="mx-auto max-w-2xl py-12 text-center"
      >
        <div className="rounded-3xl p-8 glass-card">
          <p className="text-3xl">🌱</p>
          <h2 className="mt-3 text-xl font-bold" style={{ color: theme.textPrimary }}>
            No Active Habits Yet
          </h2>
          <p className="mt-2 text-sm" style={{ color: theme.textSecondary }}>
            Create your first daily routine or habit to start building streaks.
          </p>
          <motion.button
            whileHover={!prefersReduced ? { scale: 1.03, y: -1 } : undefined}
            whileTap={!prefersReduced ? { scale: 0.96 } : undefined}
            onClick={() => onOpenHabitEditor(null)}
            className="theme-cta mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            Create First Habit
          </motion.button>
        </div>
      </motion.div>
    );
  }

  const todayFrozen = isFrozenOnDate(todayStr, prefs);
  const todayVacation = isDateInVacation(todayStr, prefs);
  const todayPaused = isTrackerPausedOnDate(current, todayStr);
  const cellShape = (prefs.calendar_cell_shape || 'rounded_square') as CellShape;
  const checkmarkStyle = (prefs.checkmark_style || 'tick') as CheckmarkStyle;

  const isTargetReached =
    current.type === 'bad'
      ? currentMetrics.todayCount > 0
      : currentMetrics.todayCount >= current.targetCount;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Dismissible Demo Banner */}
      <AnimatePresence>
        {showDemoBanner && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 glass-elevated"
          >
            <div className="flex min-w-0 items-center gap-2.5 text-sm">
              <span className="text-lg">🌱</span>
              <p className="truncate font-medium" style={{ color: theme.textPrimary }}>
                Exploring Etcha with 45 days of sample Morning Walk data.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                onClick={onClearDemo}
                className="min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: rgba(theme.primary, 0.14),
                  color: accentSafe,
                }}
              >
                Clear Demo
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                onClick={onDismissDemoBanner}
                className="min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-medium glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                Dismiss
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Undo Snackbar */}
      <AnimatePresence>
        {undoBanner && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.96 }}
            transition={timings.microSpring}
            className="flex items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5 glass-elevated"
          >
            <span className="min-w-0 truncate text-sm font-medium" style={{ color: theme.textPrimary }}>
              {undoBanner.label || `Logged ${undoBanner.trackerTitle} for today`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <motion.button
                whileHover={!prefersReduced ? { scale: 1.04 } : undefined}
                whileTap={!prefersReduced ? { scale: 0.92 } : undefined}
                onClick={onUndoLastCheckIn}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold"
                style={{ backgroundColor: theme.primary, color: onPrimary }}
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </motion.button>
              {onDismissUndo && (
                <button
                  type="button"
                  onClick={onDismissUndo}
                  aria-label="Dismiss undo notification"
                  className="flex h-8 w-8 items-center justify-center rounded-xl glass-subtle"
                  style={{ color: theme.textSecondary }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Check-in Milestone / Recovery / Goal / Relapse Feedback */}
      <AnimatePresence>
        {checkInFeedback && checkInFeedback.message && (
          <motion.div
            key={checkInFeedback.id}
            role="status"
            aria-live="polite"
            initial={
              prefersReduced
                ? { opacity: 0 }
                : checkInFeedback.kind === 'milestone'
                ? { opacity: 0, y: -12, scale: 0.94 }
                : { opacity: 0, y: -8, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.97 }}
            transition={timings.microSpring}
            className="flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 glass-elevated"
            style={{
              borderColor:
                checkInFeedback.kind === 'milestone'
                  ? '#F59E0B'
                  : checkInFeedback.kind === 'relapse'
                  ? rgba('#DC2626', 0.4)
                  : rgba(habitAccent, 0.55),
            }}
          >
            <div className="flex min-w-0 items-center gap-2.5 text-xs sm:text-sm font-semibold">
              {checkInFeedback.kind === 'milestone' ? (
                <Award className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              ) : checkInFeedback.kind === 'recovery' ? (
                <Sparkles className="h-4 w-4 shrink-0" style={{ color: accentSafe }} aria-hidden="true" />
              ) : checkInFeedback.kind === 'goal_reached' ? (
                <Flame className="h-4 w-4 shrink-0" style={{ color: habitAccentSafe }} aria-hidden="true" />
              ) : null}
              <span className="truncate" style={{ color: theme.textPrimary }}>
                {checkInFeedback.message}
              </span>
            </div>
            {onDismissFeedback && (
              <motion.button
                type="button"
                whileTap={!prefersReduced ? { scale: 0.88 } : undefined}
                onClick={onDismissFeedback}
                aria-label="Dismiss check-in feedback"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                <X className="h-3.5 w-3.5" />
              </motion.button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header Row */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <motion.button
            whileHover={{ scale: 1.06, rotate: -3 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => onOpenHabitEditor(current)}
            aria-label={`Edit ${current.title} settings`}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl glass-elevated"
            title="Edit habit settings"
          >
            {current.icon}
          </motion.button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1
                className="truncate text-xl font-bold tracking-tight sm:text-2xl"
                style={{ color: theme.textPrimary }}
              >
                {current.title}
              </h1>
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.88 }}
                onClick={
                  isSupporter ? onToggleSupporterBadge : onOpenSupporterVault
                }
                aria-label={
                  isSupporter
                    ? 'Toggle supporter emblem'
                    : 'Open Supporter & Freeze Vault'
                }
                title={
                  isSupporter
                    ? 'Toggle supporter emblem'
                    : 'Open Supporter & Freeze Vault'
                }
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm glass-subtle"
              >
                {isSupporter && supporterBadgeEnabled ? '💎' : '✨'}
              </motion.button>
            </div>
            <div
              className="flex items-center gap-2 text-xs"
              style={{ color: theme.textSecondary }}
            >
              <span className="capitalize">
                {current.frequencyType.replace('_', ' ')}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {current.type === 'bad'
                  ? 'Avoidance tracker'
                  : `${current.targetCount}× target`}
              </span>
              {todayFrozen && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300 font-semibold">
                    <Snowflake className="h-3 w-3" /> Streak Frozen
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <motion.button
            whileHover={{ scale: 1.04, y: -1 }}
            whileTap={{ scale: 0.93 }}
            onClick={onOpenSupporterVault}
            aria-label={`Streak Freeze Vault: ${currentMetrics.currentStreak} streak, ${vaultFreezes} freezes available`}
            className="flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold tabular-nums whitespace-nowrap glass-elevated"
            style={{ color: theme.textPrimary }}
            title="Streak Freeze Vault"
          >
            <Flame className="h-4 w-4" style={{ color: habitAccentSafe }} />
            <span>{currentMetrics.currentStreak}</span>
            <span className="opacity-60">·</span>
            <Snowflake className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300" />
            <span>{vaultFreezes}</span>
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.04, y: -1 }}
            whileTap={{ scale: 0.93 }}
            onClick={onOpenFocusTimer}
            className="flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap glass-elevated"
            style={{ color: theme.textPrimary }}
          >
            <Timer className="h-4 w-4" style={{ color: accentSafe }} />
            <span className="hidden sm:inline">Focus</span>
          </motion.button>

          <motion.button
            whileHover={{ scale: 1.04, y: -1 }}
            whileTap={{ scale: 0.93 }}
            onClick={() => onOpenHabitEditor(current)}
            aria-label={`Edit ${current.title}`}
            className="flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap glass-elevated"
            style={{ color: theme.textPrimary }}
          >
            <SlidersHorizontal className="h-4 w-4" style={{ color: habitAccentSafe }} />
            <span>Edit</span>
          </motion.button>
        </div>
      </header>

      {/* Full-width Habit Switcher Ribbon */}
      <section className="rounded-3xl p-4 glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl p-1 glass-subtle"
            role="group"
            aria-label="Filter habits by time of day"
          >
            {TIME_FILTERS.map((tf) => {
              const active = timeFilter === tf.id;
              return (
                <button
                  key={tf.id}
                  aria-pressed={active}
                  onClick={() => setTimeFilter(tf.id)}
                  className="relative min-h-[32px] shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap"
                  style={{
                    color: active ? onPrimary : theme.textSecondary,
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="home_time_filter"
                      className="absolute inset-0 rounded-lg"
                      style={{ backgroundColor: theme.primary }}
                    />
                  )}
                  <span className="relative z-10">{tf.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {archivedCount > 0 && (
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.95 }}
                onClick={onOpenArchived}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                <Archive className="h-3.5 w-3.5" />
                <span className="tabular-nums">{archivedCount} Archived</span>
              </motion.button>
            )}
            <motion.button
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => onOpenHabitEditor(null)}
              className="hidden sm:inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-xl px-3 py-1 text-xs font-semibold whitespace-nowrap glass-subtle"
              style={{ color: accentSafe }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Habit</span>
            </motion.button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar md:flex-wrap md:overflow-visible md:pb-0">
          {filteredTrackers.length === 0 ? (
            <div className="flex flex-wrap items-center gap-2.5 py-1 text-xs" style={{ color: theme.textSecondary }}>
              <span>
                No {TIME_FILTERS.find((f) => f.id === timeFilter)?.label.toLowerCase()} habits yet.
              </span>
              <button
                type="button"
                onClick={() => setTimeFilter('all')}
                className="rounded-xl px-2.5 py-1 font-semibold glass-subtle"
                style={{ color: accentSafe }}
              >
                Show All
              </button>
              <button
                type="button"
                onClick={() => onOpenHabitEditor(null)}
                className="rounded-xl px-2.5 py-1 font-semibold glass-subtle"
                style={{ color: theme.textPrimary }}
              >
                + New Habit
              </button>
            </div>
          ) : (
            filteredTrackers.map((t, idx) => {
              const selected = t.id === current.id;
              const tAccent = t.accentColor || theme.primary;
              return (
                <motion.div
                  layout
                  key={t.id}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.96 }}
                  className="theme-chip group relative flex shrink-0 items-center rounded-2xl"
                  style={{
                    backgroundColor: selected
                      ? tAccent
                      : rgba(theme.border, theme.isDark ? 0.14 : 0.06),
                    color: selected ? contrastOn(tAccent) : theme.textPrimary,
                    border: `1px solid ${
                      selected ? tAccent : rgba(theme.border, 0.16)
                    }`,
                  }}
                >
                  <button
                    aria-pressed={selected}
                    onClick={() => onSelectTracker(t.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onOpenHabitEditor(t);
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 pl-3 pr-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                  >
                    <span>{t.icon}</span>
                    <span className="max-w-[140px] truncate">{t.title}</span>
                  </button>

                  {selected && (
                    <div className="flex items-center pr-1 gap-0.5">
                      {idx > 0 && (
                        <button
                          onClick={() => onReorderTracker(t.id, -1)}
                          aria-label={`Move ${t.title} left`}
                          title="Move left"
                          className="flex h-8 w-8 items-center justify-center rounded-xl opacity-85 hover:opacity-100"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                      )}
                      {idx < filteredTrackers.length - 1 && (
                        <button
                          onClick={() => onReorderTracker(t.id, 1)}
                          aria-label={`Move ${t.title} right`}
                          title="Move right"
                          className="flex h-8 w-8 items-center justify-center rounded-xl opacity-85 hover:opacity-100"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => onOpenHabitEditor(t)}
                        aria-label={`Settings for ${t.title}`}
                        title="Habit settings"
                        className="flex h-8 w-8 items-center justify-center rounded-xl opacity-90 hover:opacity-100"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </motion.div>
              );
            })
          )}

          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.94 }}
            onClick={() => onOpenHabitEditor(null)}
            className="flex sm:hidden min-h-[40px] shrink-0 items-center gap-1 rounded-2xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap glass-subtle"
            style={{ color: accentSafe }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Habit</span>
          </motion.button>
        </div>
      </section>

      {/* Two-Pane Responsive Body */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* LEFT PANE: Today Status + Today's Routine Queue */}
        <div className="min-w-0 space-y-5 lg:col-span-5">

          {/* Today Status Card */}
          <section className="rounded-3xl p-5 glass-elevated space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                  {current.type === 'bad'
                    ? 'Clean streak'
                    : current.type === 'misc'
                    ? 'Total logged'
                    : current.frequencyType === 'weekly_quota'
                    ? 'Weekly streak'
                    : 'Active streak'}
                </p>
                <div className="mt-1 flex items-baseline gap-2.5">
                  <motion.span
                    key={`${current.id}_${current.type === 'misc' ? currentMetrics.totalCount : currentMetrics.currentStreak}`}
                    initial={{ scale: 0.72, opacity: 0.4 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-4xl font-bold tracking-tight tabular-nums"
                    style={{ color: theme.textPrimary }}
                  >
                    {current.type === 'misc'
                      ? currentMetrics.totalCount
                      : currentMetrics.currentStreak}
                  </motion.span>
                  <span className="text-sm font-medium" style={{ color: theme.textSecondary }}>
                    {current.type === 'misc'
                      ? 'entries'
                      : current.frequencyType === 'weekly_quota'
                      ? currentMetrics.currentStreak === 1
                        ? 'week'
                        : 'weeks'
                      : currentMetrics.currentStreak === 1
                      ? 'day'
                      : 'days'}
                  </span>
                </div>
                <p className="mt-1 text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                  Best: {currentMetrics.bestStreak}{' '}
                  {current.frequencyType === 'weekly_quota' ? 'wks' : 'days'} ·{' '}
                  {current.type === 'bad' ? 'Relapses' : 'Total'}:{' '}
                  {current.type === 'bad'
                    ? currentMetrics.relapseCount
                    : currentMetrics.totalCount}
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                  Habit Strength
                </p>
                <p
                  className="mt-0.5 text-lg font-bold tabular-nums"
                  style={{ color: habitAccentSafe }}
                >
                  {currentMetrics.strengthScore}% · {currentMetrics.strengthLabel}
                </p>
                <div
                  role="progressbar"
                  aria-valuenow={currentMetrics.strengthScore}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Habit strength"
                  className="mt-1.5 ml-auto h-2 w-28 overflow-hidden rounded-full glass-subtle"
                >
                  <motion.div
                    initial={false}
                    animate={{
                      scaleX: Math.max(0, Math.min(1, currentMetrics.strengthScore / 100)),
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
            </div>

            {/* Pause / Vacation notice if applicable */}
            {(todayVacation || todayPaused) && (
              <div
                className="flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-medium glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                {todayVacation ? (
                  <>
                    <Plane className="h-3.5 w-3.5" />
                    <span>Vacation Mode active — streaks are protected.</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Paused until {current.pausedUntilDate}.</span>
                  </>
                )}
              </div>
            )}

            {/* Quick Mood Selector */}
            <div className="space-y-1.5">
              <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                Today&apos;s mood
              </p>
              <div
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
                role="group"
                aria-label="Today's mood"
              >
                {MOOD_OPTIONS.map((m) => {
                  const selected = currentTodayMood === m.emoji;
                  return (
                    <motion.button
                      key={m.emoji}
                      aria-pressed={selected}
                      whileHover={{ scale: 1.05, y: -1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => onSelectMoodToday(m.emoji)}
                      className="theme-chip flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: selected
                          ? rgba(habitAccent, 0.18)
                          : rgba(theme.border, theme.isDark ? 0.12 : 0.05),
                        border: `1px solid ${
                          selected ? habitAccent : rgba(theme.border, 0.14)
                        }`,
                        color: theme.textPrimary,
                      }}
                    >
                      <span>{m.emoji}</span>
                      <span>{m.label}</span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Primary Actions Row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2 flex items-center gap-2">
                {currentMetrics.todayCount > 0 && onStepCheckIn && (
                  <motion.button
                    type="button"
                    whileHover={!prefersReduced ? { scale: 1.04 } : undefined}
                    whileTap={!prefersReduced ? { scale: 0.92 } : undefined}
                    onClick={() => onStepCheckIn(current, -1)}
                    aria-label={`Decrease today count for ${current.title}`}
                    title="Decrease today count by 1"
                    className="flex min-h-[46px] min-w-[52px] shrink-0 items-center justify-center rounded-2xl px-3 text-sm font-bold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    <Minus className="h-4 w-4" />
                  </motion.button>
                )}

                <motion.button
                  whileHover={{ scale: 1.015, y: -1 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onQuickCheckIn(current, null)}
                  className="theme-cta flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sm"
                  style={
                    current.accentColor
                      ? {
                          backgroundColor: habitAccent,
                          backgroundImage: 'none',
                          color: contrastOn(habitAccent),
                        }
                      : undefined
                  }
                >
                  <span>
                    {current.type === 'bad'
                      ? currentMetrics.todayCount > 0
                        ? `Relapsed (${currentMetrics.todayCount}×) · +1`
                        : 'Log Relapse'
                      : isTargetReached
                      ? `Done (${currentMetrics.todayCount}/${current.targetCount}) · +1`
                      : current.targetCount > 1
                      ? `Check In (${currentMetrics.todayCount}/${current.targetCount})`
                      : 'Check In Today'}
                  </span>
                </motion.button>
              </div>

              <motion.button
                whileHover={{ scale: 1.02, y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => onOpenJournal(todayStr)}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap glass-subtle"
                style={{ color: theme.textPrimary }}
              >
                <BookOpen className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                <span>Daily Journal</span>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.02, y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={onOpenFocusTimer}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap glass-subtle"
                style={{ color: theme.textPrimary }}
              >
                <Timer className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                <span>Start Focus</span>
              </motion.button>

              {onOpenAnalytics && (
                <div className="col-span-2 flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenAnalytics('overview')}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-85"
                    style={{ color: habitAccentSafe }}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Streaks & Heatmap</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAnalytics('insights')}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-85"
                    style={{ color: accentSafe }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Insights →</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* UnifiedTodayDashboardCard: Today's Routine Queue */}
          <section className="rounded-3xl p-4 glass-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                  Today&apos;s Routine Queue
                </h2>
                <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                  {routineQueue.completedCount}/{routineQueue.totalScheduled} completed today (
                  {routineQueue.totalScheduled > 0
                    ? `${Math.round(
                        (routineQueue.completedCount / routineQueue.totalScheduled) * 100
                      )}%`
                    : '100%'}
                  )
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {routineQueue.dueTrackers.length >= 2 && onBatchCompleteDue && (
                  <motion.button
                    type="button"
                    whileHover={!prefersReduced ? { scale: 1.03 } : undefined}
                    whileTap={!prefersReduced ? { scale: 0.94 } : undefined}
                    onClick={() => onBatchCompleteDue(routineQueue.dueTrackers)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold"
                    style={{
                      backgroundColor: rgba(theme.primary, 0.16),
                      color: accentSafe,
                    }}
                    title="Complete all remaining scheduled habits for today"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>Complete Due ({routineQueue.dueTrackers.length})</span>
                  </motion.button>
                )}

                {routineQueue.list.length > 1 && (
                  <div
                    className="flex items-center gap-0.5 rounded-xl p-0.5 glass-subtle"
                    role="group"
                    aria-label="Filter routine queue"
                  >
                    <button
                      type="button"
                      aria-pressed={queueFilter === 'all'}
                      onClick={() => setQueueFilter('all')}
                      className="min-h-[30px] rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: queueFilter === 'all' ? theme.primary : 'transparent',
                        color: queueFilter === 'all' ? onPrimary : theme.textSecondary,
                      }}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      aria-pressed={queueFilter === 'due'}
                      onClick={() => setQueueFilter('due')}
                      className="min-h-[30px] rounded-lg px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                      style={{
                        backgroundColor: queueFilter === 'due' ? theme.primary : 'transparent',
                        color: queueFilter === 'due' ? onPrimary : theme.textSecondary,
                      }}
                    >
                      Due ({routineQueue.dueTrackers.length})
                    </button>
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const visibleQueue =
                queueFilter === 'due'
                  ? routineQueue.list.filter(
                      (item) =>
                        item.scheduled &&
                        !item.paused &&
                        !item.vacation &&
                        item.tracker.type !== 'bad' &&
                        !item.metrics.isCompletedToday
                    )
                  : routineQueue.list;

              if (visibleQueue.length === 0) {
                return (
                  <div className="rounded-2xl p-4 text-center glass-subtle space-y-2">
                    <p className="text-xs font-medium" style={{ color: theme.textPrimary }}>
                      {queueFilter === 'due'
                        ? 'All scheduled habits are completed for today!'
                        : 'No active habits in queue.'}
                    </p>
                    {queueFilter === 'due' && (
                      <button
                        type="button"
                        onClick={() => setQueueFilter('all')}
                        className="rounded-xl px-3 py-1.5 text-xs font-semibold glass-elevated"
                        style={{ color: accentSafe }}
                      >
                        Show All Habits
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div className="divide-y" style={{ borderColor: rgba(theme.border, 0.12) }}>
                  {visibleQueue.map(({ tracker, metrics, scheduled, paused, vacation }, idx) => {
                    const tAccent = tracker.accentColor || theme.primary;
                    const isSelectedRow = tracker.id === current.id;
                    const isDone =
                      tracker.type === 'bad'
                        ? metrics.todayCount === 0
                        : metrics.isCompletedToday;

                    return (
                      <motion.div
                        key={tracker.id}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: Math.min(idx * 0.03, 0.24) }}
                        className="flex min-h-[56px] items-center justify-between gap-2 rounded-2xl px-2 py-2 transition-colors"
                        style={{
                          borderColor: rgba(theme.border, 0.1),
                          backgroundColor: isSelectedRow
                            ? rgba(tAccent, theme.isDark ? 0.14 : 0.08)
                            : 'transparent',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectTracker(tracker.id)}
                          aria-pressed={isSelectedRow}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-lg"
                            style={{
                              backgroundColor: rgba(tAccent, isDone ? 0.18 : 0.08),
                            }}
                          >
                            {tracker.icon}
                          </span>
                          <div className="min-w-0">
                            <p
                              className="truncate text-sm font-semibold"
                              style={{ color: theme.textPrimary }}
                            >
                              {tracker.title}
                            </p>
                            <div
                              className="flex items-center gap-1.5 text-xs tabular-nums"
                              style={{ color: theme.textSecondary }}
                            >
                              {tracker.frequencyType === 'weekly_quota' ? (
                                <span>
                                  {metrics.weeklyProgress}/{metrics.weeklyTarget} this wk
                                </span>
                              ) : tracker.type === 'bad' ? (
                                metrics.todayCount > 0 ? (
                                  <span className="font-semibold text-red-700 dark:text-red-400">
                                    {metrics.todayCount} relapse{metrics.todayCount === 1 ? '' : 's'} today
                                  </span>
                                ) : (
                                  <span>{metrics.cleanDays}d clean</span>
                                )
                              ) : (
                                <span>{metrics.currentStreak}d streak</span>
                              )}
                              {(paused || vacation) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{vacation ? 'Vacation' : 'Paused'}</span>
                                </>
                              )}
                              {!scheduled && !paused && !vacation && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Rest day</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDayDetail(tracker, todayStr)}
                            aria-label={`Log count or notes for ${tracker.title}`}
                            title="Count, mood & notes"
                            className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
                            style={{ color: theme.textSecondary }}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          </button>

                          <motion.button
                            whileHover={{ scale: 1.07 }}
                            whileTap={{ scale: 0.88 }}
                            onClick={() => onQuickCheckIn(tracker, null)}
                            aria-label={
                              tracker.type === 'bad'
                                ? `Log relapse for ${tracker.title}`
                                : `Check in ${tracker.title}`
                            }
                            className="flex min-h-[38px] min-w-[54px] shrink-0 items-center justify-center rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums"
                            style={{
                              backgroundColor:
                                tracker.type === 'bad' && metrics.todayCount > 0
                                  ? rgba('#DC2626', 0.16)
                                  : tracker.type !== 'bad' && isDone
                                  ? tAccent
                                  : rgba(theme.border, theme.isDark ? 0.16 : 0.08),
                              color:
                                tracker.type === 'bad' && metrics.todayCount > 0
                                  ? theme.isDark
                                    ? '#F87171'
                                    : '#B91C1C'
                                  : tracker.type !== 'bad' && isDone
                                  ? contrastOn(tAccent)
                                  : theme.textPrimary,
                            }}
                          >
                            {tracker.type === 'bad'
                              ? metrics.todayCount > 0
                                ? `${metrics.todayCount}×`
                                : 'Clean'
                              : tracker.targetCount > 1
                              ? `${metrics.todayCount}/${tracker.targetCount}`
                              : isDone
                              ? '✓'
                              : '+1'}
                          </motion.button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        </div>

        {/* RIGHT PANE: Interactive Monthly / Week Calendar + Recent Reflections */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <section className="rounded-3xl p-5 glass-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {calendarMode === 'month' && (
                  <motion.button
                    whileHover={!prefersReduced ? { scale: 1.06 } : undefined}
                    whileTap={!prefersReduced ? { scale: 0.9 } : undefined}
                    transition={timings.microSpring}
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                    className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </motion.button>
                )}

                <motion.button
                  whileHover={!prefersReduced ? { scale: 1.02 } : undefined}
                  whileTap={!prefersReduced ? { scale: 0.96 } : undefined}
                  transition={timings.microSpring}
                  onClick={() => calendarMode === 'month' && setShowMonthPicker(true)}
                  className="flex min-h-[40px] items-center gap-2 rounded-xl px-3 py-1.5 text-left glass-elevated"
                  style={{ color: theme.textPrimary }}
                >
                  <CalendarIcon className="h-4 w-4" style={{ color: habitAccentSafe }} />
                  <span className="text-sm font-bold">{calendarDays.title}</span>
                </motion.button>

                {calendarMode === 'month' && (
                  <motion.button
                    whileHover={!prefersReduced ? { scale: 1.06 } : undefined}
                    whileTap={!prefersReduced ? { scale: 0.9 } : undefined}
                    transition={timings.microSpring}
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                    className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </motion.button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-xs font-medium tabular-nums"
                  style={{ color: theme.textSecondary }}
                >
                  {calendarDays.monthCount} logged
                </span>
                {calendarMode === 'month' &&
                  (viewYear !== todayDateObj.getFullYear() ||
                    viewMonth !== todayDateObj.getMonth()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMonthDirection(
                          viewYear > todayDateObj.getFullYear() ||
                            (viewYear === todayDateObj.getFullYear() &&
                              viewMonth > todayDateObj.getMonth())
                            ? -1
                            : 1
                        );
                        setViewYear(todayDateObj.getFullYear());
                        setViewMonth(todayDateObj.getMonth());
                      }}
                      className="inline-flex min-h-[36px] items-center rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
                      style={{ color: accentSafe }}
                    >
                      Today
                    </button>
                  )}
                <motion.button
                  whileHover={!prefersReduced ? { scale: 1.03 } : undefined}
                  whileTap={!prefersReduced ? { scale: 0.94 } : undefined}
                  transition={timings.microSpring}
                  onClick={() =>
                    setCalendarMode((m) => (m === 'month' ? 'week' : 'month'))
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{calendarMode === 'month' ? 'Week' : 'Month'}</span>
                </motion.button>
              </div>
            </div>

            <div className="mx-auto w-full max-w-[560px] space-y-2">
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-2 text-center">
                {WEEKDAY_HEADERS.map((d) => (
                  <div
                    key={d}
                    className="py-1 text-xs font-semibold"
                    style={{ color: theme.textSecondary }}
                  >
                    {d}
                  </div>
                ))}
              </div>

              {/* Calendar Grid */}
              <AnimatePresence mode="wait" custom={monthDirection}>
                <motion.div
                  key={`${calendarDays.title}_${calendarMode}`}
                  custom={monthDirection}
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, x: monthDirection * 18, scale: 0.985 }
                  }
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, x: monthDirection * -18, scale: 0.985 }
                  }
                  transition={{ duration: prefersReduced ? 0.01 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-7 gap-2"
                >
                  {Array.from({ length: calendarDays.leadingBlanks ?? 0 }).map((_, idx) => (
                    <div key={`blank_${idx}`} aria-hidden="true" />
                  ))}
                  {calendarDays.days.map((day) => (
                    <CalendarCell
                      key={day.dateString}
                      dayNum={day.dayNum}
                      dateString={day.dateString}
                      count={day.count}
                      targetCount={current.targetCount}
                      isToday={day.isToday}
                      isFuture={day.isFuture}
                      isScheduled={day.isScheduled}
                      isFrozen={day.isFrozen}
                      isVacation={day.isVacation}
                      isPaused={day.isPaused}
                      isBadHabit={current.type === 'bad'}
                      moodEmoji={day.moodEmoji}
                      hasNotes={day.hasNotes}
                      habitAccent={habitAccent}
                      cellShape={cellShape}
                      checkmarkStyle={checkmarkStyle}
                      onClick={() => onOpenDayDetail(current, day.dateString)}
                      onQuickToggle={() => void handleToggleQuickCell(day.dateString)}
                    />
                  ))}
                </motion.div>
              </AnimatePresence>
            </div>

            <p className="text-center text-xs" style={{ color: theme.textSecondary }}>
              Tap any day to edit count, mood, or journal notes. Long-press or right-click a cell for quick check-in.
            </p>
          </section>

          {/* Desktop & Tablet Companion Card: Recent Reflections */}
          <section className="hidden rounded-3xl p-5 glass-card space-y-3 lg:block">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4" style={{ color: habitAccentSafe }} />
                <h2 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  Recent Reflections · {current.title}
                </h2>
              </div>
              <button
                onClick={() => onOpenJournal(todayStr)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
                style={{ color: accentSafe }}
              >
                Write Today
              </button>
            </div>

            {recentNotes.length === 0 ? (
              <p className="text-xs py-1" style={{ color: theme.textSecondary }}>
                No journal reflections logged yet for {current.title}. Click Write Today to add your first note.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-3">
                {recentNotes.map(({ note, parsed }) => (
                  <motion.button
                    key={`${note.dateString}_${note.id ?? ''}`}
                    whileHover={{ scale: 1.02, y: -2 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onOpenDayDetail(current, note.dateString)}
                    className="flex flex-col items-start rounded-2xl p-3 text-left glass-subtle"
                  >
                    <div className="flex w-full items-center justify-between text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                      <span>{note.dateString}</span>
                      {parsed.mood && <span>{parsed.mood}</span>}
                    </div>
                    <p
                      className="mt-1.5 line-clamp-2 text-xs leading-relaxed"
                      style={{ color: theme.textPrimary }}
                    >
                      {parsed.text.trim() || 'Mood logged'}
                    </p>
                  </motion.button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Month/Year Picker Modal */}
      <AnimatePresence>
        {showMonthPicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={timings.backdropTransition}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
            onClick={() => setShowMonthPicker(false)}
          >
            <motion.div
              ref={monthPickerRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="month-picker-title"
              tabIndex={-1}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
              transition={timings.dialogSpring}
              className="w-full max-w-sm rounded-3xl p-5 glass-modal space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setViewYear((y) => y - 1)}
                  aria-label="Previous year"
                  className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span
                  id="month-picker-title"
                  className="text-lg font-bold tabular-nums"
                  style={{ color: theme.textPrimary }}
                >
                  {viewYear}
                </span>
                <button
                  onClick={() => setViewYear((y) => y + 1)}
                  aria-label="Next year"
                  className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 12 }, (_, mIdx) => {
                  const label = new Date(viewYear, mIdx, 1).toLocaleDateString(
                    undefined,
                    { month: 'short' }
                  );
                  const selected = mIdx === viewMonth;
                  return (
                    <motion.button
                      key={mIdx}
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.94 }}
                      onClick={() => {
                        setViewMonth(mIdx);
                        setShowMonthPicker(false);
                      }}
                      className="min-h-[42px] rounded-xl text-sm font-semibold"
                      style={{
                        backgroundColor: selected ? theme.primary : 'transparent',
                        color: selected ? onPrimary : theme.textPrimary,
                        border: `1px solid ${rgba(theme.border, 0.18)}`,
                      }}
                    >
                      {label}
                    </motion.button>
                  );
                })}
              </div>

              <button
                onClick={() => {
                  setViewYear(todayDateObj.getFullYear());
                  setViewMonth(todayDateObj.getMonth());
                  setShowMonthPicker(false);
                }}
                className="w-full rounded-2xl py-2.5 text-xs font-semibold glass-subtle"
                style={{ color: accentSafe }}
              >
                Jump to Current Month
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
