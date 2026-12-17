import {
  FrequencyType,
  HabitEntry,
  MOOD_OPTIONS,
  PreferencesMap,
  Tracker,
} from '../types/etcha';

export const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export const WEEKDAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
export const DEMO_TRACKER_ID = 'sample_mindful';
const MS_PER_DAY = 86400000;

export function normalizeFrequencyType(raw?: string): FrequencyType {
  if (raw === 'weekly') return 'custom_days';
  if (raw === '3x_week') return 'weekly_quota';
  if (
    raw === 'daily' ||
    raw === 'weekdays' ||
    raw === 'custom_days' ||
    raw === 'weekly_quota'
  ) {
    return raw;
  }
  return 'daily';
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isValidDateKey(dateString: string | null | undefined): dateString is string {
  if (!dateString || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return false;
  const [y, m, d] = dateString.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function dateKeyToEpochDay(dateString: string): number {
  const [y, m, d] = dateString.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / MS_PER_DAY);
}

export function epochDayToDateKey(epochDay: number): string {
  const d = new Date(epochDay * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function getWeekdayFromEpochDay(epochDay: number): number {
  // 1970-01-01 (epochDay 0) was Thursday (4); returns 0=Sun..6=Sat
  return (((epochDay + 4) % 7) + 7) % 7;
}

export function getWeekStartEpochDay(epochDay: number): number {
  // Monday as start of week
  const dow = getWeekdayFromEpochDay(epochDay);
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  return epochDay + diffToMon;
}

export function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKey(dateString: string): Date {
  const [y, m, d] = dateString.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(dateString: string, delta: number): string {
  return epochDayToDateKey(dateKeyToEpochDay(dateString) + delta);
}

export function getEffectiveTodayDate(rolloverHour = 0): string {
  const now = new Date();
  const adjusted = new Date(
    now.getTime() - Math.max(0, Math.min(4, rolloverHour)) * 3600 * 1000
  );
  return formatDateKey(adjusted);
}

export function formatDisplayDate(dateString: string): string {
  const d = parseDateKey(dateString);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getDayCode(dateString: string): string {
  return DAY_CODES[getWeekdayFromEpochDay(dateKeyToEpochDay(dateString))];
}

export function getStartOfWeek(dateString: string): string {
  return epochDayToDateKey(getWeekStartEpochDay(dateKeyToEpochDay(dateString)));
}

export function getVacationEpochBounds(
  prefs: PreferencesMap
): { start: number; end: number } | null {
  if (prefs.vacation_enabled !== 'true') return null;
  const start = prefs.vacation_start_date;
  const end = prefs.vacation_end_date;
  if (!isValidDateKey(start) || !isValidDateKey(end)) return null;
  const startDay = dateKeyToEpochDay(start);
  const endDay = dateKeyToEpochDay(end);
  if (endDay < startDay) return null;
  return { start: startDay, end: endDay };
}

export function isDateInVacation(dateString: string, prefs: PreferencesMap): boolean {
  if (!isValidDateKey(dateString)) return false;
  const bounds = getVacationEpochBounds(prefs);
  if (!bounds) return false;
  const day = dateKeyToEpochDay(dateString);
  return day >= bounds.start && day <= bounds.end;
}

export function mergePauseRanges(
  ranges: { start: string; end: string }[]
): { start: string; end: string }[] {
  const valid = ranges
    .filter((r) => isValidDateKey(r.start) && isValidDateKey(r.end) && r.start <= r.end)
    .map((r) => ({ start: r.start, end: r.end }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

  const merged: { start: string; end: string }[] = [];
  for (const r of valid) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push(r);
      continue;
    }
    const nextAfterLast = addDays(last.end, 1);
    if (r.start <= nextAfterLast) {
      if (r.end > last.end) last.end = r.end;
    } else {
      merged.push(r);
    }
  }
  return merged;
}

export function applyPauseUpdate(
  prevTracker: Pick<Tracker, 'pausedFromDate' | 'pausedUntilDate' | 'pausedRanges'> | null | undefined,
  nextPausedUntil: string | null,
  today: string,
  explicitPausedFrom?: string | null
): {
  pausedFromDate: string | null;
  pausedUntilDate: string | null;
  pausedRanges: { start: string; end: string }[];
} {
  const existingRanges = [...(prevTracker?.pausedRanges ?? [])];
  const prevUntil = isValidDateKey(prevTracker?.pausedUntilDate)
    ? prevTracker!.pausedUntilDate
    : null;
  const prevFrom = isValidDateKey(prevTracker?.pausedFromDate)
    ? prevTracker!.pausedFromDate
    : null;

  const cleanedNextUntil = isValidDateKey(nextPausedUntil) ? nextPausedUntil : null;
  const cleanedNextFrom = isValidDateKey(explicitPausedFrom) ? explicitPausedFrom : null;

  // Clearing pause / resuming
  if (!cleanedNextUntil) {
    if (prevUntil) {
      const effectiveStart = prevFrom ?? prevUntil;
      if (prevUntil < today) {
        existingRanges.push({ start: effectiveStart, end: prevUntil });
      } else if (effectiveStart < today) {
        // Resumed early today: preserve past paused days up through yesterday
        existingRanges.push({ start: effectiveStart, end: addDays(today, -1) });
      }
    }
    return {
      pausedFromDate: null,
      pausedUntilDate: null,
      pausedRanges: mergePauseRanges(existingRanges),
    };
  }

  // Replacing an already-expired previous pause with a new pause window
  let activeFrom = cleanedNextFrom;
  if (prevUntil && prevUntil < today && prevUntil !== cleanedNextUntil) {
    existingRanges.push({ start: prevFrom ?? prevUntil, end: prevUntil });
    if (!activeFrom) activeFrom = today;
  } else if (!activeFrom) {
    if (prevFrom && (!prevUntil || prevUntil >= today)) {
      activeFrom = prevFrom;
    } else {
      activeFrom = today <= cleanedNextUntil ? today : cleanedNextUntil;
    }
  }

  if (activeFrom > cleanedNextUntil) {
    activeFrom = cleanedNextUntil;
  }

  return {
    pausedFromDate: activeFrom,
    pausedUntilDate: cleanedNextUntil,
    pausedRanges: mergePauseRanges(existingRanges),
  };
}

export function buildPauseChecker(tracker: Tracker): (epochDay: number) => boolean {
  const intervals: Array<[number, number]> = [];
  const exactDays = new Set<number>();

  if (tracker.pausedDates) {
    for (const d of tracker.pausedDates) {
      if (isValidDateKey(d)) {
        exactDays.add(dateKeyToEpochDay(d));
      }
    }
  }

  if (tracker.pausedRanges) {
    for (const r of tracker.pausedRanges) {
      if (isValidDateKey(r.start) && isValidDateKey(r.end) && r.start <= r.end) {
        intervals.push([dateKeyToEpochDay(r.start), dateKeyToEpochDay(r.end)]);
      }
    }
  }

  if (isValidDateKey(tracker.pausedUntilDate)) {
    const untilDay = dateKeyToEpochDay(tracker.pausedUntilDate);
    if (isValidDateKey(tracker.pausedFromDate)) {
      const fromDay = dateKeyToEpochDay(tracker.pausedFromDate);
      if (fromDay <= untilDay) {
        intervals.push([fromDay, untilDay]);
      }
    } else {
      // Legacy records without pausedFromDate: never retroactively pause entire history
      exactDays.add(untilDay);
    }
  }

  if (intervals.length === 0 && exactDays.size === 0) {
    return () => false;
  }

  return (epochDay: number) => {
    if (exactDays.has(epochDay)) return true;
    for (let i = 0; i < intervals.length; i++) {
      const [start, end] = intervals[i];
      if (epochDay >= start && epochDay <= end) return true;
    }
    return false;
  };
}

export function isTrackerPausedOnDate(tracker: Tracker, dateString: string): boolean {
  if (!isValidDateKey(dateString)) return false;
  return buildPauseChecker(tracker)(dateKeyToEpochDay(dateString));
}

export function buildScheduleChecker(tracker: Tracker): (epochDay: number) => boolean {
  const freq = normalizeFrequencyType(tracker.frequencyType);
  if (freq === 'daily' || freq === 'weekly_quota') {
    return () => true;
  }
  if (freq === 'weekdays') {
    return (epochDay: number) => {
      const dow = getWeekdayFromEpochDay(epochDay);
      return dow >= 1 && dow <= 5;
    };
  }
  const allowed = new Set<number>();
  const tokens = (tracker.targetDays || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  for (const tok of tokens) {
    const idx = DAY_CODES.indexOf(tok as (typeof DAY_CODES)[number]);
    if (idx >= 0) allowed.add(idx);
  }
  if (allowed.size === 0) return () => true;
  return (epochDay: number) => allowed.has(getWeekdayFromEpochDay(epochDay));
}

export function isScheduledOnDate(tracker: Tracker, dateString: string): boolean {
  if (!isValidDateKey(dateString)) return false;
  return buildScheduleChecker(tracker)(dateKeyToEpochDay(dateString));
}

export function buildFrozenEpochSet(prefs: PreferencesMap): Set<number> {
  const set = new Set<number>();
  if (isValidDateKey(prefs.streak_freeze_date)) {
    set.add(dateKeyToEpochDay(prefs.streak_freeze_date));
  }
  if (prefs.streak_freeze_history) {
    for (const raw of prefs.streak_freeze_history.split(',')) {
      const trimmed = raw.trim();
      if (isValidDateKey(trimmed)) {
        set.add(dateKeyToEpochDay(trimmed));
      }
    }
  }
  return set;
}

export function isFrozenOnDate(dateString: string, prefs: PreferencesMap): boolean {
  if (!isValidDateKey(dateString)) return false;
  return buildFrozenEpochSet(prefs).has(dateKeyToEpochDay(dateString));
}

export function parseMoodFromNotes(notes: string | null | undefined): {
  mood: string | null;
  text: string;
} {
  if (!notes) return { mood: null, text: '' };
  const match = notes.match(/^\[MOOD:([^\]]+)\]\s*(.*)$/s);
  if (match) {
    return { mood: match[1], text: match[2] ?? '' };
  }
  return { mood: null, text: notes };
}

export function formatNotesWithMood(mood: string | null, text: string): string | null {
  const trimmedText = text.trim();
  if (!mood && !trimmedText) return null;
  if (mood && trimmedText) return `[MOOD:${mood}] ${trimmedText}`;
  if (mood) return `[MOOD:${mood}] `;
  return trimmedText;
}

export function getMoodLabel(emoji: string | null): string {
  if (!emoji) return '';
  return MOOD_OPTIONS.find((m) => m.emoji === emoji)?.label ?? '';
}

export function groupEntriesByTracker(
  entries: HabitEntry[]
): Map<string, HabitEntry[]> {
  const byTracker = new Map<string, HabitEntry[]>();
  for (const e of entries) {
    let list = byTracker.get(e.trackerId);
    if (!list) {
      list = [];
      byTracker.set(e.trackerId, list);
    }
    list.push(e);
  }
  return byTracker;
}

export interface EntryAggregates {
  countByDay: Map<number, number>;
  totalCount: number;
  totalDays: number;
  earliestDataDay: number | null;
}

export function buildEntryAggregates(
  trackerId: string,
  entries: HabitEntry[],
  todayEpoch: number
): EntryAggregates {
  const countByDay = new Map<number, number>();
  let totalCount = 0;
  let earliestDataDay: number | null = null;

  for (const e of entries) {
    if (e.trackerId !== trackerId) continue;
    if (!isValidDateKey(e.dateString)) continue;
    const day = dateKeyToEpochDay(e.dateString);
    if (day > todayEpoch) continue;

    const count = Math.max(0, e.count || 0);
    const hasNotes = Boolean(e.notes && e.notes.trim().length > 0);
    if (count > 0 || hasNotes) {
      if (earliestDataDay === null || day < earliestDataDay) {
        earliestDataDay = day;
      }
    }
    if (count > 0) {
      countByDay.set(day, (countByDay.get(day) ?? 0) + count);
      totalCount += count;
    } else if (!countByDay.has(day)) {
      countByDay.set(day, 0);
    }
  }

  let totalDays = 0;
  for (const c of countByDay.values()) {
    if (c > 0) totalDays++;
  }

  return { countByDay, totalCount, totalDays, earliestDataDay };
}

export function getEffectiveStartEpoch(
  tracker: Tracker,
  agg: EntryAggregates,
  todayEpoch: number
): number {
  const createdEpoch = isValidDateKey(tracker.createdDate)
    ? dateKeyToEpochDay(tracker.createdDate)
    : null;
  let startEpoch: number | null = createdEpoch;
  if (agg.earliestDataDay !== null) {
    if (startEpoch === null || agg.earliestDataDay < startEpoch) {
      startEpoch = agg.earliestDataDay;
    }
  }
  return startEpoch ?? todayEpoch;
}

export function getTrackerStartDate(
  tracker: Tracker,
  entries: HabitEntry[],
  todayOverride?: string
): string {
  const today = isValidDateKey(todayOverride) ? todayOverride : getEffectiveTodayDate(0);
  const todayEpoch = dateKeyToEpochDay(today);
  const agg = buildEntryAggregates(tracker.id, entries, todayEpoch);
  return epochDayToDateKey(getEffectiveStartEpoch(tracker, agg, todayEpoch));
}

export interface ConsistencyResult {
  pct: number;
  hits: number;
  scheduled: number;
  eligibleDays: number;
  pausedDays: number;
}

export interface ConsistencyContext {
  todayEpoch: number;
  startEpoch: number;
  agg: EntryAggregates;
  isPaused: (epochDay: number) => boolean;
  isScheduled: (epochDay: number) => boolean;
  frozenSet: Set<number>;
  isVacation: (epochDay: number) => boolean;
}

export function computeConsistencyWithContext(
  tracker: Tracker,
  ctx: ConsistencyContext,
  rangeStartEpoch: number,
  rangeEndEpoch: number
): ConsistencyResult {
  const { todayEpoch, startEpoch, agg, isPaused, isScheduled, frozenSet, isVacation } =
    ctx;
  const effectiveStart = Math.max(rangeStartEpoch, startEpoch);
  const effectiveEnd = Math.min(rangeEndEpoch, todayEpoch);

  if (effectiveStart > effectiveEnd) {
    return { pct: 0, hits: 0, scheduled: 0, eligibleDays: 0, pausedDays: 0 };
  }

  const target = Math.max(1, tracker.targetCount || 1);
  const freq = normalizeFrequencyType(tracker.frequencyType);

  let pausedDays = 0;
  for (let d = effectiveStart; d <= effectiveEnd; d++) {
    if (isPaused(d)) pausedDays++;
  }

  if (freq !== 'weekly_quota') {
    let scheduled = 0;
    let hits = 0;
    let eligibleDays = 0;

    for (let d = effectiveStart; d <= effectiveEnd; d++) {
      if (isPaused(d)) continue;
      if (!isScheduled(d)) continue;
      const count = agg.countByDay.get(d) ?? 0;
      const hit = tracker.type === 'bad' ? count === 0 : count >= target;
      if ((isVacation(d) || frozenSet.has(d)) && !hit) continue;

      eligibleDays++;
      scheduled++;
      if (hit) hits++;
    }

    const pct = scheduled > 0 ? Math.round((hits / scheduled) * 100) : 0;
    return { pct, hits, scheduled, eligibleDays, pausedDays };
  }

  // Weekly quota schedule
  const wTarget = Math.max(1, tracker.weeklyTarget || 3);
  const firstWeekStart = getWeekStartEpochDay(effectiveStart);
  const lastWeekStart = getWeekStartEpochDay(effectiveEnd);
  const currentWeekStart = getWeekStartEpochDay(todayEpoch);

  let hits = 0;
  let scheduled = 0;
  let eligibleDays = 0;

  for (let wStart = firstWeekStart; wStart <= lastWeekStart; wStart += 7) {
    const wEnd = wStart + 6;
    const sliceStart = Math.max(wStart, effectiveStart);
    const sliceEnd = Math.min(wEnd, effectiveEnd);

    let activeInSlice = 0;
    let hitsInSlice = 0;
    for (let d = sliceStart; d <= sliceEnd; d++) {
      if (isPaused(d)) continue;
      const count = agg.countByDay.get(d) ?? 0;
      const hit = tracker.type === 'bad' ? count === 0 : count >= target;
      if ((isVacation(d) || frozenSet.has(d)) && !hit) continue;
      activeInSlice++;
      if (hit) hitsInSlice++;
    }

    if (activeInSlice === 0) continue;
    eligibleDays += activeInSlice;

    const isOpenCurrentWeek = wStart === currentWeekStart && effectiveEnd === todayEpoch;
    if (isOpenCurrentWeek) {
      let remainingActive = 0;
      for (let d = todayEpoch + 1; d <= wEnd; d++) {
        if (isPaused(d) || isVacation(d) || frozenSet.has(d)) continue;
        remainingActive++;
      }
      const totalCapacity = activeInSlice + remainingActive;
      const weekGoal =
        totalCapacity === 7
          ? wTarget
          : Math.max(1, Math.min(totalCapacity, Math.round((wTarget * totalCapacity) / 7)));
      const minDueSoFar = Math.max(0, weekGoal - remainingActive);
      const countedHits = Math.min(weekGoal, hitsInSlice);
      const weekScheduled = Math.max(countedHits, Math.min(activeInSlice, minDueSoFar));

      hits += countedHits;
      scheduled += weekScheduled;
    } else {
      const proratedGoal =
        activeInSlice === 7
          ? wTarget
          : Math.min(activeInSlice, Math.round((wTarget * activeInSlice) / 7));
      const cap = proratedGoal > 0 ? proratedGoal : activeInSlice;
      const countedHits = Math.min(cap, hitsInSlice);
      const weekScheduled = Math.max(countedHits, proratedGoal);

      hits += countedHits;
      scheduled += weekScheduled;
    }
  }

  const pct = scheduled > 0 ? Math.round((hits / scheduled) * 100) : 0;
  return { pct, hits, scheduled, eligibleDays, pausedDays };
}

export function computeTrackerConsistency(
  tracker: Tracker,
  entries: HabitEntry[],
  prefs: PreferencesMap,
  rangeStart: string,
  rangeEnd: string,
  todayOverride?: string
): ConsistencyResult {
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = isValidDateKey(todayOverride)
    ? todayOverride
    : getEffectiveTodayDate(rollover);
  const todayEpoch = dateKeyToEpochDay(today);

  if (!isValidDateKey(rangeStart) || !isValidDateKey(rangeEnd)) {
    return { pct: 0, hits: 0, scheduled: 0, eligibleDays: 0, pausedDays: 0 };
  }

  const agg = buildEntryAggregates(tracker.id, entries, todayEpoch);
  const startEpoch = getEffectiveStartEpoch(tracker, agg, todayEpoch);
  const isPaused = buildPauseChecker(tracker);
  const isScheduled = buildScheduleChecker(tracker);
  const frozenSet = buildFrozenEpochSet(prefs);
  const vacationBounds = getVacationEpochBounds(prefs);
  const isVacation = (d: number) =>
    vacationBounds !== null && d >= vacationBounds.start && d <= vacationBounds.end;

  return computeConsistencyWithContext(
    tracker,
    { todayEpoch, startEpoch, agg, isPaused, isScheduled, frozenSet, isVacation },
    dateKeyToEpochDay(rangeStart),
    dateKeyToEpochDay(rangeEnd)
  );
}

export interface TrackerMetrics {
  currentStreak: number;
  bestStreak: number;
  totalDays: number;
  totalCount: number;
  successfulDays: number;
  relapseDays: number;
  relapseCount: number;
  strengthScore: number; // 0..100
  strengthLabel: string;
  todayCount: number;
  isCompletedToday: boolean;
  weeklyProgress: number;
  weeklyTarget: number;
  cleanDays: number;
}

export function computeTrackerMetrics(
  tracker: Tracker,
  entries: HabitEntry[],
  prefs: PreferencesMap,
  todayOverride?: string
): TrackerMetrics {
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = isValidDateKey(todayOverride)
    ? todayOverride
    : getEffectiveTodayDate(rollover);
  const todayEpoch = dateKeyToEpochDay(today);

  const agg = buildEntryAggregates(tracker.id, entries, todayEpoch);
  const createdEpoch = isValidDateKey(tracker.createdDate)
    ? dateKeyToEpochDay(tracker.createdDate)
    : null;
  let startEpoch = createdEpoch;
  if (agg.earliestDataDay !== null) {
    if (startEpoch === null || agg.earliestDataDay < startEpoch) {
      startEpoch = agg.earliestDataDay;
    }
  }
  if (startEpoch === null) startEpoch = todayEpoch;

  const isPaused = buildPauseChecker(tracker);
  const isScheduled = buildScheduleChecker(tracker);
  const frozenSet = buildFrozenEpochSet(prefs);
  const vacationBounds = getVacationEpochBounds(prefs);
  const isVacation = (d: number) =>
    vacationBounds !== null && d >= vacationBounds.start && d <= vacationBounds.end;

  const todayCount = agg.countByDay.get(todayEpoch) ?? 0;
  const target = Math.max(1, tracker.targetCount || 1);
  const isCompletedToday =
    tracker.type === 'bad' ? todayCount === 0 : todayCount >= target;

  // Weekly quota progress for current week (Mon-Sun up to today)
  const currentWeekStart = getWeekStartEpochDay(todayEpoch);
  let weeklyProgress = 0;
  for (let d = currentWeekStart; d <= todayEpoch; d++) {
    if (isPaused(d)) continue;
    const c = agg.countByDay.get(d) ?? 0;
    if (tracker.type === 'bad' ? c === 0 && d >= startEpoch : c >= target) {
      weeklyProgress += 1;
    }
  }

  const freq = normalizeFrequencyType(tracker.frequencyType);
  const weeklyTarget =
    freq === 'weekly_quota'
      ? Math.max(1, tracker.weeklyTarget || 3)
      : tracker.weeklyTarget || 0;

  let currentStreak = 0;
  let bestStreak = 0;
  let cleanDays = 0;
  let successfulDays = 0;
  let relapseDays = 0;
  let relapseCount = 0;

  if (tracker.type === 'bad') {
    relapseDays = agg.totalDays;
    relapseCount = agg.totalCount;

    if (startEpoch <= todayEpoch) {
      let run = 0;
      let maxRun = 0;
      for (let d = startEpoch; d <= todayEpoch; d++) {
        if (isPaused(d)) continue;
        const count = agg.countByDay.get(d) ?? 0;
        const scheduled = isScheduled(d);
        if (count > 0) {
          // Relapse breaks current streak without resetting best streak
          run = 0;
        } else if (!scheduled || isVacation(d) || frozenSet.has(d)) {
          // Bridge rest/vacation/frozen days without breaking or inflating clean days
        } else {
          successfulDays++;
          run++;
          if (run > maxRun) maxRun = run;
        }
      }
      cleanDays = run;
      currentStreak = run;
      bestStreak = maxRun;
    }
  } else if (freq === 'weekly_quota') {
    if (startEpoch <= todayEpoch) {
      const startWeek = getWeekStartEpochDay(startEpoch);
      const wTarget = Math.max(1, tracker.weeklyTarget || 3);
      let run = 0;
      let maxRun = 0;

      for (let wStart = startWeek; wStart <= currentWeekStart; wStart += 7) {
        const wEnd = wStart + 6;
        const effStart = Math.max(wStart, startEpoch);
        const effEnd = Math.min(wEnd, todayEpoch);

        let activeDaysInWeek = 0;
        let hitsInWeek = 0;
        for (let d = effStart; d <= effEnd; d++) {
          if (isPaused(d)) continue;
          const count = agg.countByDay.get(d) ?? 0;
          const hit = count >= target;
          if ((isVacation(d) || frozenSet.has(d)) && !hit) continue;
          activeDaysInWeek++;
          if (hit) {
            hitsInWeek++;
            successfulDays++;
          }
        }

        if (wStart === currentWeekStart) {
          let remainingActive = 0;
          for (let d = todayEpoch + 1; d <= wEnd; d++) {
            if (isPaused(d) || isVacation(d) || frozenSet.has(d)) continue;
            remainingActive++;
          }
          const totalCapacity = activeDaysInWeek + remainingActive;
          if (totalCapacity === 0) continue;

          const weekGoal =
            totalCapacity === 7
              ? wTarget
              : Math.max(1, Math.min(totalCapacity, Math.round((wTarget * totalCapacity) / 7)));

          if (hitsInWeek >= weekGoal) {
            run++;
            if (run > maxRun) maxRun = run;
          } else {
            const todayCompleted =
              !isPaused(todayEpoch) && (agg.countByDay.get(todayEpoch) ?? 0) >= target;
            const todayPossible =
              !isPaused(todayEpoch) &&
              !isVacation(todayEpoch) &&
              !frozenSet.has(todayEpoch) &&
              !todayCompleted
                ? 1
                : 0;
            if (hitsInWeek + remainingActive + todayPossible < weekGoal) {
              run = 0;
            }
          }
        } else {
          if (activeDaysInWeek === 0) {
            // Entire week paused/vacationed: bridge without breaking or incrementing
            continue;
          }
          const weekGoal =
            activeDaysInWeek === 7
              ? wTarget
              : Math.max(
                  1,
                  Math.min(activeDaysInWeek, Math.round((wTarget * activeDaysInWeek) / 7))
                );
          if (hitsInWeek >= weekGoal) {
            run++;
            if (run > maxRun) maxRun = run;
          } else {
            run = 0;
          }
        }
      }

      currentStreak = run;
      bestStreak = maxRun;
    }
  } else {
    // Daily / Weekdays / Custom days (good & misc)
    if (startEpoch <= todayEpoch) {
      // Forward scan from startEpoch..todayEpoch for bestStreak & successfulDays
      let run = 0;
      let maxRun = 0;
      for (let d = startEpoch; d <= todayEpoch; d++) {
        if (isPaused(d)) continue;
        const count = agg.countByDay.get(d) ?? 0;
        const scheduled = isScheduled(d);
        if (count >= target) {
          if (scheduled) successfulDays++;
          run++;
          if (run > maxRun) maxRun = run;
        } else if (!scheduled || isVacation(d) || frozenSet.has(d)) {
          // Bridge rest/vacation/frozen days
        } else {
          run = 0;
        }
      }

      // Current streak walking backward from today (if today incomplete, start from yesterday)
      let cursor = todayEpoch;
      const todayDone = !isPaused(todayEpoch) && (agg.countByDay.get(todayEpoch) ?? 0) >= target;
      if (
        !todayDone &&
        !isPaused(todayEpoch) &&
        !frozenSet.has(todayEpoch) &&
        !isVacation(todayEpoch)
      ) {
        cursor = todayEpoch - 1;
      }

      let activeRun = 0;
      while (cursor >= startEpoch) {
        if (isPaused(cursor)) {
          cursor--;
          continue;
        }
        const count = agg.countByDay.get(cursor) ?? 0;
        const scheduled = isScheduled(cursor);
        if (count >= target) {
          activeRun++;
        } else if (!scheduled || frozenSet.has(cursor) || isVacation(cursor)) {
          // Bridge without breaking
        } else {
          break;
        }
        cursor--;
      }

      currentStreak = activeRun;
      bestStreak = Math.max(maxRun, activeRun);
    }
  }

  // Habit Strength (0..100) weighted over recent 30 days (respecting startDate, schedule, pauses) + streak momentum
  const consistency30 = computeConsistencyWithContext(
    tracker,
    { todayEpoch, startEpoch, agg, isPaused, isScheduled, frozenSet, isVacation },
    todayEpoch - 29,
    todayEpoch
  );
  let baseConsistency = (consistency30.pct / 100) * 75;
  // Preserve fractional multi-count credit within the recent 30-day window for non-bad non-weekly habits
  if (tracker.type !== 'bad' && freq !== 'weekly_quota' && consistency30.scheduled > 0 && target > 1) {
    let weightedHits = 0;
    const effStart30 = Math.max(todayEpoch - 29, startEpoch);
    for (let d = effStart30; d <= todayEpoch; d++) {
      if (isPaused(d) || !isScheduled(d)) continue;
      const c = agg.countByDay.get(d) ?? 0;
      if ((isVacation(d) || frozenSet.has(d)) && c < target) continue;
      if (c >= target) weightedHits += 1;
      else if (c > 0) weightedHits += c / target;
    }
    baseConsistency = (weightedHits / consistency30.scheduled) * 75;
  }

  const streakDaysEquivalent = freq === 'weekly_quota' ? currentStreak * 5 : currentStreak;
  const streakBonus = Math.min(25, streakDaysEquivalent * 1.4);
  const strengthScore = Math.max(
    0,
    Math.min(100, Math.round(baseConsistency + streakBonus))
  );

  let strengthLabel = 'Starting';
  if (strengthScore >= 85) strengthLabel = 'Etched';
  else if (strengthScore >= 65) strengthLabel = 'Strong';
  else if (strengthScore >= 40) strengthLabel = 'Steady';
  else if (strengthScore >= 18) strengthLabel = 'Emerging';

  return {
    currentStreak,
    bestStreak,
    totalDays: agg.totalDays,
    totalCount: agg.totalCount,
    successfulDays,
    relapseDays,
    relapseCount,
    strengthScore,
    strengthLabel,
    todayCount,
    isCompletedToday,
    weeklyProgress,
    weeklyTarget,
    cleanDays,
  };
}

export const DAILY_MILESTONES = [1, 3, 7, 14, 21, 30, 50, 100];
export const WEEKLY_MILESTONES = [1, 2, 4, 8, 12, 26, 52];

export function computeCorrelationInsights(
  activeTracker: Tracker,
  allTrackers: Tracker[],
  allEntries: HabitEntry[],
  prefs: PreferencesMap,
  todayOverride?: string
): string[] {
  const insights: string[] = [];
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = isValidDateKey(todayOverride)
    ? todayOverride
    : getEffectiveTodayDate(rollover);
  const todayEpoch = dateKeyToEpochDay(today);
  const isPaused = buildPauseChecker(activeTracker);

  const activeEntries = allEntries.filter(
    (e) =>
      e.trackerId === activeTracker.id &&
      e.count > 0 &&
      isValidDateKey(e.dateString) &&
      dateKeyToEpochDay(e.dateString) <= todayEpoch &&
      !isPaused(dateKeyToEpochDay(e.dateString))
  );

  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  if (activeTracker.type === 'bad') {
    const start14 = epochDayToDateKey(todayEpoch - 13);
    const recentConsistency = computeTrackerConsistency(
      activeTracker,
      allEntries,
      prefs,
      start14,
      today,
      today
    );

    if (activeEntries.length === 0) {
      insights.push(
        `Zero relapses logged for "${activeTracker.title}" — every active day has been a successful avoidance win.`
      );
      if (recentConsistency.scheduled > 0) {
        insights.push(
          `Recent avoidance rate: ${recentConsistency.hits} of ${recentConsistency.scheduled} active days clean (${recentConsistency.pct}%).`
        );
      }
      return insights;
    }

    const dowCounts = new Array(7).fill(0);
    for (const e of activeEntries) {
      const dow = getWeekdayFromEpochDay(dateKeyToEpochDay(e.dateString));
      dowCounts[dow] += 1;
    }
    const maxDow = Math.max(...dowCounts);
    if (maxDow > 0) {
      const riskIdx = dowCounts.indexOf(maxDow);
      insights.push(
        `High-risk weekday: ${dowLabels[riskIdx]} accounts for the most relapses on ${activeTracker.title} (${maxDow} relapse day${maxDow === 1 ? '' : 's'}).`
      );
    }

    const moodMap = new Map<string, number>();
    for (const e of activeEntries) {
      const { mood } = parseMoodFromNotes(e.notes);
      if (mood) moodMap.set(mood, (moodMap.get(mood) ?? 0) + 1);
    }
    if (moodMap.size > 0) {
      const [topMood, count] = Array.from(moodMap.entries()).sort((a, b) => b[1] - a[1])[0];
      const label = getMoodLabel(topMood);
      insights.push(
        `Common mood logged on relapse days: ${topMood} ${label ? `(${label})` : ''} across ${count} entr${count === 1 ? 'y' : 'ies'}.`
      );
    }

    if (recentConsistency.scheduled > 0) {
      insights.push(
        `Recent avoidance rate: ${recentConsistency.hits} of ${recentConsistency.scheduled} active days clean in the last 14 days (${recentConsistency.pct}%).`
      );
    }
    return insights;
  }

  if (activeEntries.length === 0) {
    return [
      `Log your first check-in for "${activeTracker.title}" to unlock behavioral and weekday patterns.`,
    ];
  }

  // 1. Best day of week
  const dowCounts = new Array(7).fill(0);
  for (const e of activeEntries) {
    const dow = getWeekdayFromEpochDay(dateKeyToEpochDay(e.dateString));
    dowCounts[dow] += 1;
  }
  const maxDow = Math.max(...dowCounts);
  if (maxDow > 0) {
    const bestIdx = dowCounts.indexOf(maxDow);
    insights.push(
      `Peak rhythm: ${dowLabels[bestIdx]} is your strongest day for ${activeTracker.title} (${maxDow} completions).`
    );
  }

  // 2. Mood correlation
  const moodMap = new Map<string, number>();
  for (const e of activeEntries) {
    const { mood } = parseMoodFromNotes(e.notes);
    if (mood) moodMap.set(mood, (moodMap.get(mood) ?? 0) + 1);
  }
  if (moodMap.size > 0) {
    const [topMood, count] = Array.from(moodMap.entries()).sort((a, b) => b[1] - a[1])[0];
    const label = getMoodLabel(topMood);
    insights.push(
      `Most frequent mood logged: ${topMood} ${label ? `(${label})` : ''} across ${count} sessions.`
    );
  }

  // 3. Cross-habit co-occurrence (exclude demo habit from real habits & skip avoidance habits)
  const isViewingDemo = activeTracker.id === DEMO_TRACKER_ID;
  const activeDates = new Set(activeEntries.map((e) => e.dateString));
  let bestPartner: { title: string; icon: string; pct: number; shared: number } | null = null;
  if (!isViewingDemo && activeDates.size >= 7) {
    const entriesByTracker = groupEntriesByTracker(allEntries);
    for (const other of allTrackers) {
      if (
        other.id === activeTracker.id ||
        other.id === DEMO_TRACKER_ID ||
        other.isArchived ||
        other.type === 'bad'
      ) {
        continue;
      }
      const otherEntries = entriesByTracker.get(other.id);
      if (!otherEntries || otherEntries.length < 5) continue;
      const otherPaused = buildPauseChecker(other);
      const otherDates = new Set<string>();
      for (const e of otherEntries) {
        if (
          e.count > 0 &&
          isValidDateKey(e.dateString) &&
          e.dateString <= today &&
          !otherPaused(dateKeyToEpochDay(e.dateString))
        ) {
          otherDates.add(e.dateString);
        }
      }
      if (otherDates.size < 5) continue;
      let overlap = 0;
      for (const d of activeDates) {
        if (otherDates.has(d)) overlap++;
      }
      const pct = Math.round((overlap / activeDates.size) * 100);
      if (overlap >= 5 && pct >= 35 && (!bestPartner || pct > bestPartner.pct)) {
        bestPartner = { title: other.title, icon: other.icon, pct, shared: overlap };
      }
    }
  }
  if (bestPartner) {
    insights.push(
      `Habit association: ${bestPartner.pct}% of days you complete ${activeTracker.title}, you also log ${bestPartner.icon} ${bestPartner.title} (${bestPartner.shared} shared days — not causal).`
    );
  } else {
    const start14 = epochDayToDateKey(todayEpoch - 13);
    const recent14 = computeTrackerConsistency(
      activeTracker,
      allEntries,
      prefs,
      start14,
      today,
      today
    );
    insights.push(
      `Recent momentum: ${recent14.hits} of ${recent14.scheduled} scheduled days completed in the last 14 days (${recent14.pct}%).`
    );
  }

  return insights;
}
