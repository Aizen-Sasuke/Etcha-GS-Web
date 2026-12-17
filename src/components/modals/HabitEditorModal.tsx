import React, { useEffect, useRef, useState } from 'react';
import { Archive, Trash2, X } from 'lucide-react';
import {
  FrequencyType,
  TimeOfDay,
  Tracker,
  TrackerType,
} from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { contrastOn, rgba } from '../../theme/contrast';
import {
  addDays,
  applyPauseUpdate,
  getEffectiveTodayDate,
  WEEKDAY_ORDER,
} from '../../utils/habits';
import {
  getNotificationPermissionStatus,
  NotificationPermissionState,
  requestNotificationPermissionSafe,
} from '../../utils/celebrations';
import { isValidReminderTime } from '../../utils/reminders';
import { useDialogFocus } from '../../utils/a11y';
import { QUICK_HABIT_PRESETS } from '../../utils/onboarding';
import { MotionBackdrop, MotionFormDialogPanel } from '../MotionPrimitives';

interface HabitEditorModalProps {
  tracker: Tracker | null; // null = create new
  todayStr?: string;
  onSave: (tracker: Tracker) => Promise<void> | void;
  onArchiveToggle?: (tracker: Tracker) => Promise<void> | void;
  onDelete?: (tracker: Tracker) => Promise<void> | void;
  onClose: () => void;
}

const EMOJI_PRESETS = [
  '🌱', '💧', '📚', '🏋️‍♂️', '🧘', '🏃', '🌿', '🚭',
  '✍️', '🎯', '🍎', '😴', '🎸', '🧠', '🧹', '☀️',
];

const ACCENT_SWATCHES: (string | null)[] = [
  null,
  '#C32021',
  '#2563EB',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
];

