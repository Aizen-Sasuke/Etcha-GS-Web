import React, { useRef, useState } from 'react';
import {
  Check,
  Database,
  Flame,
  Plus,
  Sparkles,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import {
  OnboardingMode,
  OnboardingSelection,
  STARTER_HABIT_TEMPLATES,
} from '../../utils/onboarding';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';

interface OnboardingModalProps {
  isReviewMode?: boolean;
  existingTrackerIds: string[];
  onComplete: (selection: OnboardingSelection) => Promise<void>;
  onOpenBackupImport: () => void;
  onDismissReview?: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isReviewMode = false,
  existingTrackerIds,
  onComplete,
  onOpenBackupImport,
  onDismissReview,
}) => {
  const { theme, accentSafe, onPrimary } = useTheme();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, true);

  const [mode, setMode] = useState<OnboardingMode>(
    isReviewMode ? 'starters' : 'clean'
  );
  const [selectedStarters, setSelectedStarters] = useState<string[]>([
    'starter_walk',
    'water',
    'reading',
  ]);
  const [createFirstAfterClean, setCreateFirstAfterClean] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existingSet = new Set(existingTrackerIds);

  const toggleStarter = (id: string) => {
    setSelectedStarters((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item) => item !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleContinue = async (chosenMode?: OnboardingMode) => {
    if (isSubmitting) return;
    const effectiveMode = chosenMode ?? mode;
    setError(null);
    setIsSubmitting(true);
    try {
      await onComplete({
        mode: effectiveMode,
        starterIds: effectiveMode === 'starters' ? selectedStarters : undefined,
        createFirstHabitAfter:
          effectiveMode === 'clean' && !isReviewMode && createFirstAfterClean,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to finish onboarding setup.'
      );
      setIsSubmitting(false);
    }
  };

  return (
    <MotionBackdrop
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 backdrop-blur-sm"
      onClick={isReviewMode ? onDismissReview : undefined}
    >
      <MotionDialogPanel
        panelRef={dialogRef}
        ariaLabelledBy="onboarding-dialog-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl glass-modal"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl font-bold text-lg"
              style={{ backgroundColor: theme.primary, color: onPrimary }}
              aria-hidden="true"
            >
              E
            </div>
            <div>
              <h2
                id="onboarding-dialog-title"
                className="text-lg font-bold"
                style={{ color: theme.textPrimary }}
              >
                {isReviewMode ? 'Getting Started with Etcha' : 'Welcome to Etcha'}
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Local-first habit studio — private by default, ready offline
              </p>
            </div>
          </div>

          {isReviewMode && onDismissReview && (
            <button
              type="button"
              onClick={onDismissReview}
              aria-label="Close Getting Started"
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
              style={{ color: theme.textPrimary }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Core Workflow Highlights */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-2xl p-3.5 glass-subtle space-y-1">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                <h3 className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                  Flexible Streaks
                </h3>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                Track daily, weekdays, custom days, weekly quotas, or quit habits — pause dates never break streaks.
              </p>
            </div>

            <div className="rounded-2xl p-3.5 glass-subtle space-y-1">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                <h3 className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                  Timer &amp; Reflections
                </h3>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                Pomodoro &amp; countdown focus auto-log completions; mood tags &amp; notes stay separate from counts.
              </p>
            </div>

            <div className="rounded-2xl p-3.5 glass-subtle space-y-1">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 shrink-0" style={{ color: accentSafe }} />
                <h3 className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                  Your Data Stays Yours
                </h3>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                Saved locally in IndexedDB with JSON/CSV backups, browser restore points, and optional cloud sync.
              </p>
            </div>
          </div>

          {/* Starting Path Selection */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              {isReviewMode ? 'Add Templates or Explore Sample' : 'Choose Your Starting Point'}
            </h3>

            <div className="grid grid-cols-1 gap-2.5">
              {/* Option 1: Clean Start */}
              {!isReviewMode && (
                <button
                  type="button"
                  aria-pressed={mode === 'clean'}
                  onClick={() => setMode('clean')}
                  className="flex items-start justify-between gap-3 rounded-2xl p-4 text-left transition-colors"
                  style={{
                    backgroundColor:
                      mode === 'clean'
                        ? rgba(theme.primary, 0.14)
                        : rgba(theme.border, 0.05),
                    border: `1.5px solid ${
                      mode === 'clean' ? theme.primary : rgba(theme.border, 0.16)
                    }`,
                  }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Plus className="h-4 w-4" style={{ color: accentSafe }} />
                      <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                        Clean Start (Empty Workspace)
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                      Zero demo habits or synthetic history. Build your exact routine from scratch.
                    </p>
                  </div>
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                    style={{
                      backgroundColor:
                        mode === 'clean' ? theme.primary : rgba(theme.border, 0.16),
                      color: mode === 'clean' ? onPrimary : 'transparent',
                    }}
                    aria-hidden="true"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </button>
              )}

              {/* Option 2: Starter Habits (No synthetic logs) */}
              <div
                className="rounded-2xl p-4 space-y-3"
                style={{
                  backgroundColor:
                    mode === 'starters'
                      ? rgba(theme.primary, 0.14)
                      : rgba(theme.border, 0.05),
                  border: `1.5px solid ${
                    mode === 'starters' ? theme.primary : rgba(theme.border, 0.16)
                  }`,
                }}
              >
                <button
                  type="button"
                  aria-pressed={mode === 'starters'}
                  onClick={() => setMode('starters')}
                  className="flex w-full items-start justify-between gap-3 text-left"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4" style={{ color: accentSafe }} />
                      <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                        {isReviewMode
                          ? 'Add Clean Starter Habits'
                          : 'Pick Starter Habits (Fresh Today)'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                      Creates clean habit templates starting today with zero pre-filled logs. Existing habits are never overwritten.
                    </p>
                  </div>
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                    style={{
                      backgroundColor:
                        mode === 'starters' ? theme.primary : rgba(theme.border, 0.16),
                      color: mode === 'starters' ? onPrimary : 'transparent',
                    }}
                    aria-hidden="true"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </button>

                {mode === 'starters' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                    {STARTER_HABIT_TEMPLATES.map((tpl) => {
                      const alreadyOwned = existingSet.has(tpl.id);
                      const checked = selectedStarters.includes(tpl.id);
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          disabled={alreadyOwned}
                          aria-pressed={checked}
                          onClick={() => toggleStarter(tpl.id)}
                          className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left glass-subtle disabled:opacity-50"
                          style={{
                            border: `1px solid ${
                              checked && !alreadyOwned
                                ? theme.primary
                                : rgba(theme.border, 0.14)
                            }`,
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="text-base">{tpl.icon}</span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold" style={{ color: theme.textPrimary }}>
                                {tpl.title}
                              </p>
                              <p className="truncate text-[11px]" style={{ color: theme.textSecondary }}>
                                {alreadyOwned ? 'Already in your workspace' : tpl.summary}
                              </p>
                            </div>
                          </div>
                          {checked && !alreadyOwned && (
                            <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentSafe }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Option 3: Explore 45-Day Sample */}
              <button
                type="button"
                aria-pressed={mode === 'sample'}
                onClick={() => setMode('sample')}
                className="flex items-start justify-between gap-3 rounded-2xl p-4 text-left transition-colors"
                style={{
                  backgroundColor:
                    mode === 'sample'
                      ? rgba(theme.primary, 0.14)
                      : rgba(theme.border, 0.05),
                  border: `1.5px solid ${
                    mode === 'sample' ? theme.primary : rgba(theme.border, 0.16)
                  }`,
                }}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true">🌱</span>
                    <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                      Explore with 45-Day Sample (Morning Walk)
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                    Preloads an isolated sample habit with 45 days of logs so you can preview Analytics &amp; Heatmaps. Clear it anytime without affecting your own habits.
                  </p>
                </div>
                <span
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                  style={{
                    backgroundColor:
                      mode === 'sample' ? theme.primary : rgba(theme.border, 0.16),
                    color: mode === 'sample' ? onPrimary : 'transparent',
                  }}
                  aria-hidden="true"
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
          </div>

          {mode === 'clean' && !isReviewMode && (
            <label className="flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs glass-subtle">
              <input
                type="checkbox"
                checked={createFirstAfterClean}
                onChange={(e) => setCreateFirstAfterClean(e.target.checked)}
                className="h-4 w-4"
                style={{ accentColor: theme.primary }}
              />
              <span className="font-medium" style={{ color: theme.textPrimary }}>
                Open the &ldquo;New Habit&rdquo; creator right after finishing setup
              </span>
            </label>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
            >
              {error}
            </p>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-t px-5 py-4"
          style={{ borderColor: rgba(theme.border, 0.16) }}
        >
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onOpenBackupImport}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
            style={{ color: theme.textPrimary }}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Restore Existing Backup</span>
          </button>

          <div className="flex items-center gap-2">
            {isReviewMode && onDismissReview && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onDismissReview}
                className="min-h-[40px] rounded-2xl px-4 py-2 text-xs font-semibold glass-subtle disabled:opacity-50"
                style={{ color: theme.textPrimary }}
              >
                Close
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleContinue()}
              className="theme-cta min-h-[42px] rounded-2xl px-5 py-2 text-xs font-bold disabled:opacity-50"
            >
              {isSubmitting
                ? 'Setting up...'
                : mode === 'clean'
                ? createFirstAfterClean
                  ? 'Clean Start & Create Habit'
                  : 'Enter Clean Workspace'
                : mode === 'starters'
                ? 'Add Selected Starters'
                : 'Load Sample & Explore'}
            </button>
          </div>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
