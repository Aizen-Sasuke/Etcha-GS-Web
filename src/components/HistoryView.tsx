import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Edit3, FileText, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { HabitEntry, MOOD_OPTIONS, PreferencesMap, Tracker } from '../types/etcha';
import { useTheme } from '../theme/ThemeProvider';
import { contrastOn, rgba } from '../theme/contrast';
import {
  addDays,
  formatDisplayDate,
  getEffectiveTodayDate,
  parseMoodFromNotes,
} from '../utils/habits';
import {
  cancelDeleteTarget,
  confirmDeleteTarget,
  failConfirmDelete,
  initialDeleteState,
  requestDeleteTarget,
  startConfirmDelete,
} from '../utils/deleteConfirmation';
import { useDialogFocus } from '../utils/a11y';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../utils/motion';
import { MotionBackdrop, MotionDialogPanel } from './MotionPrimitives';

const HISTORY_PAGE_SIZE = 60;

interface HistoryViewProps {
  trackers: Tracker[];
  entries: HabitEntry[];
  prefs: PreferencesMap;
  onEditEntry: (tracker: Tracker, dateString: string) => void;
  onDeleteEntry: (entry: HabitEntry) => Promise<void> | void;
  onOpenAddPastLog: () => void;
}

type RangeFilter = 'all' | 'month' | '30d' | 'year';

