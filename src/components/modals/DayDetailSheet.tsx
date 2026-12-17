import React, { useRef, useState } from 'react';
import { Minus, Plus, Snowflake, Trash2, X } from 'lucide-react';
import { HabitEntry, MOOD_OPTIONS, Tracker } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { contrastOn, rgba } from '../../theme/contrast';
import {
  formatDisplayDate,
  formatNotesWithMood,
  parseMoodFromNotes,
} from '../../utils/habits';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface DayDetailSheetProps {
  tracker: Tracker;
  dateString: string;
  entry: HabitEntry | null;
  isFrozen: boolean;
  vaultFreezes: number;
  onSave: (count: number, notes: string | null) => Promise<void> | void;
  onDelete: () => Promise<void> | void;
  onFreezeDate: (dateString: string) => Promise<void> | void;
  onOpenHabitSettings: () => void;
  onClose: () => void;
}

export const DayDetailSheet: React.FC<DayDetailSheetProps> = ({
  tracker,
  dateString,
  entry,
  isFrozen,
  vaultFreezes,
  onSave,
  onDelete,
  onFreezeDate,
  onOpenHabitSettings,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, true);
  const parsed = parseMoodFromNotes(entry?.notes);

  const [count, setCount] = useState(entry?.count ?? 0);
  const [mood, setMood] = useState<string | null>(parsed.mood);
  const [text, setText] = useState(parsed.text);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const tAccent = tracker.accentColor || theme.primary;

  const handleSave = async () => {
    if (isSaving || isDeleting) return;
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSave(count, formatNotesWithMood(mood, text));
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save entry to IndexedDB.'
      );
      setIsSaving(false);
    }
  };

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        variant="sheet"
        panelRef={dialogRef}
        ariaLabelledBy="day-detail-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:pb-5 glass-modal space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 items-center justify-center rounded-2xl text-2xl"
              style={{ backgroundColor: rgba(tAccent, 0.16) }}
              aria-hidden="true"
            >
              {tracker.icon}
            </span>
            <div>
              <h2 id="day-detail-title" className="text-base font-bold" style={{ color: theme.textPrimary }}>
                {tracker.title}
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {formatDisplayDate(dateString)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onOpenHabitSettings}
              className="rounded-xl px-2.5 py-1.5 text-xs font-semibold glass-subtle"
              style={{ color: accentSafe }}
            >
              Edit Habit
            </button>
            <button
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
              style={{ color: theme.textPrimary }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Counter */}
        <div className="rounded-2xl p-4 glass-subtle space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                {tracker.type === 'bad' ? 'Relapse Count' : 'Completion Count'}
              </p>
              <p className="text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                Target: {tracker.targetCount}×
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCount((c) => Math.max(0, c - 1))}
                aria-label="Decrement count"
                className="flex h-11 w-11 items-center justify-center rounded-xl glass-elevated"
                style={{ color: theme.textPrimary }}
              >
                <Minus className="h-4 w-4" />
              </button>
              <span
                className="min-w-[40px] text-center text-2xl font-bold tabular-nums"
                style={{ color: theme.textPrimary }}
              >
                {count}
              </span>
              <button
                type="button"
                onClick={() => setCount((c) => c + 1)}
                aria-label="Increment count"
                className="flex h-11 w-11 items-center justify-center rounded-xl"
                style={{ backgroundColor: tAccent, color: contrastOn(tAccent) }}
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {((tracker.type !== 'bad' && tracker.targetCount > 1 && count < tracker.targetCount) ||
            count > 0) && (
            <div className="flex items-center justify-end gap-2">
              {count > 0 && (
                <button
                  type="button"
                  onClick={() => setCount(0)}
                  className="min-h-[30px] rounded-xl px-2.5 py-1 text-[11px] font-semibold glass-elevated"
                  style={{ color: theme.textSecondary }}
                >
                  Clear (0)
                </button>
              )}
              {tracker.type !== 'bad' &&
                tracker.targetCount > 1 &&
                count < tracker.targetCount && (
                  <button
                    type="button"
                    onClick={() => setCount(tracker.targetCount)}
                    className="min-h-[30px] rounded-xl px-3 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: rgba(tAccent, 0.16),
                      color: accentSafe,
                    }}
                  >
                    Set Target ({tracker.targetCount}×)
                  </button>
                )}
            </div>
          )}
        </div>

        {/* Streak Freeze Option */}
        {!isFrozen && count === 0 && tracker.type !== 'bad' && (
          <div className="flex items-center justify-between rounded-2xl px-4 py-3 glass-subtle">
            <div className="flex items-center gap-2.5">
              <Snowflake className="h-4 w-4 text-sky-400" />
              <span className="text-xs font-medium" style={{ color: theme.textPrimary }}>
                Protect this date with a Streak Freeze ({vaultFreezes} left)
              </span>
            </div>
            <button
              disabled={vaultFreezes <= 0 || isSaving || isDeleting}
              onClick={async () => {
                setSaveError(null);
                setIsSaving(true);
                try {
                  await onFreezeDate(dateString);
                } catch (err) {
                  setSaveError(
                    err instanceof Error ? err.message : 'Unable to apply streak freeze.'
                  );
                } finally {
                  setIsSaving(false);
                }
              }}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
              style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}
            >
              Freeze Day
            </button>
          </div>
        )}

        {/* Mood Selector */}
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
            Mood Tag
          </p>
          <div className="flex flex-wrap gap-1.5">
            {MOOD_OPTIONS.map((m) => {
              const active = mood === m.emoji;
              return (
                <button
                  key={m.emoji}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMood((prev) => (prev === m.emoji ? null : m.emoji))}
                  className="theme-chip flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: active
                      ? rgba(tAccent, 0.2)
                      : rgba(theme.border, 0.06),
                    border: `1px solid ${active ? tAccent : rgba(theme.border, 0.14)}`,
                    color: theme.textPrimary,
                  }}
                >
                  <span>{m.emoji}</span>
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Notes */}
        <div className="space-y-1.5">
          <label htmlFor="day-detail-notes" className="block text-xs font-semibold" style={{ color: theme.textSecondary }}>
            Reflection Notes
          </label>
          <textarea
            id="day-detail-notes"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="How did this session feel?"
            className="theme-input w-full rounded-2xl p-3 text-sm"
            style={{ color: theme.textPrimary }}
          />
        </div>

        {saveError && (
          <p
            role="alert"
            className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
          >
            {saveError}
          </p>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {entry ? (
            !confirmDelete ? (
              <button
                type="button"
                disabled={isSaving || isDeleting}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 glass-subtle disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete Entry</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[40px] rounded-2xl px-3 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
                  style={{ color: theme.textPrimary }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    setSaveError(null);
                    setIsDeleting(true);
                    try {
                      await onDelete();
                      onClose();
                    } catch (err) {
                      setSaveError(
                        err instanceof Error ? err.message : 'Unable to delete entry.'
                      );
                      setIsDeleting(false);
                      setConfirmDelete(false);
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete Log'}
                </button>
              </div>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={isSaving || isDeleting}
              className="min-h-[42px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
              style={{ color: theme.textPrimary }}
            >
              Cancel
            </button>
            <button
              onClick={() => void handleSave()}
              disabled={isSaving || isDeleting}
              className="theme-cta min-h-[42px] rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Log'}
            </button>
          </div>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
