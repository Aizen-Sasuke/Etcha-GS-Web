import { FocusSessionState } from '../types/etcha';

export const DEFAULT_POMODORO_FOCUS_SECONDS = 25 * 60;
export const DEFAULT_POMODORO_BREAK_SECONDS = 5 * 60;
export const DEFAULT_COUNTDOWN_SECONDS = 25 * 60;

export interface FocusCompletionEvent {
  trackerId: string;
  minutes: number;
  mode: 'pomodoro' | 'countdown';
  completedAt: number;
}

export interface FocusAdvanceResult {
  nextSession: FocusSessionState;
  completions: FocusCompletionEvent[];
  breakCompleted: boolean;
  didAdvance: boolean;
}

export function createDefaultFocusSession(
  trackerId: string,
  nowMs = Date.now()
): FocusSessionState {
  return {
    trackerId,
    mode: 'pomodoro',
    phase: 'focus',
    isRunning: false,
    durationSeconds: DEFAULT_POMODORO_FOCUS_SECONDS,
    elapsedSeconds: 0,
    lastTickAt: nowMs,
    completedCycles: 0,
  };
}

export function normalizeFocusSession(
  raw: unknown,
  fallbackTrackerId: string,
  nowMs = Date.now()
): FocusSessionState {
  if (!raw || typeof raw !== 'object') {
    return createDefaultFocusSession(fallbackTrackerId, nowMs);
  }
  const obj = raw as Partial<FocusSessionState>;
  const mode: FocusSessionState['mode'] =
    obj.mode === 'pomodoro' || obj.mode === 'countdown' || obj.mode === 'stopwatch'
      ? obj.mode
      : 'pomodoro';

  const phase: FocusSessionState['phase'] =
    mode === 'pomodoro' && obj.phase === 'break' ? 'break' : 'focus';

  const defaultDur =
    mode === 'stopwatch'
      ? 0
      : mode === 'pomodoro'
      ? phase === 'break'
        ? DEFAULT_POMODORO_BREAK_SECONDS
        : DEFAULT_POMODORO_FOCUS_SECONDS
      : DEFAULT_COUNTDOWN_SECONDS;

  const rawDur = Number(obj.durationSeconds);
  const durationSeconds =
    mode === 'stopwatch'
      ? 0
      : Number.isFinite(rawDur) && rawDur > 0
      ? Math.min(180 * 60, Math.floor(rawDur))
      : defaultDur;

  const rawElapsed = Number(obj.elapsedSeconds);
  const elapsedSeconds =
    Number.isFinite(rawElapsed) && rawElapsed >= 0 ? Math.floor(rawElapsed) : 0;

  const rawLastTick = Number(obj.lastTickAt);
  const lastTickAt =
    Number.isFinite(rawLastTick) && rawLastTick > 0 ? Math.min(rawLastTick, nowMs) : nowMs;

  const rawCycles = Number(obj.completedCycles);
  const completedCycles =
    Number.isFinite(rawCycles) && rawCycles >= 0 ? Math.floor(rawCycles) : 0;

  const trackerId =
    typeof obj.trackerId === 'string' && obj.trackerId.trim()
      ? obj.trackerId.trim()
      : fallbackTrackerId;

  return {
    trackerId,
    mode,
    phase,
    isRunning: Boolean(obj.isRunning),
    durationSeconds,
    elapsedSeconds,
    lastTickAt,
    completedCycles,
  };
}

/**
 * Advances a FocusSessionState strictly from wall-clock elapsed time since `lastTickAt`,
 * preventing background-tab interval drift and handling reload/sleep overflows across
 * countdown and Pomodoro phase boundaries.
 */
