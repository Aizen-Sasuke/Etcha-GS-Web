import {
  FrequencyType,
  HabitEntry,
  MOOD_OPTIONS,
  PreferencesMap,
  Tracker,
} from '../types/etcha';

export const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export const WEEKDAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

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

export function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKey(dateString: string): Date {
  const [y, m, d] = dateString.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(dateString: string, delta: number): string {
  const d = parseDateKey(dateString);
  d.setDate(d.getDate() + delta);
  return formatDateKey(d);
}

export function getEffectiveTodayDate(rolloverHour = 0): string {
  const now = new Date();
  const adjusted = new Date(now.getTime() - Math.max(0, Math.min(4, rolloverHour)) * 3600 * 1000);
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
  const d = parseDateKey(dateString);
  return DAY_CODES[d.getDay()];
}

export function getStartOfWeek(dateString: string): string {
  const d = parseDateKey(dateString);
  // Monday as start of week
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  return formatDateKey(d);
}

export function isDateInVacation(dateString: string, prefs: PreferencesMap): boolean {
  if (prefs.vacation_enabled !== 'true') return false;
  const start = prefs.vacation_start_date;
  const end = prefs.vacation_end_date;
  if (!start || !end) return false;
  return dateString >= start && dateString <= end;
}

export function isTrackerPausedOnDate(tracker: Tracker, dateString: string): boolean {
  if (!tracker.pausedUntilDate) return false;
  return dateString <= tracker.pausedUntilDate;
}

export function isScheduledOnDate(tracker: Tracker, dateString: string): boolean {
  const code = getDayCode(dateString);
  if (tracker.frequencyType === 'daily' || tracker.frequencyType === 'weekly_quota') {
    return true;
  }
  if (tracker.frequencyType === 'weekdays') {
    return ['MON', 'TUE', 'WED', 'THU', 'FRI'].includes(code);
  }
  const allowed = (tracker.targetDays || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(code);
}

export function isFrozenOnDate(dateString: string, prefs: PreferencesMap): boolean {
  if (prefs.streak_freeze_date === dateString) return true;
  if (!prefs.streak_freeze_history) return false;
  return prefs.streak_freeze_history
    .split(',')
    .map((s) => s.trim())
    .includes(dateString);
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

export interface TrackerMetrics {
  currentStreak: number;
  bestStreak: number;
  totalDays: number;
  totalCount: number;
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
  prefs: PreferencesMap
): TrackerMetrics {
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = getEffectiveTodayDate(rollover);

  const byDate = new Map<string, HabitEntry>();
  let totalCount = 0;
  let totalDays = 0;

  for (const e of entries) {
    if (e.trackerId !== tracker.id) continue;
    byDate.set(e.dateString, e);
    if (e.count > 0) {
      totalCount += e.count;
      totalDays += 1;
    }
  }

  const todayCount = byDate.get(today)?.count ?? 0;
  const target = Math.max(1, tracker.targetCount || 1);
  const isCompletedToday =
    tracker.type === 'bad' ? todayCount === 0 : todayCount >= target;

  // Weekly quota progress for current week (Mon-Sun)
  const weekStart = getStartOfWeek(today);
  let weeklyProgress = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(weekStart, i);
    if (d > today) break;
    const c = byDate.get(d)?.count ?? 0;
    if (c >= target) weeklyProgress += 1;
  }
  const weeklyTarget =
    tracker.frequencyType === 'weekly_quota'
      ? Math.max(1, tracker.weeklyTarget || 3)
      : tracker.weeklyTarget || 0;

  // Compute streaks
  let currentStreak = 0;
  let bestStreak = 0;
  let cleanDays = 0;

  if (tracker.type === 'bad') {
    // Clean days streak: consecutive days without relapse (count === 0) back to earliest or last relapse
    const allRelapses = entries
      .filter((e) => e.trackerId === tracker.id && e.count > 0 && e.dateString <= today)
      .map((e) => e.dateString)
      .sort();

    if (allRelapses.length === 0) {
      // Look at earliest entry or default clean days
      const anyEntries = entries
        .filter((e) => e.trackerId === tracker.id)
        .map((e) => e.dateString)
        .sort();
      if (anyEntries.length > 0) {
        const diff =
          Math.floor(
            (parseDateKey(today).getTime() - parseDateKey(anyEntries[0]).getTime()) /
              86400000
          ) + 1;
        cleanDays = Math.max(1, diff);
      } else {
        cleanDays = 1;
      }
    } else {
      const lastRelapse = allRelapses[allRelapses.length - 1];
      if (lastRelapse === today) {
        cleanDays = 0;
      } else {
        cleanDays = Math.floor(
          (parseDateKey(today).getTime() - parseDateKey(lastRelapse).getTime()) /
            86400000
        );
      }
    }
    currentStreak = cleanDays;
    bestStreak = Math.max(cleanDays, 1);
  } else if (tracker.frequencyType === 'weekly_quota') {
    // Weekly streak (consecutive weeks hitting weeklyTarget)
    const wTarget = Math.max(1, tracker.weeklyTarget || 3);
    let weekCursor = weekStart;
    let streak = 0;

    // Check current week
    if (weeklyProgress >= wTarget) {
      streak = 1;
    }
    // Check previous weeks up to 104 weeks
    let prevCursor = addDays(weekCursor, -7);
    let scanning = true;
    for (let w = 0; w < 104 && scanning; w++) {
      let hits = 0;
      for (let d = 0; d < 7; d++) {
        const ds = addDays(prevCursor, d);
        if ((byDate.get(ds)?.count ?? 0) >= target) hits++;
      }
      if (hits >= wTarget) {
        streak++;
        prevCursor = addDays(prevCursor, -7);
      } else {
        scanning = false;
      }
    }
    currentStreak = streak;

    // Best weekly streak
    let run = 0;
    let maxRun = streak;
    const allDates = Array.from(byDate.keys()).sort();
    if (allDates.length > 0) {
      let cursor = getStartOfWeek(allDates[0]);
      while (cursor <= weekStart) {
        let hits = 0;
        for (let d = 0; d < 7; d++) {
          const ds = addDays(cursor, d);
          if ((byDate.get(ds)?.count ?? 0) >= target) hits++;
        }
        if (hits >= wTarget) {
          run++;
          if (run > maxRun) maxRun = run;
        } else {
          run = 0;
        }
        cursor = addDays(cursor, 7);
      }
    }
    bestStreak = maxRun;
  } else {
    // Daily / Weekdays / Custom days
    // Current streak walking backward from today (if today incomplete, start from yesterday if yesterday valid)
    let cursor = today;
    const todayCompleted = (byDate.get(today)?.count ?? 0) >= target;
    if (!todayCompleted && !isFrozenOnDate(today, prefs)) {
      cursor = addDays(today, -1);
    }

    for (let i = 0; i < 730; i++) {
      const count = byDate.get(cursor)?.count ?? 0;
      const scheduled = isScheduledOnDate(tracker, cursor);
      const frozen = isFrozenOnDate(cursor, prefs);
      const vacation = isDateInVacation(cursor, prefs);
      const paused = isTrackerPausedOnDate(tracker, cursor);

      if (count >= target) {
        currentStreak++;
      } else if (!scheduled || frozen || vacation || paused) {
        // Bridge over unscheduled/frozen/vacation days without breaking streak
      } else {
        break;
      }
      cursor = addDays(cursor, -1);
    }

    // Best streak across history
    const sortedDates = Array.from(byDate.keys()).sort();
    if (sortedDates.length > 0) {
      let scan = sortedDates[0];
      let run = 0;
      let maxRun = currentStreak;
      const limit = today;
      let guard = 0;
      while (scan <= limit && guard < 1500) {
        guard++;
        const count = byDate.get(scan)?.count ?? 0;
        const scheduled = isScheduledOnDate(tracker, scan);
        const frozen = isFrozenOnDate(scan, prefs);
        const vacation = isDateInVacation(scan, prefs);

        if (count >= target) {
          run++;
          if (run > maxRun) maxRun = run;
        } else if (!scheduled || frozen || vacation) {
          // keep run
        } else {
          run = 0;
        }
        scan = addDays(scan, 1);
      }
      bestStreak = maxRun;
    } else {
      bestStreak = currentStreak;
    }
  }

  // Habit Strength (0..100) weighted over recent 30 days + streak momentum
  let scheduled30 = 0;
  let hits30 = 0;
  for (let i = 0; i < 30; i++) {
    const d = addDays(today, -i);
    if (isScheduledOnDate(tracker, d)) {
      scheduled30++;
      const c = byDate.get(d)?.count ?? 0;
      if (tracker.type === 'bad') {
        if (c === 0) hits30++;
      } else if (c >= target) {
        hits30++;
      } else if (c > 0) {
        hits30 += c / target;
      }
    }
  }
  const baseConsistency = scheduled30 > 0 ? (hits30 / scheduled30) * 75 : 0;
  const streakBonus = Math.min(25, currentStreak * 1.4);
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
    totalDays,
    totalCount,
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
  prefs: PreferencesMap
): string[] {
  const insights: string[] = [];
  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const today = getEffectiveTodayDate(rollover);

  const activeEntries = allEntries.filter(
    (e) => e.trackerId === activeTracker.id && e.count > 0
  );

  if (activeEntries.length === 0) {
    return [
      `Log your first check-in for "${activeTracker.title}" to unlock behavioral and weekday patterns.`,
    ];
  }

  // 1. Best day of week
  const dowCounts = new Array(7).fill(0);
  const dowLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (const e of activeEntries) {
    const d = parseDateKey(e.dateString);
    dowCounts[d.getDay()] += 1;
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

  // 3. Cross-habit co-occurrence
  const activeDates = new Set(activeEntries.map((e) => e.dateString));
  let bestPartner: { title: string; icon: string; pct: number } | null = null;
  for (const other of allTrackers) {
    if (other.id === activeTracker.id || other.isArchived) continue;
    const otherDates = new Set(
      allEntries
        .filter((e) => e.trackerId === other.id && e.count > 0)
        .map((e) => e.dateString)
    );
    if (otherDates.size < 2) continue;
    let overlap = 0;
    for (const d of activeDates) {
      if (otherDates.has(d)) overlap++;
    }
    const pct = Math.round((overlap / activeDates.size) * 100);
    if (pct >= 35 && (!bestPartner || pct > bestPartner.pct)) {
      bestPartner = { title: other.title, icon: other.icon, pct };
    }
  }
  if (bestPartner) {
    insights.push(
      `Habit stack: ${bestPartner.pct}% of days you complete ${activeTracker.title}, you also log ${bestPartner.icon} ${bestPartner.title}.`
    );
  } else {
    // Last 14 days momentum
    let recent14 = 0;
    for (let i = 0; i < 14; i++) {
      const d = addDays(today, -i);
      if (activeDates.has(d)) recent14++;
    }
    insights.push(
      `Recent momentum: ${recent14} of the last 14 days logged (${Math.round(
        (recent14 / 14) * 100
      )}%).`
    );
  }

  return insights;
}
