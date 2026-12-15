import React, { useState } from 'react';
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
  applyPauseUpdate,
  getEffectiveTodayDate,
  WEEKDAY_ORDER,
} from '../../utils/habits';

interface HabitEditorModalProps {
  tracker: Tracker | null; // null = create new
  todayStr?: string;
  onSave: (tracker: Tracker) => void;
  onArchiveToggle?: (tracker: Tracker) => void;
  onDelete?: (tracker: Tracker) => void;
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

  const toggleDay = (code: string) => {
    setTargetDays((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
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
      reminderTime,
      pausedUntilDate: pausePatch.pausedUntilDate,
      pausedFromDate: pausePatch.pausedFromDate,
      pausedRanges: pausePatch.pausedRanges,
      ...(tracker?.pausedDates ? { pausedDates: tracker.pausedDates } : {}),
      createdDate: tracker?.createdDate ?? effectiveToday,
      defaultFocusMinutes: Math.max(5, Math.min(180, defaultFocusMinutes)),
    };
    onSave(saved);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl glass-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
            {isNew ? 'New Habit' : 'Habit Settings'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Title & Icon */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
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
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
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
                  onClick={() => setTargetCount((c) => Math.min(99, c + 1))}
                  className="h-9 w-9 rounded-xl font-bold glass-elevated"
                >
                  +
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
                Routine Time of Day
              </label>
              <select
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
              <input
                type="date"
                value={pausedUntilDate}
                onChange={(e) => setPausedUntilDate(e.target.value)}
                className="theme-input h-10 w-full rounded-xl px-3 text-xs font-medium"
                style={{ color: theme.textPrimary }}
              />
            </div>
          </div>

          {/* Per-habit reminder */}
          <div className="flex items-center justify-between rounded-2xl p-3.5 glass-subtle">
            <div>
              <p className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
                Habit Reminder
              </p>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Schedule notification at {reminderTime}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="theme-input rounded-xl px-2 py-1 text-xs"
                style={{ color: theme.textPrimary }}
              />
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
                className="h-5 w-5"
                style={{ accentColor: theme.primary }}
              />
            </div>
          </div>

          {/* Archive & Delete for existing */}
          {!isNew && tracker && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {onArchiveToggle && (
                <button
                  type="button"
                  onClick={() => onArchiveToggle(tracker)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  <Archive className="h-4 w-4" />
                  <span>{tracker.isArchived ? 'Restore Habit' : 'Archive Habit'}</span>
                </button>
              )}

              {onDelete && !confirmDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-red-500 glass-subtle"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete Permanently</span>
                </button>
              )}

              {onDelete && confirmDelete && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] rounded-xl px-3 py-2 text-xs font-semibold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    Keep Habit
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(tracker)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white"
                  >
                    Confirm Delete All Logs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2.5 border-t px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="theme-cta min-h-[42px] rounded-2xl px-5 py-2 text-xs font-bold"
          >
            {isNew ? 'Create Habit' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};
