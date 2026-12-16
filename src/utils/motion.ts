import { AnimationRefreshRate, Tracker } from '../types/etcha';
import { DAILY_MILESTONES, WEEKLY_MILESTONES } from './habits';

export type CheckInFeedbackKind =
  | 'none'
  | 'partial'
  | 'goal_reached'
  | 'milestone'
  | 'recovery'
  | 'relapse';

export type BurstIntensity = 'none' | 'subtle' | 'goal' | 'milestone';

export interface CheckInFeedbackResult {
  kind: CheckInFeedbackKind;
  burstIntensity: BurstIntensity;
  milestoneValue: number | null;
  message: string | null;
}

export interface MotionTimingProfile {
  reduced: boolean;
  quickMs: number;
  normalMs: number;
  microSpring: { type: 'spring'; stiffness: number; damping: number; mass: number } | { duration: number };
  dialogSpring: { type: 'spring'; stiffness: number; damping: number; mass: number } | { duration: number };
  sheetSpring: { type: 'spring'; stiffness: number; damping: number; mass: number } | { duration: number };
  backdropTransition: { duration: number };
  progressTransition: { duration: number; ease: [number, number, number, number] } | { duration: number };
}

export function getMotionTimings(
  refreshRate: AnimationRefreshRate,
  prefersReduced: boolean
): MotionTimingProfile {
  if (prefersReduced) {
    return {
      reduced: true,
      quickMs: 1,
      normalMs: 1,
      microSpring: { duration: 0.01 },
      dialogSpring: { duration: 0.01 },
      sheetSpring: { duration: 0.01 },
      backdropTransition: { duration: 0.01 },
      progressTransition: { duration: 0.01 },
    };
  }

  if (refreshRate === '120') {
    return {
      reduced: false,
      quickMs: 140,
      normalMs: 190,
      microSpring: { type: 'spring', stiffness: 620, damping: 34, mass: 0.72 },
      dialogSpring: { type: 'spring', stiffness: 520, damping: 34, mass: 0.8 },
      sheetSpring: { type: 'spring', stiffness: 440, damping: 34, mass: 0.86 },
      backdropTransition: { duration: 0.16 },
      progressTransition: { duration: 0.34, ease: [0.16, 1, 0.3, 1] },
    };
  }

  if (refreshRate === '100') {
    return {
      reduced: false,
      quickMs: 155,
      normalMs: 205,
      microSpring: { type: 'spring', stiffness: 560, damping: 33, mass: 0.78 },
      dialogSpring: { type: 'spring', stiffness: 470, damping: 33, mass: 0.84 },
      sheetSpring: { type: 'spring', stiffness: 410, damping: 33, mass: 0.9 },
      backdropTransition: { duration: 0.17 },
      progressTransition: { duration: 0.36, ease: [0.16, 1, 0.3, 1] },
    };
  }

  return {
    reduced: false,
    quickMs: 170,
    normalMs: 220,
    microSpring: { type: 'spring', stiffness: 500, damping: 32, mass: 0.84 },
    dialogSpring: { type: 'spring', stiffness: 430, damping: 32, mass: 0.9 },
    sheetSpring: { type: 'spring', stiffness: 380, damping: 32, mass: 0.94 },
    backdropTransition: { duration: 0.18 },
    progressTransition: { duration: 0.38, ease: [0.16, 1, 0.3, 1] },
  };
}

export function computeModalMotionVariants(
  variant: 'dialog' | 'sheet',
  prefersReduced: boolean
) {
  if (prefersReduced) {
    return {
      backdrop: {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
      },
      panel: {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
      },
    };
  }

  if (variant === 'sheet') {
    return {
      backdrop: {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
      },
      panel: {
        initial: { opacity: 0, y: 36, scale: 0.985 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: 28, scale: 0.985 },
      },
    };
  }

  return {
    backdrop: {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
    },
    panel: {
      initial: { opacity: 0, y: 12, scale: 0.96 },
      animate: { opacity: 1, y: 0, scale: 1 },
      exit: { opacity: 0, y: 8, scale: 0.97 },
    },
  };
}

