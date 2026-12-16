import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArchiveRestore, Plane, Plus, Trash2, X } from 'lucide-react';
import { MOOD_OPTIONS, PreferencesMap, Tracker } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import { formatNotesWithMood, getEffectiveTodayDate } from '../../utils/habits';
import { useDialogFocus } from '../../utils/a11y';
import {
  cancelDeleteTarget,
  confirmDeleteTarget,
  failConfirmDelete,
  initialDeleteState,
  requestDeleteTarget,
  startConfirmDelete,
} from '../../utils/deleteConfirmation';

/* 1. Archived Habits Modal */
export const ArchivedHabitsModal: React.FC<{
  archivedTrackers: Tracker[];
  onRestore: (tracker: Tracker) => void;
  onDelete: (tracker: Tracker) => Promise<void> | void;
  onClose: () => void;
}> = ({ archivedTrackers, onRestore, onDelete, onClose }) => {
  const { theme, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const alertDialogRef = useRef<HTMLDivElement>(null);
  const [deleteState, setDeleteState] = useState(() =>
    initialDeleteState<Tracker>()
  );
  useDialogFocus(dialogRef, true);
  useDialogFocus(alertDialogRef, Boolean(deleteState.pendingTarget));

  useEffect(() => {
    if (!deleteState.pendingTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleteState.isDeleting) {
        e.stopPropagation();
        setDeleteState((s) => cancelDeleteTarget(s));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [deleteState.isDeleting, deleteState.pendingTarget]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="archived-habits-title"
        tabIndex={-1}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl glass-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <h2
            id="archived-habits-title"
            className="text-lg font-bold"
            style={{ color: theme.textPrimary }}
          >
            Archived Habits
          </h2>
          <button
            onClick={onClose}
            aria-label="Close Archived Habits"
            className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {archivedTrackers.length === 0 ? (
            <p className="py-6 text-center text-sm" style={{ color: theme.textSecondary }}>
              No archived habits.
            </p>
          ) : (
            archivedTrackers.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-2xl p-3.5 glass-subtle"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xl">{t.icon}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold" style={{ color: theme.textPrimary }}>
                      {t.title}
                    </p>
                    <p className="text-xs capitalize" style={{ color: theme.textSecondary }}>
                      {t.frequencyType.replace('_', ' ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onRestore(t)}
                    title="Restore"
                    className="flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold glass-elevated"
                    style={{ color: accentSafe }}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    onClick={() => setDeleteState((s) => requestDeleteTarget(s, t))}
                    aria-label={`Delete ${t.title} permanently`}
                    title="Delete permanently"
                    className="flex h-9 w-9 items-center justify-center rounded-xl glass-elevated text-red-700 dark:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {deleteState.pendingTarget && (() => {
          const target = deleteState.pendingTarget;
          return (
            <div
              className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
              onClick={() => {
                if (!deleteState.isDeleting) {
                  setDeleteState((s) => cancelDeleteTarget(s));
                }
              }}
            >
              <div
                ref={alertDialogRef}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="archived-delete-dialog-title"
                tabIndex={-1}
                className="w-full max-w-md rounded-3xl p-5 glass-modal space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/15 text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h3
                      id="archived-delete-dialog-title"
                      className="text-base font-bold"
                      style={{ color: theme.textPrimary }}
                    >
                      Permanently Delete Habit?
                    </h3>
                    <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                      Deleting this archived habit will permanently erase the habit and all of its historical check-ins, streak records, mood tags, and journal notes. This action cannot be undone.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-2xl p-3.5 glass-subtle">
                  <span className="text-xl">{target.icon}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold" style={{ color: theme.textPrimary }}>
                      {target.title}
                    </p>
                    <p className="text-xs capitalize" style={{ color: theme.textSecondary }}>
                      {target.frequencyType.replace('_', ' ')}
                    </p>
                  </div>
                </div>

                {deleteState.error && (
                  <p className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400">
                    {deleteState.error}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deleteState.isDeleting}
                    onClick={() => setDeleteState((s) => cancelDeleteTarget(s))}
                    className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
                    style={{ color: theme.textPrimary }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleteState.isDeleting}
                    onClick={async () => {
                      setDeleteState((s) => startConfirmDelete(s));
                      const res = await confirmDeleteTarget(target, async (trackerToDelete) => {
                        await onDelete(trackerToDelete);
                      });
                      if (res.deleted) {
                        setDeleteState(initialDeleteState());
                      } else if (res.error) {
                        setDeleteState((s) => failConfirmDelete(s, res.error!));
                      }
                    }}
                    className="min-h-[40px] rounded-2xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {deleteState.isDeleting ? 'Deleting...' : 'Delete Habit & History'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};

/* 2. Vacation Mode Modal */
export const VacationModeModal: React.FC<{
  prefs: PreferencesMap;
  onSave: (enabled: boolean, start: string, end: string) => Promise<void> | void;
  onClose: () => void;
}> = ({ prefs, onSave, onClose }) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const today = getEffectiveTodayDate(0);
  const [enabled, setEnabled] = useState(prefs.vacation_enabled === 'true');
  const [startDate, setStartDate] = useState(prefs.vacation_start_date || today);
  const [endDate, setEndDate] = useState(prefs.vacation_end_date || today);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useDialogFocus(dialogRef, true);

  const handleSave = async () => {
    if (isSaving) return;
    if (enabled && (!startDate || !endDate || startDate > endDate)) {
      setSaveError('End date must be on or after start date.');
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSave(enabled, startDate, endDate);
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save Vacation Mode settings.'
      );
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vacation-modal-title"
        tabIndex={-1}
        className="w-full max-w-md rounded-3xl p-5 glass-modal space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Plane className="h-5 w-5" style={{ color: accentSafe }} />
            <h2
              id="vacation-modal-title"
              className="text-lg font-bold"
              style={{ color: theme.textPrimary }}
            >
              Vacation Mode
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Vacation Mode"
            className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
          While Vacation Mode is active across these dates, missed days will not break any active habit streaks.
        </p>

        <label className="flex items-center justify-between rounded-2xl p-3.5 glass-subtle">
          <span className="text-sm font-semibold" style={{ color: theme.textPrimary }}>
            Enable Vacation Protection
          </span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-5 w-5"
            style={{ accentColor: theme.primary }}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="vacation-start-date"
              className="text-xs font-semibold"
              style={{ color: theme.textSecondary }}
            >
              Start Date
            </label>
            <input
              id="vacation-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-10 w-full rounded-xl px-3 text-xs font-medium glass-subtle"
              style={{ color: theme.textPrimary }}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="vacation-end-date"
              className="text-xs font-semibold"
              style={{ color: theme.textSecondary }}
            >
              End Date
            </label>
            <input
              id="vacation-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-10 w-full rounded-xl px-3 text-xs font-medium glass-subtle"
              style={{ color: theme.textPrimary }}
            />
          </div>
        </div>

        {saveError && (
          <p
            role="alert"
            className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400"
          >
            {saveError}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="min-h-[40px] rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            style={{ backgroundColor: theme.primary, color: onPrimary }}
          >
            {isSaving ? 'Saving...' : 'Save Vacation'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* 3. Add Past Log Modal */
export const PastLogModal: React.FC<{
  trackers: Tracker[];
  defaultTrackerId: string;
  onSaveLog: (
    trackerId: string,
    dateString: string,
    count: number,
    notes: string | null
  ) => Promise<void> | void;
  onClose: () => void;
}> = ({ trackers, defaultTrackerId, onSaveLog, onClose }) => {
  const { theme, onPrimary } = useTheme();
  const dialogRef = useRef<HTMLFormElement>(null);
  const today = getEffectiveTodayDate(0);
  const [trackerId, setTrackerId] = useState(
    defaultTrackerId || trackers[0]?.id || ''
  );
  const [dateString, setDateString] = useState(today);
  const [count, setCount] = useState(1);
  const [mood, setMood] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useDialogFocus(dialogRef, true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackerId || !dateString || isSaving) return;
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSaveLog(trackerId, dateString, count, formatNotesWithMood(mood, text));
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save past log.'
      );
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="past-log-modal-title"
        tabIndex={-1}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl p-5 glass-modal space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2
            id="past-log-modal-title"
            className="text-lg font-bold"
            style={{ color: theme.textPrimary }}
          >
            Add Past Log
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Past Log"
            className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="past-log-habit"
            className="text-xs font-semibold"
            style={{ color: theme.textSecondary }}
          >
            Habit
          </label>
          <select
            id="past-log-habit"
            value={trackerId}
            onChange={(e) => setTrackerId(e.target.value)}
            className="h-11 w-full rounded-2xl px-3.5 text-sm font-semibold glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            {trackers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.icon} {t.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="past-log-date"
              className="text-xs font-semibold"
              style={{ color: theme.textSecondary }}
            >
              Date
            </label>
            <input
              id="past-log-date"
              type="date"
              max={today}
              value={dateString}
              onChange={(e) => setDateString(e.target.value)}
              className="h-11 w-full rounded-2xl px-3 text-xs font-semibold glass-subtle"
              style={{ color: theme.textPrimary }}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="past-log-count"
              className="text-xs font-semibold"
              style={{ color: theme.textSecondary }}
            >
              Count
            </label>
            <input
              id="past-log-count"
              type="number"
              min={1}
              max={99}
              value={count}
              onChange={(e) => setCount(Math.max(1, Number(e.target.value)))}
              className="h-11 w-full rounded-2xl px-3 text-sm font-bold tabular-nums glass-subtle"
              style={{ color: theme.textPrimary }}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mood tag">
          {MOOD_OPTIONS.map((m) => (
            <button
              type="button"
              key={m.emoji}
              aria-pressed={mood === m.emoji}
              onClick={() => setMood((prev) => (prev === m.emoji ? null : m.emoji))}
              className="flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold"
              style={{
                backgroundColor:
                  mood === m.emoji
                    ? rgba(theme.primary, 0.2)
                    : rgba(theme.border, 0.06),
                border: `1px solid ${
                  mood === m.emoji ? theme.primary : rgba(theme.border, 0.14)
                }`,
              }}
            >
              <span>{m.emoji}</span>
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Reflection note"
          placeholder="Optional reflection note..."
          className="w-full rounded-2xl p-3 text-sm glass-subtle"
          style={{ color: theme.textPrimary }}
        />

        {saveError && (
          <p
            role="alert"
            className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400"
          >
            {saveError}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            style={{ backgroundColor: theme.primary, color: onPrimary }}
          >
            <Plus className="h-4 w-4" />
            <span>{isSaving ? 'Saving...' : 'Save Log'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
