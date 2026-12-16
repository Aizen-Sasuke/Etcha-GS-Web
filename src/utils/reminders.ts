import { HabitEntry, PreferencesMap, Tracker } from '../types/etcha';
import {
  formatDateKey,
  isDateInVacation,
  isTrackerPausedOnDate,
  pad2,
} from './habits';

export interface DueReminderNotification {
  key: string;
  tag: string;
  title: string;
  body: string;
  kind: 'global' | 'habit';
  trackerId?: string;
}

export function isValidReminderTime(hhmm: string | null | undefined): boolean {
  return Boolean(hhmm && /^([01]\d|2[0-3]):([0-5]\d)$/.test(hhmm));
}

export function getEffectiveTodayForDate(now: Date, rolloverHour = 0): string {
  const clamped = Math.max(0, Math.min(4, Number.isFinite(rolloverHour) ? rolloverHour : 0));
  const adjusted = new Date(now.getTime() - clamped * 3600 * 1000);
  return formatDateKey(adjusted);
}

/**
 * Evaluates all due reminders without collisions:
 * - Global daily reminder and per-habit reminders can both fire in the same minute.
 * - Multiple habits scheduled at the same minute all fire independently.
 * - Each reminder fires at most once per (calendarDate, target, HH:mm).
 * - Paused habits, vacation days, and already-completed good/tally habits are skipped.
 * - Includes a 1-minute catch-up window if background tab throttling skipped a tick.
 */
export function evaluateDueReminders(params: {
  now: Date;
  lastCheckedAtMs?: number | null;
  rolloverHour: number;
  prefs: PreferencesMap;
  trackers: Tracker[];
  entries: HabitEntry[];
  firedKeys: Set<string>;
}): {
  due: DueReminderNotification[];
  currentCalDate: string;
} {
  const { now, lastCheckedAtMs, rolloverHour, prefs, trackers, entries, firedKeys } =
    params;

  const currentEpochMin = Math.floor(now.getTime() / 60000);
  const currentCalDate = formatDateKey(now);

  const candidateMinutes: number[] = [currentEpochMin];
  if (
    typeof lastCheckedAtMs === 'number' &&
    Number.isFinite(lastCheckedAtMs) &&
    lastCheckedAtMs > 0
  ) {
    const prevEpochMin = Math.floor(lastCheckedAtMs / 60000);
    const gap = currentEpochMin - prevEpochMin;
    // Catch up by 1 minute if background interval skipped across a minute boundary
    if (gap >= 2 && gap <= 3) {
      candidateMinutes.unshift(currentEpochMin - 1);
    }
  }

  const due: DueReminderNotification[] = [];
  const seenInBatch = new Set<string>();

  for (const epochMin of candidateMinutes) {
    const sampleDate = new Date(epochMin * 60000);
    const calDate = formatDateKey(sampleDate);
    const hhmm = `${pad2(sampleDate.getHours())}:${pad2(sampleDate.getMinutes())}`;
    const effectiveToday = getEffectiveTodayForDate(sampleDate, rolloverHour);

    if (isDateInVacation(effectiveToday, prefs)) {
      continue;
    }

    const globalTime = isValidReminderTime(prefs.reminder_time)
      ? prefs.reminder_time
      : '21:00';
    if (prefs.reminders_enabled === 'true' && globalTime === hhmm) {
      const key = `${calDate}|global|${hhmm}`;
      if (!firedKeys.has(key) && !seenInBatch.has(key)) {
        seenInBatch.add(key);
        due.push({
          key,
          tag: `etcha-global-${calDate}-${hhmm}`,
          title: 'Etcha Daily Check-In',
          body: 'Time to review and log your daily habits.',
          kind: 'global',
        });
      }
    }

    for (const t of trackers) {
      if (t.isArchived || !t.reminderEnabled) continue;
      if (!isValidReminderTime(t.reminderTime) || t.reminderTime !== hhmm) continue;
      if (isTrackerPausedOnDate(t, effectiveToday)) continue;

      if (t.type !== 'bad') {
        const doneToday = entries.some(
          (e) =>
            e.trackerId === t.id &&
            e.dateString === effectiveToday &&
            e.count >= t.targetCount
        );
        if (doneToday) continue;
      }

      const key = `${calDate}|habit:${t.id}|${hhmm}`;
      if (!firedKeys.has(key) && !seenInBatch.has(key)) {
        seenInBatch.add(key);
        due.push({
          key,
          tag: `etcha-habit-${t.id}-${calDate}-${hhmm}`,
          title: `${t.icon} ${t.title}`,
          body: 'Scheduled habit reminder.',
          kind: 'habit',
          trackerId: t.id,
        });
      }
    }
  }

  return { due, currentCalDate };
}

export function pruneFiredReminderKeys(
  firedKeys: Set<string>,
  currentCalDate: string
): void {
  for (const key of firedKeys) {
    if (!key.startsWith(`${currentCalDate}|`)) {
      firedKeys.delete(key);
    }
  }
}
