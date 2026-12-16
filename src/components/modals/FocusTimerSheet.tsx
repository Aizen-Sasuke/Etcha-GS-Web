import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { FocusSessionState, Tracker } from '../../types/etcha';
import { useTheme } from '../../theme/ThemeProvider';
import { rgba } from '../../theme/contrast';
import { formatFocusDisplay } from '../../utils/focusTimer';
import { playFocusChime, triggerNotification } from '../../utils/celebrations';
import { useDialogFocus } from '../../utils/a11y';
import { MotionBackdrop, MotionDialogPanel } from '../MotionPrimitives';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { getMotionTimings } from '../../utils/motion';

interface FocusTimerSheetProps {
  trackers: Tracker[];
  activeTracker: Tracker | null;
  session: FocusSessionState;
  onUpdateSession: (next: FocusSessionState) => void;
  onCompleteSession: (
    trackerId: string,
    minutes: number,
    nextSession: FocusSessionState
  ) => Promise<void>;
  onClose: () => void;
}

export const FocusTimerSheet: React.FC<FocusTimerSheetProps> = ({
  trackers,
  activeTracker,
  session,
  onUpdateSession,
  onCompleteSession,
  onClose,
}) => {
  const { theme, onPrimary, accentSafe, refreshRate } = useTheme();
  const prefersReduced = usePrefersReducedMotion();
  const timings = getMotionTimings(refreshRate, prefersReduced);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(dialogRef, true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isLogging, setIsLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const activeHabits = trackers.filter((t) => !t.isArchived);
  const selectedHabit =
    activeHabits.find((t) => t.id === session.trackerId) ??
    activeTracker ??
    activeHabits[0] ??
    null;

  const totalSec = session.durationSeconds;
  const remainingSec =
    session.mode === 'stopwatch'
      ? session.elapsedSeconds
      : Math.max(0, totalSec - session.elapsedSeconds);

  const timeDisplay = formatFocusDisplay(remainingSec);

  const progressRatio =
    session.mode === 'stopwatch'
      ? (session.elapsedSeconds % 60) / 60
      : totalSec > 0
      ? Math.min(1, session.elapsedSeconds / totalSec)
      : 0;

  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progressRatio);

  const switchMode = (mode: FocusSessionState['mode']) => {
    setLogError(null);
    const defaultMin = selectedHabit?.defaultFocusMinutes ?? 25;
    const dur =
      mode === 'pomodoro'
        ? 25 * 60
        : mode === 'countdown'
        ? defaultMin * 60
        : 0;
    onUpdateSession({
      ...session,
      mode,
      phase: 'focus',
      isRunning: false,
      durationSeconds: dur,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
    });
  };

  const setCountdownMinutes = (m: number) => {
    setLogError(null);
    const clamped = Math.max(5, Math.min(180, m));
    onUpdateSession({
      ...session,
      mode: 'countdown',
      phase: 'focus',
      isRunning: false,
      durationSeconds: clamped * 60,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
    });
  };

  const toggleRun = () => {
    setLogError(null);
    onUpdateSession({
      ...session,
      trackerId: selectedHabit?.id ?? session.trackerId,
      isRunning: !session.isRunning,
      lastTickAt: Date.now(),
    });
  };

  const resetTimer = () => {
    setLogError(null);
    const dur =
      session.mode === 'pomodoro'
        ? session.phase === 'break'
          ? 5 * 60
          : 25 * 60
        : session.mode === 'countdown'
        ? session.durationSeconds || (selectedHabit?.defaultFocusMinutes ?? 25) * 60
        : 0;
    onUpdateSession({
      ...session,
      isRunning: false,
      durationSeconds: dur,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
    });
  };

  const finishAndLog = async () => {
    if (!selectedHabit || isLogging) return;
    setLogError(null);
    setIsLogging(true);
    const loggedMins = Math.max(1, Math.round(session.elapsedSeconds / 60));
    const nextSession: FocusSessionState = {
      ...session,
      trackerId: selectedHabit.id,
      isRunning: false,
      elapsedSeconds: 0,
      completedCycles: session.completedCycles + 1,
      lastTickAt: Date.now(),
    };
    try {
      await onCompleteSession(selectedHabit.id, loggedMins, nextSession);
      if (soundEnabled) playFocusChime();
      triggerNotification(
        'Focus Complete!',
        `Logged ${selectedHabit.icon} ${selectedHabit.title} (${loggedMins}m).`,
        `etcha-focus-${Date.now()}`
      );
    } catch (err) {
      setLogError(
        err instanceof Error ? err.message : 'Unable to log completed focus session.'
      );
    } finally {
      setIsLogging(false);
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
        ariaLabelledBy="focus-timer-title"
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:pb-5 glass-modal space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h2 id="focus-timer-title" className="text-lg font-bold" style={{ color: theme.textPrimary }}>
              Focus Timer
            </h2>
            <p className="text-xs" style={{ color: theme.textSecondary }}>
              Auto-logs habit completion when a focus phase ends
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setSoundEnabled((s) => !s)}
              aria-label="Toggle chime"
              aria-pressed={soundEnabled}
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
              style={{ color: theme.textPrimary }}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </button>
            <button
              onClick={onClose}
              aria-label="Close Focus Timer"
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-subtle"
              style={{ color: theme.textPrimary }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Habit Selector */}
        {activeHabits.length > 0 && (
          <select
            value={selectedHabit?.id ?? ''}
            onChange={(e) =>
              onUpdateSession({ ...session, trackerId: e.target.value })
            }
            aria-label="Select habit for focus"
            className="h-11 w-full rounded-2xl px-3.5 text-sm font-semibold glass-subtle"
            style={{ color: theme.textPrimary }}
          >
            {activeHabits.map((h) => (
              <option key={h.id} value={h.id}>
                {h.icon} {h.title}
              </option>
            ))}
          </select>
        )}

        {/* Mode Selector */}
        <div className="grid grid-cols-3 gap-1 rounded-2xl p-1 glass-subtle">
          {(
            [
              { id: 'pomodoro', label: 'Pomodoro' },
              { id: 'countdown', label: 'Countdown' },
              { id: 'stopwatch', label: 'Stopwatch' },
            ] as { id: FocusSessionState['mode']; label: string }[]
          ).map((m) => {
            const active = session.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => switchMode(m.id)}
                className="min-h-[36px] rounded-xl text-xs font-semibold"
                style={{
                  backgroundColor: active ? theme.primary : 'transparent',
                  color: active ? onPrimary : theme.textSecondary,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Circular Progress Ring */}
        <div className="relative mx-auto flex h-52 w-52 items-center justify-center">
          <svg className="h-full w-full -rotate-90" viewBox="0 0 200 200">
            <circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke={rgba(theme.border, 0.16)}
              strokeWidth="12"
            />
            <motion.circle
              cx="100"
              cy="100"
              r={radius}
              fill="none"
              stroke={theme.primary}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={false}
              animate={{ strokeDashoffset }}
              transition={
                prefersReduced
                  ? { duration: 0.01 }
                  : { duration: 0.35, ease: 'linear' }
              }
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: accentSafe }}
            >
              {session.mode === 'pomodoro'
                ? session.phase === 'break'
                  ? 'Break (5m)'
                  : `Focus · Cycle ${session.completedCycles + 1}`
                : session.mode === 'countdown'
                ? 'Focus Countdown'
                : 'Elapsed'}
            </span>
            <span
              className="mt-1 text-4xl font-bold tabular-nums"
              style={{ color: theme.textPrimary }}
            >
              {timeDisplay}
            </span>
          </div>
        </div>

        {/* Duration Slider for Countdown */}
        {session.mode === 'countdown' && !session.isRunning && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold" style={{ color: theme.textSecondary }}>
              <span>Duration</span>
              <span className="tabular-nums">{Math.round(totalSec / 60)} min</span>
            </div>
            <input
              type="range"
              aria-label="Countdown duration in minutes"
              min={5}
              max={180}
              step={5}
              value={Math.round(totalSec / 60)}
              onChange={(e) => setCountdownMinutes(Number(e.target.value))}
              className="w-full"
              style={{ accentColor: theme.primary }}
            />
          </div>
        )}

        {logError && (
          <div
            role="alert"
            className="rounded-2xl bg-red-500/15 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-400"
          >
            {logError}
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center justify-center gap-3">
          <motion.button
            whileHover={!prefersReduced ? { scale: 1.05 } : undefined}
            whileTap={!prefersReduced ? { scale: 0.92 } : undefined}
            transition={timings.microSpring}
            onClick={resetTimer}
            disabled={isLogging}
            aria-label="Reset timer"
            className="flex h-12 w-12 items-center justify-center rounded-2xl glass-subtle disabled:opacity-50"
            style={{ color: theme.textPrimary }}
          >
            <RotateCcw className="h-5 w-5" />
          </motion.button>

          <motion.button
            whileHover={!prefersReduced ? { scale: 1.02 } : undefined}
            whileTap={!prefersReduced ? { scale: 0.96 } : undefined}
            transition={timings.microSpring}
            onClick={toggleRun}
            disabled={isLogging}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-bold shadow-md disabled:opacity-60"
            style={{ backgroundColor: theme.primary, color: onPrimary }}
          >
            {session.isRunning ? (
              <>
                <Pause className="h-5 w-5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-5 w-5" />
                <span>Start</span>
              </>
            )}
          </motion.button>

          <motion.button
            whileHover={!prefersReduced ? { scale: 1.04 } : undefined}
            whileTap={!prefersReduced ? { scale: 0.94 } : undefined}
            transition={timings.microSpring}
            onClick={() => void finishAndLog()}
            disabled={!selectedHabit || isLogging}
            title="Finish and log habit"
            className="flex h-12 items-center gap-1.5 rounded-2xl px-4 text-xs font-bold glass-elevated disabled:opacity-50"
            style={{ color: accentSafe }}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{isLogging ? 'Saving...' : 'Log'}</span>
          </motion.button>
        </div>
      </MotionDialogPanel>
    </MotionBackdrop>
  );
};