export const HabitEditorModal: React.FC<HabitEditorModalProps> = ({
  tracker,
  todayStr,
  onSave,
  onArchiveToggle,
  onDelete,
  onClose,
}) => {
  const { theme, onPrimary } = useTheme();
  const dialogRef = useRef<HTMLFormElement | null>(null);
  useDialogFocus(dialogRef, true);
  const isNew = !tracker;
  const effectiveToday = todayStr || getEffectiveTodayDate(0);

  const [title, setTitle] = useState(tracker?.title ?? '');
  const [icon, setIcon] = useState(tracker?.icon ?? '🌱');
  const [type, setType] = useState<TrackerType>(tracker?.type ?? 'good');
  const [frequencyType, setFrequencyType] = useState<FrequencyType>(
    tracker?.frequencyType ?? 'daily'
  );
  const [targetDays, setTargetDays] = useState<string[]>(
    (tracker?.targetDays || 'MON,TUE,WED,THU,FRI,SAT,SUN')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const [targetCount, setTargetCount] = useState(tracker?.targetCount ?? 1);
  const [weeklyTarget, setWeeklyTarget] = useState(tracker?.weeklyTarget ?? 3);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>(
    tracker?.timeOfDay ?? 'anytime'
  );
  const [accentColor, setAccentColor] = useState<string | null>(
    tracker?.accentColor ?? null
  );
  const [defaultFocusMinutes, setDefaultFocusMinutes] = useState(
    tracker?.defaultFocusMinutes ?? 25
  );
  const [reminderEnabled, setReminderEnabled] = useState(
    tracker?.reminderEnabled ?? false
  );
  const [reminderTime, setReminderTime] = useState(
    tracker?.reminderTime ?? '21:00'
  );
  const [pausedUntilDate, setPausedUntilDate] = useState(
    tracker?.pausedUntilDate ?? ''
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(
    () => getNotificationPermissionStatus()
  );
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const syncPermission = () => {
      setNotifPermission(getNotificationPermissionStatus());
    };
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);

  const toggleDay = (code: string) => {
    setTargetDays((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  };

  const handleReminderToggle = async (checked: boolean) => {
    setReminderNotice(null);
    if (!checked) {
      setReminderEnabled(false);
      return;
    }
    const current = getNotificationPermissionStatus();
    setNotifPermission(current);
    if (current === 'unsupported') {
      setReminderEnabled(false);
      setReminderNotice('Browser notifications are not supported in this browser.');
      return;
    }
    if (current === 'denied') {
      setReminderEnabled(false);
      setReminderNotice(
        'Notifications are blocked in your browser site settings. Allow notifications to enable habit reminders.'
      );
      return;
    }
    if (current === 'granted') {
      setReminderEnabled(true);
      return;
    }
    const result = await requestNotificationPermissionSafe();
    setNotifPermission(result);
    if (result === 'granted') {
      setReminderEnabled(true);
    } else {
      setReminderEnabled(false);
      setReminderNotice(
        result === 'denied'
          ? 'Notification permission was denied. Enable it in browser settings to use reminders.'
          : 'Notification permission was dismissed. Habit reminder stays off.'
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!title.trim()) {
      setSaveError('Please enter a habit name before saving.');
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    const pausePatch = applyPauseUpdate(
      tracker,
      pausedUntilDate.trim() || null,
      effectiveToday
    );
    const saved: Tracker = {
      id: tracker?.id ?? `habit_${Date.now()}`,
      title: title.trim(),
      icon: icon.trim() || '✨',
      sortOrder: tracker?.sortOrder ?? 999,
      accentColor,
      type,
      frequencyType,
      targetDays:
        frequencyType === 'weekdays'
          ? 'MON,TUE,WED,THU,FRI'
          : frequencyType === 'custom_days'
          ? targetDays.join(',')
          : 'MON,TUE,WED,THU,FRI,SAT,SUN',
      targetCount: Math.max(1, targetCount),
      timeOfDay,
      weeklyTarget:
        frequencyType === 'weekly_quota'
          ? Math.max(1, Math.min(7, weeklyTarget))
          : 7,
      isArchived: tracker?.isArchived ?? false,
      reminderEnabled,
      reminderTime: isValidReminderTime(reminderTime) ? reminderTime : '21:00',
      pausedUntilDate: pausePatch.pausedUntilDate,
      pausedFromDate: pausePatch.pausedFromDate,
      pausedRanges: pausePatch.pausedRanges,
      ...(tracker?.pausedDates ? { pausedDates: tracker.pausedDates } : {}),
      createdDate: tracker?.createdDate ?? effectiveToday,
      defaultFocusMinutes: Math.max(5, Math.min(180, defaultFocusMinutes)),
    };
    try {
      await onSave(saved);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save habit to IndexedDB.'
      );
      setIsSaving(false);
    }
  };

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionFormDialogPanel
        formRef={dialogRef}
        ariaLabelledBy="habit-editor-title"
        onSubmit={handleSubmit}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <h2 id="habit-editor-title" className="text-lg font-bold" style={{ color: theme.textPrimary }}>
            {isNew ? 'New Habit' : 'Habit Settings'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close habit editor"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {isNew && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                Quick Templates (optional)
              </p>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {QUICK_HABIT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setTitle(preset.title);
                      setIcon(preset.icon);
                      setType(preset.type);
                      setFrequencyType(preset.frequencyType);
                      setTargetDays(preset.targetDays);
                      setTargetCount(preset.targetCount);
                      setWeeklyTarget(preset.weeklyTarget);
                      setTimeOfDay(preset.timeOfDay);
                      setDefaultFocusMinutes(preset.defaultFocusMinutes);
                      setSaveError(null);
                    }}
                    className="theme-chip inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold glass-subtle whitespace-nowrap"
                    style={{ color: theme.textPrimary }}
                  >
                    <span>{preset.icon}</span>
                    <span>{preset.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Title & Icon */}
          <div className="space-y-2.5">
            <label htmlFor="habit-title-input" className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Habit Name & Emoji
            </label>
            <div className="flex gap-2.5">
              <input
                type="text"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                maxLength={4}
                aria-label="Emoji icon"
                className="theme-input h-11 w-14 rounded-2xl text-center text-xl"
                style={{ color: theme.textPrimary }}
              />
              <input
                id="habit-title-input"
                type="text"
                required
                autoFocus={isNew}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (saveError) setSaveError(null);
                }}
                placeholder="e.g. Morning Walk, Read 20 pages..."
                className="theme-input h-11 flex-1 rounded-2xl px-4 text-sm font-medium"
                style={{ color: theme.textPrimary }}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EMOJI_PRESETS.map((em) => (
                <button
                  type="button"
                  key={em}
                  aria-label={`Choose ${em} icon`}
                  aria-pressed={icon === em}
                  onClick={() => setIcon(em)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-lg"
                  style={{
                    backgroundColor:
                      icon === em
                        ? rgba(theme.primary, 0.2)
                        : rgba(theme.border, 0.06),
                    border: `1px solid ${
                      icon === em ? theme.primary : 'transparent'
                    }`,
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          {/* Type */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Habit Type
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'good', label: 'Build Good' },
                  { id: 'misc', label: 'Misc / Tally' },
                  { id: 'bad', label: 'Quit / Avoid' },
                ] as { id: TrackerType; label: string }[]
              ).map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  aria-pressed={type === opt.id}
                  onClick={() => setType(opt.id)}
                  className="theme-chip min-h-[40px] rounded-xl text-xs font-semibold"
                  style={{
                    backgroundColor:
                      type === opt.id ? theme.primary : rgba(theme.border, 0.08),
                    color: type === opt.id ? onPrimary : theme.textPrimary,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Frequency */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Schedule Frequency
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekdays', label: 'Weekdays' },
                  { id: 'custom_days', label: 'Custom Days' },
                  { id: 'weekly_quota', label: 'Weekly Quota' },
                ] as { id: FrequencyType; label: string }[]
              ).map((f) => (
                <button
                  type="button"
                  key={f.id}
                  aria-pressed={frequencyType === f.id}
                  onClick={() => setFrequencyType(f.id)}
                  className="theme-chip min-h-[38px] rounded-xl px-2 text-xs font-semibold"
                  style={{
                    backgroundColor:
                      frequencyType === f.id
                        ? theme.primary
                        : rgba(theme.border, 0.08),
                    color: frequencyType === f.id ? onPrimary : theme.textPrimary,
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {frequencyType === 'custom_days' && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {WEEKDAY_ORDER.map((d) => {
                  const active = targetDays.includes(d);
                  return (
                    <button
                      type="button"
                      key={d}
                      aria-pressed={active}
                      onClick={() => toggleDay(d)}
                      className="min-h-[36px] min-w-[44px] rounded-xl px-2.5 text-xs font-bold"
                      style={{
                        backgroundColor: active
                          ? theme.primary
                          : rgba(theme.border, 0.08),
                        color: active ? onPrimary : theme.textPrimary,
                      }}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            )}

            {frequencyType === 'weekly_quota' && (
              <div className="flex items-center justify-between rounded-2xl p-3 glass-subtle">
                <span className="text-xs font-semibold" style={{ color: theme.textPrimary }}>
                  Days per week goal
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      type="button"
                      key={n}
                      aria-pressed={weeklyTarget === n}
                      aria-label={`${n} day${n === 1 ? '' : 's'} per week`}
                      onClick={() => setWeeklyTarget(n)}
                      className="h-8 w-8 rounded-lg text-xs font-bold tabular-nums"
                      style={{
                        backgroundColor:
                          weeklyTarget === n ? theme.primary : 'transparent',
                        color:
                          weeklyTarget === n ? onPrimary : theme.textPrimary,
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Target Count & Time of Day */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                Daily Target Count
              </label>
              <div className="flex items-center gap-2 rounded-2xl p-1.5 glass-subtle">
                <button
                  type="button"
                  aria-label="Decrease daily target count"
                  onClick={() => setTargetCount((c) => Math.max(1, c - 1))}
                  className="h-9 w-9 rounded-xl font-bold glass-elevated"
                >
                  -
                </button>
                <span className="flex-1 text-center text-sm font-bold tabular-nums">
                  {targetCount}×
                </span>
                <button
                  type="button"
                  aria-label="Increase daily target count"
                  onClick={() => setTargetCount((c) => Math.min(99, c + 1))}
                  className="h-9 w-9 rounded-xl font-bold glass-elevated"
                >
                  +
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="habit-time-of-day" className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                Routine Time of Day
              </label>
              <select
                id="habit-time-of-day"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}
                className="theme-input h-12 w-full rounded-2xl px-3 text-sm font-medium"
                style={{ color: theme.textPrimary }}
              >
                <option value="anytime">Anytime</option>
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening</option>
              </select>
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Habit Accent Color
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_SWATCHES.map((sw, i) => {
                const active = accentColor === sw;
                return (
                  <button
                    type="button"
                    key={i}
                    aria-label={sw === null ? 'Use theme accent color' : `Accent color ${sw}`}
                    aria-pressed={active}
                    onClick={() => setAccentColor(sw)}
                    className="flex h-9 items-center justify-center rounded-xl px-2.5 text-xs font-semibold"
                    style={{
                      backgroundColor: sw ?? theme.primary,
                      color: contrastOn(sw ?? theme.primary),
                      outline: active ? `2px solid ${theme.textPrimary}` : 'none',
                      outlineOffset: '2px',
                    }}
                  >
                    {sw === null ? 'Theme' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focus Duration & Pause */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                Default Focus Minutes ({defaultFocusMinutes}m)
              </label>
              <input
                type="range"
                min={5}
                max={180}
                step={5}
                value={defaultFocusMinutes}
                onChange={(e) => setDefaultFocusMinutes(Number(e.target.value))}
                className="w-full"
                style={{ accentColor: theme.primary }}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                  Pause Habit Until (optional)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPausedUntilDate(addDays(effectiveToday, 3))}
                    className="text-[11px] font-semibold opacity-80 hover:opacity-100"
                    style={{ color: theme.textSecondary }}
                  >
                    +3d
                  </button>
                  <button
                    type="button"
                    onClick={() => setPausedUntilDate(addDays(effectiveToday, 7))}
                    className="text-[11px] font-semibold opacity-80 hover:opacity-100"
                    style={{ color: theme.textSecondary }}
                  >
                    +1w
                  </button>
                  {pausedUntilDate && (
                    <button
                      type="button"
                      onClick={() => setPausedUntilDate('')}
                      className="text-[11px] font-semibold underline"
                      style={{ color: theme.primary }}
                    >
                      Resume
                    </button>
                  )}
                </div>
              </div>
              <input
                type="date"
                min={effectiveToday}
                value={pausedUntilDate}
                onChange={(e) => setPausedUntilDate(e.target.value)}
                className="theme-input h-10 w-full rounded-xl px-3 text-xs font-medium"
                style={{ color: theme.textPrimary }}
              />
            </div>
          </div>

          {/* Per-habit reminder */}
          <div className="space-y-2 rounded-2xl p-3.5 glass-subtle">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                  Habit Reminder
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  {reminderEnabled && notifPermission === 'granted'
                    ? `Active daily notification at ${reminderTime}`
                    : notifPermission === 'denied'
                    ? 'Blocked in browser site settings'
                    : notifPermission === 'unsupported'
                    ? 'Notifications unavailable in this browser'
                    : `Schedule notification at ${reminderTime}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  aria-label="Habit reminder time"
                  value={reminderTime}
                  onChange={(e) => setReminderTime(e.target.value)}
                  className="theme-input rounded-xl px-2 py-1 text-xs"
                  style={{ color: theme.textPrimary }}
                />
                <input
                  type="checkbox"
                  aria-label="Enable habit reminder"
                  checked={reminderEnabled && notifPermission === 'granted'}
                  onChange={(e) => void handleReminderToggle(e.target.checked)}
                  className="h-5 w-5"
                  style={{ accentColor: theme.primary }}
                />
              </div>
            </div>
            {reminderEnabled && notifPermission !== 'granted' && !reminderNotice && (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Reminder is saved, but notifications will not fire until browser permission is granted.
              </p>
            )}
            {reminderNotice && (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                {reminderNotice}
              </p>
            )}
          </div>

          {/* Archive & Delete for existing */}
          {!isNew && tracker && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {onArchiveToggle && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    if (isSaving) return;
                    setSaveError(null);
                    setIsSaving(true);
                    try {
                      await onArchiveToggle(tracker);
                    } catch (err) {
                      setSaveError(
                        err instanceof Error ? err.message : 'Unable to update archive status.'
                      );
                      setIsSaving(false);
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
                  style={{ color: theme.textPrimary }}
                >
                  <Archive className="h-4 w-4" />
                  <span>{tracker.isArchived ? 'Restore Habit' : 'Archive Habit'}</span>
                </button>
              )}

              {onDelete && !confirmDelete && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 glass-subtle disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete Permanently</span>
                </button>
              )}

              {onDelete && confirmDelete && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] rounded-xl px-3 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
                    style={{ color: theme.textPrimary }}
                  >
                    Keep Habit
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      if (isSaving) return;
                      setSaveError(null);
                      setIsSaving(true);
                      try {
                        await onDelete(tracker);
                      } catch (err) {
                        setSaveError(
                          err instanceof Error ? err.message : 'Unable to delete habit.'
                        );
                        setIsSaving(false);
                      }
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {isSaving ? 'Deleting...' : 'Confirm Delete All Logs'}
                  </button>
                </div>
              )}
            </div>
          )}

          {saveError && (
            <p
              role="alert"
              className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
            >
              {saveError}
            </p>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-t px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <p className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
            {frequencyType === 'daily'
              ? 'Every day'
              : frequencyType === 'weekdays'
              ? 'Mon–Fri'
              : frequencyType === 'weekly_quota'
              ? `${weeklyTarget} day${weeklyTarget === 1 ? '' : 's'}/wk`
              : targetDays.join(', ')}{' '}
            · {type === 'bad' ? 'Avoidance' : `${targetCount}× target`} ·{' '}
            <span className="capitalize">{timeOfDay}</span>
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="min-h-[42px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
              style={{ color: theme.textPrimary }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="theme-cta min-h-[42px] rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : isNew ? 'Create Habit' : 'Save Changes'}
            </button>
          </div>
        </div>
      </MotionFormDialogPanel>
    </MotionBackdrop>
  );
};
