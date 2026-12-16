import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { HabitEntry, MOOD_OPTIONS, Tracker } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import {
  formatDisplayDate,
  formatNotesWithMood,
  parseMoodFromNotes,
} from '../../utils/habits';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface DailyJournalModalProps {
  tracker: Tracker;
  dateString: string;
  entries: HabitEntry[];
  onSaveJournal: (dateString: string, notes: string | null) => Promise<void> | void;
  onClose: () => void;
}

const REFLECTION_PROMPTS = [
  'What went well today?',
  "One small victory I'm proud of:",
  'An obstacle I overcame:',
  'What gave me energy today?',
];

export const DailyJournalModal: React.FC<DailyJournalModalProps> = ({
  tracker,
  dateString,
  entries,
  onSaveJournal,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe } = useTheme();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, true);

  const currentEntry = entries.find(
    (e) => e.trackerId === tracker.id && e.dateString === dateString
  );
  const parsed = parseMoodFromNotes(currentEntry?.notes);

  const [mood, setMood] = useState<string | null>(parsed.mood);
  const [text, setText] = useState(parsed.text);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const recentFeed = useMemo(() => {
    return entries
      .filter((e) => e.trackerId === tracker.id && e.notes && e.notes.trim())
      .sort((a, b) => b.dateString.localeCompare(a.dateString))
      .slice(0, 8);
  }, [entries, tracker.id]);

  const appendPrompt = (prompt: string) => {
    setText((prev) => (prev.trim() ? `${prev.trim()}\n\n${prompt} ` : `${prompt} `));
  };

  const handleSave = async () => {
    if (isSaving) return;
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSaveJournal(dateString, formatNotesWithMood(mood, text));
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save journal reflection.'
      );
      setIsSaving(false);
    }
  };

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="daily-journal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5" style={{ color: accentSafe }} />
            <div>
              <h2 id="daily-journal-title" className="text-lg font-bold" style={{ color: theme.textPrimary }}>
                Daily Journal · {tracker.icon} {tracker.title}
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                {formatDisplayDate(dateString)}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Daily Journal"
            className="flex h-10 w-10 items-center justify-center rounded-xl glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Mood Chips */}
          <div className="space-y-2">
            <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
              How did you feel?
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
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor: active
                        ? rgba(theme.primary, 0.2)
                        : rgba(theme.border, 0.06),
                      border: `1px solid ${
                        active ? theme.primary : rgba(theme.border, 0.14)
                      }`,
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

          {/* Reflection Prompt Chips */}
          <div className="space-y-2">
            <p className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Prompt Starters
            </p>
            <div className="flex flex-wrap gap-1.5">
              {REFLECTION_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => appendPrompt(p)}
                  className="rounded-xl px-3 py-1.5 text-xs font-medium glass-subtle"
                  style={{ color: theme.textPrimary }}
                >
                  + {p}
                </button>
              ))}
            </div>
          </div>

          {/* Rich Note Editor */}
          <textarea
            aria-label="Daily journal reflection"
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write your reflection for today..."
            className="w-full rounded-2xl p-4 text-sm leading-relaxed glass-subtle"
            style={{ color: theme.textPrimary }}
          />

          {/* Recent Reflections */}
          {recentFeed.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-bold" style={{ color: theme.textSecondary }}>
                Recent Reflections
              </p>
              <div className="space-y-2">
                {recentFeed.map((item) => {
                  const p = parseMoodFromNotes(item.notes);
                  return (
                    <div
                      key={`${item.dateString}_${item.id ?? ''}`}
                      className="rounded-2xl p-3.5 glass-subtle"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: theme.textSecondary }}>
                        <span>{formatDisplayDate(item.dateString)}</span>
                        {p.mood && <span>{p.mood}</span>}
                      </div>
                      {p.text.trim() && (
                        <p className="mt-1 text-sm" style={{ color: theme.textPrimary }}>
                          {p.text}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {saveError && (
          <div className="px-5 pb-3">
            <p
              role="alert"
              className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
            >
              {saveError}
            </p>
          </div>
        )}

        <div
          className="flex items-center justify-end gap-2.5 border-t px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <button
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[42px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
            style={{ color: theme.textPrimary }}
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="min-h-[42px] rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            style={{ backgroundColor: theme.primary, color: onPrimary }}
          >
            {isSaving ? 'Saving...' : 'Save Reflection'}
          </button>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