export interface EvaluateCheckInInput {
  tracker: Pick<Tracker, 'title' | 'type' | 'targetCount' | 'frequencyType'>;
  prevCount: number;
  nextCount: number;
  prevStreak: number;
  nextStreak: number;
  hadPriorActivity: boolean;
  celebrationsEnabled: boolean;
}

export function evaluateCheckInFeedback({
  tracker,
  prevCount,
  nextCount,
  prevStreak,
  nextStreak,
  hadPriorActivity,
  celebrationsEnabled,
}: EvaluateCheckInInput): CheckInFeedbackResult {
  if (tracker.type === 'bad') {
    return {
      kind: 'relapse',
      burstIntensity: 'none',
      milestoneValue: null,
      message: `${tracker.title}: slip logged · tomorrow is a fresh start`,
    };
  }

  if (tracker.type === 'misc') {
    if (nextCount > prevCount) {
      return {
        kind: 'partial',
        burstIntensity: celebrationsEnabled ? 'subtle' : 'none',
        milestoneValue: null,
        message: `${tracker.title}: logged (${nextCount}× today)`,
      };
    }
    return {
      kind: 'none',
      burstIntensity: 'none',
      milestoneValue: null,
      message: null,
    };
  }

  const target = Math.max(1, tracker.targetCount);
  const reachedGoalNow = prevCount < target && nextCount >= target;
  const isWeekly = tracker.frequencyType === 'weekly_quota';
  const milestones = isWeekly ? WEEKLY_MILESTONES : DAILY_MILESTONES;
  const unitLabel = isWeekly ? 'week' : 'day';
  const hitMilestone =
    nextStreak > prevStreak && milestones.includes(nextStreak)
      ? nextStreak
      : null;
  const isRecovery = prevStreak === 0 && nextStreak === 1 && hadPriorActivity;

  if (hitMilestone !== null && hitMilestone >= 3) {
    return {
      kind: 'milestone',
      burstIntensity: celebrationsEnabled ? 'milestone' : 'none',
      milestoneValue: hitMilestone,
      message: `${tracker.title}: ${hitMilestone}-${unitLabel} streak milestone!`,
    };
  }

  if (isRecovery) {
    return {
      kind: 'recovery',
      burstIntensity: celebrationsEnabled ? 'goal' : 'none',
      milestoneValue: hitMilestone,
      message: `Back on track! ${tracker.title} streak restarted`,
    };
  }

  if (hitMilestone === 1) {
    return {
      kind: 'milestone',
      burstIntensity: celebrationsEnabled ? 'goal' : 'none',
      milestoneValue: 1,
      message: `${tracker.title}: ${isWeekly ? 'Week 1 streak started!' : 'Day 1 streak started!'}`,
    };
  }

  if (reachedGoalNow) {
    return {
      kind: 'goal_reached',
      burstIntensity: celebrationsEnabled ? 'goal' : 'none',
      milestoneValue: null,
      message:
        target > 1
          ? `${tracker.title}: daily target (${target}×) complete!`
          : `${tracker.title}: completed for today!`,
    };
  }

  if (nextCount > prevCount) {
    return {
      kind: 'partial',
      burstIntensity: celebrationsEnabled ? 'subtle' : 'none',
      milestoneValue: null,
      message:
        nextCount < target
          ? `${tracker.title}: progress ${nextCount}/${target}`
          : `${tracker.title}: +1 logged (${nextCount}×)`,
    };
  }

  return {
    kind: 'none',
    burstIntensity: 'none',
    milestoneValue: null,
    message: null,
  };
}

export function shouldAnimateEffect(opts: {
  ambientMotionEnabled: boolean;
  isAizenTouch: boolean;
  prefersReduced: boolean;
  paused: boolean;
  isVisible: boolean;
  isInViewport: boolean;
}): boolean {
  if (opts.prefersReduced) return false;
  if (opts.paused) return false;
  if (!opts.isVisible || !opts.isInViewport) return false;
  return opts.ambientMotionEnabled || opts.isAizenTouch;
}