export function advanceFocusSession(
  session: FocusSessionState,
  nowMs = Date.now()
): FocusAdvanceResult {
  if (!session.isRunning) {
    return {
      nextSession: session,
      completions: [],
      breakCompleted: false,
      didAdvance: false,
    };
  }

  const anchorMs =
    Number.isFinite(session.lastTickAt) && session.lastTickAt > 0
      ? session.lastTickAt
      : nowMs;

  // Guard against backward system clock jumps
  if (nowMs < anchorMs) {
    return {
      nextSession: {
        ...session,
        lastTickAt: nowMs,
      },
      completions: [],
      breakCompleted: false,
      didAdvance: false,
    };
  }

  const deltaSec = Math.floor((nowMs - anchorMs) / 1000);
  if (deltaSec <= 0) {
    return {
      nextSession: session,
      completions: [],
      breakCompleted: false,
      didAdvance: false,
    };
  }

  if (session.mode === 'stopwatch') {
    const nextElapsed = Math.max(0, Math.floor(session.elapsedSeconds) + deltaSec);
    return {
      nextSession: {
        ...session,
        elapsedSeconds: nextElapsed,
        // Preserve sub-second remainder in anchor so ticks never drift
        lastTickAt: anchorMs + deltaSec * 1000,
      },
      completions: [],
      breakCompleted: false,
      didAdvance: true,
    };
  }

  let currentElapsed = Math.max(0, Math.floor(session.elapsedSeconds));
  let remainingDelta = deltaSec;
  let currentPhase = session.phase;
  let currentDuration =
    session.durationSeconds > 0
      ? Math.floor(session.durationSeconds)
      : currentPhase === 'break'
      ? DEFAULT_POMODORO_BREAK_SECONDS
      : DEFAULT_POMODORO_FOCUS_SECONDS;
  let completedCycles = Math.max(0, Math.floor(session.completedCycles));
  let isRunning = true;
  let cursorMs = anchorMs;
  const completions: FocusCompletionEvent[] = [];
  let breakCompleted = false;

  if (session.mode === 'countdown') {
    const needed = Math.max(0, currentDuration - currentElapsed);
    if (remainingDelta >= needed) {
      const completedAt = cursorMs + needed * 1000;
      completions.push({
        trackerId: session.trackerId,
        minutes: Math.max(1, Math.round(currentDuration / 60)),
        mode: 'countdown',
        completedAt,
      });
      return {
        nextSession: {
          ...session,
          isRunning: false,
          elapsedSeconds: 0,
          durationSeconds: currentDuration,
          completedCycles: completedCycles + 1,
          lastTickAt: nowMs,
        },
        completions,
        breakCompleted: false,
        didAdvance: true,
      };
    }

    return {
      nextSession: {
        ...session,
        elapsedSeconds: currentElapsed + remainingDelta,
        durationSeconds: currentDuration,
        lastTickAt: anchorMs + remainingDelta * 1000,
      },
      completions,
      breakCompleted: false,
      didAdvance: true,
    };
  }

  // Pomodoro mode: process potential overflow across focus -> break cleanly
  let guard = 0;
  while (isRunning && remainingDelta > 0 && guard < 4) {
    guard++;
    const needed = Math.max(0, currentDuration - currentElapsed);
    if (remainingDelta < needed) {
      currentElapsed += remainingDelta;
      cursorMs += remainingDelta * 1000;
      remainingDelta = 0;
      break;
    }

    // Consume remainder of current phase
    remainingDelta -= needed;
    cursorMs += needed * 1000;

    if (currentPhase === 'focus') {
      completions.push({
        trackerId: session.trackerId,
        minutes: Math.max(1, Math.round(currentDuration / 60)),
        mode: 'pomodoro',
        completedAt: cursorMs,
      });
      completedCycles += 1;
      currentPhase = 'break';
      currentDuration = DEFAULT_POMODORO_BREAK_SECONDS;
      currentElapsed = 0;
    } else {
      // Break finished: stop and reset for next focus cycle so user decides when to begin
      breakCompleted = true;
      isRunning = false;
      currentPhase = 'focus';
      currentDuration = DEFAULT_POMODORO_FOCUS_SECONDS;
      currentElapsed = 0;
      remainingDelta = 0;
      cursorMs = nowMs;
    }
  }

  return {
    nextSession: {
      ...session,
      phase: currentPhase,
      isRunning,
      durationSeconds: currentDuration,
      elapsedSeconds: currentElapsed,
      completedCycles,
      lastTickAt: isRunning ? cursorMs : nowMs,
    },
    completions,
    breakCompleted,
    didAdvance: true,
  };
}

export function formatFocusDisplay(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${p(hours)}:${p(mins)}:${p(secs)}`;
  }
  return `${p(mins)}:${p(secs)}`;
}