export const HistoryView: React.FC<HistoryViewProps> = React.memo(({
  trackers,
  entries,
  prefs,
  onEditEntry,
  onDeleteEntry,
  onOpenAddPastLog,
}) => {
  const { theme, accentSafe, onPrimary, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const deleteDialogRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [range, setRange] = useState<RangeFilter>('all');
  const [notesOnly, setNotesOnly] = useState(false);
  const [moodFilter, setMoodFilter] = useState<string | null>(null);
  const [habitFilter, setHabitFilter] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);
  const [deleteState, setDeleteState] = useState(() =>
    initialDeleteState<HabitEntry>()
  );
  useDialogFocus(deleteDialogRef, Boolean(deleteState.pendingTarget));

  useEffect(() => {
    setVisibleCount(HISTORY_PAGE_SIZE);
  }, [search, range, notesOnly, moodFilter, habitFilter]);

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

  const rollover = parseInt(prefs.day_rollover_hour || '0', 10) || 0;
  const todayStr = getEffectiveTodayDate(rollover);
  const monthPrefix = todayStr.slice(0, 7);
  const yearPrefix = todayStr.slice(0, 4);
  const cutoff30 = addDays(todayStr, -29);

  const trackerMap = useMemo(
    () => new Map(trackers.map((t) => [t.id, t])),
    [trackers]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched: Array<{ entry: HabitEntry; mood: string | null; text: string }> = [];

    for (const e of entries) {
      const hasNotesText = Boolean(e.notes && e.notes.trim().length > 0);
      if (e.count <= 0 && !hasNotesText) continue;
      if (habitFilter !== 'all' && e.trackerId !== habitFilter) continue;
      if (range === 'month' && !e.dateString.startsWith(monthPrefix)) continue;
      if (range === 'year' && !e.dateString.startsWith(yearPrefix)) continue;
      if (range === '30d' && e.dateString < cutoff30) continue;

      const { mood, text } = parseMoodFromNotes(e.notes);
      const trimmedText = text.trim();
      if (notesOnly && trimmedText.length === 0) continue;
      if (moodFilter && mood !== moodFilter) continue;

      if (q) {
        const tTitle = trackerMap.get(e.trackerId)?.title.toLowerCase() ?? '';
        const hit =
          e.dateString.toLowerCase().includes(q) ||
          text.toLowerCase().includes(q) ||
          tTitle.includes(q);
        if (!hit) continue;
      }

      matched.push({ entry: e, mood, text });
    }

    matched.sort((a, b) =>
      b.entry.dateString !== a.entry.dateString
        ? b.entry.dateString.localeCompare(a.entry.dateString)
        : b.entry.timestamp - a.entry.timestamp
    );
    return matched;
  }, [
    entries,
    habitFilter,
    range,
    monthPrefix,
    yearPrefix,
    cutoff30,
    notesOnly,
    moodFilter,
    search,
    trackerMap,
  ]);

  const summary = useMemo(() => {
    let totalCount = 0;
    const days = new Set<string>();
    let withNotes = 0;
    for (const item of filteredEntries) {
      totalCount += item.entry.count;
      days.add(item.entry.dateString);
      if (item.text.trim().length > 0) withNotes++;
    }
    return { totalCount, activeDays: days.size, withNotes };
  }, [filteredEntries]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );
  const remainingCount = Math.max(0, filteredEntries.length - visibleEntries.length);

  const hasActiveFilters =
    search.trim().length > 0 ||
    range !== 'all' ||
    notesOnly ||
    moodFilter !== null ||
    habitFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setRange('all');
    setNotesOnly(false);
    setMoodFilter(null);
    setHabitFilter('all');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
            History & Logs
          </h1>
          <p className="text-xs" style={{ color: theme.textSecondary }}>
            Search reflections, filter by mood, and manage past check-ins
          </p>
        </div>

        <motion.button
          whileHover={{ scale: 1.03, y: -1 }}
          whileTap={{ scale: 0.94 }}
          onClick={onOpenAddPastLog}
          className="theme-cta inline-flex min-h-[42px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold shadow-sm"
        >
          <Plus className="h-4 w-4" />
          <span>Add Past Log</span>
        </motion.button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Filters Sidebar */}
        <section className="min-w-0 rounded-3xl p-4 glass-card space-y-4 lg:sticky lg:top-6 lg:col-span-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: theme.textSecondary }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search history logs"
              placeholder="Search notes, YYYY-MM-DD, or habit..."
              className="theme-input min-h-[42px] w-full rounded-2xl pl-10 pr-10 text-sm"
              style={{ color: theme.textPrimary }}
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl glass-subtle"
                style={{ color: theme.textSecondary }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={habitFilter}
            onChange={(e) => setHabitFilter(e.target.value)}
            aria-label="Filter by habit"
            className="theme-input min-h-[42px] w-full rounded-2xl px-3.5 text-xs font-semibold"
            style={{ color: theme.textPrimary }}
          >
            <option value="all">All Habits</option>
            {trackers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.icon} {t.title}
              </option>
            ))}
          </select>

          {/* Range chips */}
          <div
            className="grid grid-cols-2 gap-1 rounded-xl p-1 glass-subtle"
            role="group"
            aria-label="Filter by date range"
          >
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'month', label: 'This Month' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'year', label: 'This Year' },
              ] as { id: RangeFilter; label: string }[]
            ).map((r) => {
              const active = range === r.id;
              return (
                <button
                  key={r.id}
                  aria-pressed={active}
                  onClick={() => setRange(r.id)}
                  className="relative min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap"
                  style={{
                    color: active ? onPrimary : theme.textSecondary,
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId={prefersReduced ? undefined : 'history_range_pill'}
                      transition={timings.microSpring}
                      className="absolute inset-0 rounded-lg"
                      style={{ backgroundColor: theme.primary }}
                    />
                  )}
                  <span className="relative z-10">{r.label}</span>
                </button>
              );
            })}
          </div>

          {/* Notes Only + Mood Chips */}
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter by notes and mood"
          >
            <motion.button
              aria-pressed={notesOnly}
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => setNotesOnly((v) => !v)}
              className="theme-chip inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: notesOnly
                  ? rgba(theme.primary, 0.18)
                  : rgba(theme.border, 0.06),
                color: notesOnly ? accentSafe : theme.textSecondary,
                border: `1px solid ${
                  notesOnly ? theme.primary : rgba(theme.border, 0.14)
                }`,
              }}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Notes Only</span>
            </motion.button>

            {MOOD_OPTIONS.map((m) => {
              const active = moodFilter === m.emoji;
              return (
                <motion.button
                  key={m.emoji}
                  aria-pressed={active}
                  aria-label={`Filter by ${m.label} mood`}
                  whileHover={{ scale: 1.08 }}
                  whileTap={{ scale: 0.88 }}
                  onClick={() =>
                    setMoodFilter((prev) => (prev === m.emoji ? null : m.emoji))
                  }
                  title={m.label}
                  className="theme-chip flex min-h-[34px] min-w-[34px] items-center justify-center rounded-xl px-2 text-sm"
                  style={{
                    backgroundColor: active
                      ? rgba(theme.primary, 0.2)
                      : rgba(theme.border, 0.06),
                    border: `1px solid ${
                      active ? theme.primary : rgba(theme.border, 0.14)
                    }`,
                  }}
                >
                  {m.emoji}
                </motion.button>
              );
            })}
          </div>

          {/* Live Filtered Summary */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-2xl p-2.5 text-center glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Count
              </p>
              <p className="text-base font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                {summary.totalCount}
              </p>
            </div>
            <div className="rounded-2xl p-2.5 text-center glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Days
              </p>
              <p className="text-base font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                {summary.activeDays}
              </p>
            </div>
            <div className="rounded-2xl p-2.5 text-center glass-subtle">
              <p className="text-[11px]" style={{ color: theme.textSecondary }}>
                Notes
              </p>
              <p className="text-base font-bold tabular-nums" style={{ color: theme.textPrimary }}>
                {summary.withNotes}
              </p>
            </div>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold glass-subtle"
              style={{ color: accentSafe }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </section>

        {/* Log Cards Feed */}
        <div className="min-w-0 lg:col-span-8">
          {filteredEntries.length === 0 ? (
            <div className="rounded-3xl p-10 text-center glass-card space-y-3">
              {entries.length === 0 ? (
                <>
                  <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    No Check-Ins Logged Yet
                  </p>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    Check in on Today or add a past log to build your searchable history.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAddPastLog}
                    className="theme-cta inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Past Log</span>
                  </button>
                </>
              ) : (
                <>
                  <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    No Matching Logs
                  </p>
                  <p className="text-xs" style={{ color: theme.textSecondary }}>
                    No log entries match your current search or filters.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle"
                      style={{ color: accentSafe }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Clear All Filters</span>
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleEntries.map(({ entry, mood, text }) => {
                const tracker = trackerMap.get(entry.trackerId);
                const tAccent = tracker?.accentColor || theme.primary;
                return (
                  <div
                    key={`${entry.trackerId}_${entry.dateString}_${entry.id ?? ''}`}
                    className="flex items-start justify-between gap-3 rounded-3xl p-4 glass-card"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-lg"
                        style={{ backgroundColor: rgba(tAccent, 0.14) }}
                      >
                        {tracker?.icon ?? '✨'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                            {tracker?.title ?? entry.trackerId}
                          </span>
                          <span className="text-xs" style={{ color: theme.textSecondary }}>
                            {formatDisplayDate(entry.dateString)}
                          </span>
                          {mood && <span className="text-sm">{mood}</span>}
                        </div>
                        <p
                          className="mt-0.5 text-xs font-semibold tabular-nums"
                          style={{
                            color:
                              tracker?.type === 'bad' && entry.count > 0
                                ? theme.isDark
                                  ? '#F87171'
                                  : '#B91C1C'
                                : accentSafe,
                          }}
                        >
                          {tracker?.type === 'bad'
                            ? entry.count > 0
                              ? `Relapse: ${entry.count}×`
                              : 'Clean day (0 relapses)'
                            : `Count: ${entry.count}${tracker ? ` / ${tracker.targetCount}` : ''}`}
                        </p>
                        {text.trim() && (
                          <p
                            className="mt-1.5 text-sm leading-relaxed"
                            style={{ color: theme.textPrimary }}
                          >
                            {text}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {tracker && (
                        <button
                          type="button"
                          onClick={() => onEditEntry(tracker, entry.dateString)}
                          aria-label={`Edit ${tracker.title} log for ${entry.dateString}`}
                          className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle transition-transform duration-150 hover:scale-105 active:scale-90 motion-reduce:transition-none motion-reduce:transform-none"
                          style={{ color: theme.textPrimary }}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteState((s) => requestDeleteTarget(s, entry))
                        }
                        aria-label={`Delete ${tracker?.title ?? entry.trackerId} log for ${entry.dateString}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle text-red-700 dark:text-red-400 transition-transform duration-150 hover:scale-105 active:scale-90 motion-reduce:transition-none motion-reduce:transform-none"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {remainingCount > 0 && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + HISTORY_PAGE_SIZE)}
                    className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle"
                    style={{ color: theme.textPrimary }}
                  >
                    Show {Math.min(HISTORY_PAGE_SIZE, remainingCount)} more ({remainingCount} remaining)
                  </button>
                  {remainingCount > HISTORY_PAGE_SIZE && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount(filteredEntries.length)}
                      className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-medium glass-subtle"
                      style={{ color: theme.textSecondary }}
                    >
                      Show all ({filteredEntries.length})
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Dialog for History Entry Deletion */}
      <AnimatePresence>
        {deleteState.pendingTarget && (() => {
          const target = deleteState.pendingTarget;
          const targetTracker = trackerMap.get(target.trackerId);
          const { text: targetText } = parseMoodFromNotes(target.notes);
          return (
            <MotionBackdrop
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
              onClick={() => {
                if (!deleteState.isDeleting) {
                  setDeleteState((s) => cancelDeleteTarget(s));
                }
              }}
            >
              <MotionDialogPanel
                panelRef={deleteDialogRef}
                role="alertdialog"
                ariaLabelledBy="history-delete-dialog-title"
                className="w-full max-w-md rounded-3xl p-5 glass-modal space-y-4"
              >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/15 text-red-700 dark:text-red-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h2
                    id="history-delete-dialog-title"
                    className="text-base font-bold"
                    style={{ color: theme.textPrimary }}
                  >
                    Delete Log Entry?
                  </h2>
                  <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                    This will permanently delete the logged count and any reflection note for this date. This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl p-3.5 glass-subtle space-y-1">
                <p className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                  {targetTracker?.icon ?? '✨'} {targetTracker?.title ?? target.trackerId}
                </p>
                <p className="text-xs" style={{ color: theme.textSecondary }}>
                  {formatDisplayDate(target.dateString)} ·{' '}
                  {targetTracker?.type === 'bad'
                    ? target.count > 0
                      ? `Relapses: ${target.count}`
                      : 'Clean day'
                    : `Count: ${target.count}`}
                </p>
                {targetText.trim() && (
                  <p
                    className="line-clamp-2 text-xs italic"
                    style={{ color: theme.textSecondary }}
                  >
                    “{targetText.trim()}”
                  </p>
                )}
              </div>

              {deleteState.error && (
                <p
                  role="alert"
                  className="rounded-xl bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400"
                >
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
                    const res = await confirmDeleteTarget(target, async (entryToDelete) => {
                      await onDeleteEntry(entryToDelete);
                    });
                    if (res.deleted) {
                      setDeleteState(initialDeleteState());
                    } else if (res.error) {
                      setDeleteState((s) => failConfirmDelete(s, res.error!));
                    }
                  }}
                  className="min-h-[40px] rounded-2xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {deleteState.isDeleting ? 'Deleting...' : 'Delete Log Permanently'}
                </button>
              </div>
            </MotionDialogPanel>
          </MotionBackdrop>
        );
      })()}
      </AnimatePresence>
    </div>
  );
});
