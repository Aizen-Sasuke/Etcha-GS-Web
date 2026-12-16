import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeModalMotionVariants,
  evaluateCheckInFeedback,
  getMotionTimings,
  shouldAnimateEffect,
} from '../src/utils/motion';
import { shouldRunCelebrationBurst } from '../src/components/CelebrationCanvas';

describe('Phase 7 Motion Language & Timing Profiles', () => {
  it('scales spring and transition timings across 60/100/120Hz and collapses safely for reduced motion', () => {
    const t60 = getMotionTimings('60', false);
    const t100 = getMotionTimings('100', false);
    const t120 = getMotionTimings('120', false);
    const tReduced = getMotionTimings('120', true);

    assert.equal(t60.reduced, false);
    assert.equal(t100.reduced, false);
    assert.equal(t120.reduced, false);
    assert.ok(t120.quickMs < t100.quickMs && t100.quickMs < t60.quickMs);
    assert.ok(t120.normalMs < t100.normalMs && t100.normalMs < t60.normalMs);

    assert.equal(tReduced.reduced, true);
    assert.equal(tReduced.quickMs, 1);
    assert.equal(tReduced.normalMs, 1);
    assert.deepEqual(tReduced.microSpring, { duration: 0.01 });
    assert.deepEqual(tReduced.dialogSpring, { duration: 0.01 });
    assert.deepEqual(tReduced.sheetSpring, { duration: 0.01 });
    assert.deepEqual(tReduced.progressTransition, { duration: 0.01 });
  });

  it('produces GPU transform variants normally and pure opacity fades when prefers-reduced-motion is enabled', () => {
    const dialog = computeModalMotionVariants('dialog', false);
    const sheet = computeModalMotionVariants('sheet', false);
    const reducedDialog = computeModalMotionVariants('dialog', true);
    const reducedSheet = computeModalMotionVariants('sheet', true);

    assert.ok('y' in dialog.panel.initial && dialog.panel.initial.y! > 0);
    assert.ok('y' in sheet.panel.initial && sheet.panel.initial.y! > dialog.panel.initial.y!);

    assert.deepEqual(reducedDialog.panel, {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
    });
    assert.deepEqual(reducedSheet.panel, {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
    });
  });
});

describe('Phase 7 Habit Check-In Feedback Classification', () => {
  it('returns calm non-celebratory feedback when logging an avoidance relapse', () => {
    const res = evaluateCheckInFeedback({
      tracker: { title: 'No Sugar', type: 'bad', targetCount: 1, frequencyType: 'daily' },
      prevCount: 0,
      nextCount: 1,
      prevStreak: 9,
      nextStreak: 0,
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });

    assert.equal(res.kind, 'relapse');
    assert.equal(res.burstIntensity, 'none');
    assert.equal(res.milestoneValue, null);
    assert.ok(res.message?.includes('fresh start'));
  });

  it('distinguishes partial progress, daily goal completion, streak recovery, and major milestones', () => {
    const partial = evaluateCheckInFeedback({
      tracker: { title: 'Hydrate', type: 'good', targetCount: 4, frequencyType: 'daily' },
      prevCount: 1,
      nextCount: 2,
      prevStreak: 2,
      nextStreak: 2,
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });
    assert.equal(partial.kind, 'partial');
    assert.equal(partial.burstIntensity, 'subtle');
    assert.ok(partial.message?.includes('2/4'));

    const goalReached = evaluateCheckInFeedback({
      tracker: { title: 'Hydrate', type: 'good', targetCount: 4, frequencyType: 'daily' },
      prevCount: 3,
      nextCount: 4,
      prevStreak: 4,
      nextStreak: 5, // not a milestone
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });
    assert.equal(goalReached.kind, 'goal_reached');
    assert.equal(goalReached.burstIntensity, 'goal');

    const recovery = evaluateCheckInFeedback({
      tracker: { title: 'Read', type: 'good', targetCount: 1, frequencyType: 'daily' },
      prevCount: 0,
      nextCount: 1,
      prevStreak: 0,
      nextStreak: 1,
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });
    assert.equal(recovery.kind, 'recovery');
    assert.equal(recovery.burstIntensity, 'goal');
    assert.ok(recovery.message?.includes('Back on track'));

    const milestone7 = evaluateCheckInFeedback({
      tracker: { title: 'Read', type: 'good', targetCount: 1, frequencyType: 'daily' },
      prevCount: 0,
      nextCount: 1,
      prevStreak: 6,
      nextStreak: 7,
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });
    assert.equal(milestone7.kind, 'milestone');
    assert.equal(milestone7.burstIntensity, 'milestone');
    assert.equal(milestone7.milestoneValue, 7);

    const weeklyMilestone = evaluateCheckInFeedback({
      tracker: { title: 'Run 5K', type: 'good', targetCount: 3, frequencyType: 'weekly_quota' },
      prevCount: 2,
      nextCount: 3,
      prevStreak: 3,
      nextStreak: 4,
      hadPriorActivity: true,
      celebrationsEnabled: true,
    });
    assert.equal(weeklyMilestone.kind, 'milestone');
    assert.equal(weeklyMilestone.burstIntensity, 'milestone');
    assert.equal(weeklyMilestone.milestoneValue, 4);
    assert.ok(weeklyMilestone.message?.includes('4-week'));
  });

  it('suppresses bursts while keeping feedback text when celebrations are disabled', () => {
    const res = evaluateCheckInFeedback({
      tracker: { title: 'Meditate', type: 'good', targetCount: 1, frequencyType: 'daily' },
      prevCount: 0,
      nextCount: 1,
      prevStreak: 6,
      nextStreak: 7,
      hadPriorActivity: true,
      celebrationsEnabled: false,
    });

    assert.equal(res.kind, 'milestone');
    assert.equal(res.burstIntensity, 'none');
    assert.ok(res.message?.includes('7-day'));
  });
});

describe('Phase 7 Accessibility, Visibility & Compositor Performance Guards', () => {
  it('gates ambient effects strictly on reduced-motion, pause, page visibility, and viewport intersection', () => {
    const base = {
      ambientMotionEnabled: false,
      isAizenTouch: true,
      prefersReduced: false,
      paused: false,
      isVisible: true,
      isInViewport: true,
    };

    assert.equal(shouldAnimateEffect(base), true);
    assert.equal(shouldAnimateEffect({ ...base, prefersReduced: true }), false);
    assert.equal(shouldAnimateEffect({ ...base, paused: true }), false);
    assert.equal(shouldAnimateEffect({ ...base, isVisible: false }), false);
    assert.equal(shouldAnimateEffect({ ...base, isInViewport: false }), false);
    assert.equal(shouldAnimateEffect({ ...base, isAizenTouch: false, ambientMotionEnabled: false }), false);
    assert.equal(shouldAnimateEffect({ ...base, isAizenTouch: false, ambientMotionEnabled: true }), true);
  });

  it('prevents celebration burst playback when hidden, reduced-motion, or none intensity', () => {
    assert.equal(
      shouldRunCelebrationBurst({
        burstKey: 1,
        burstIntensity: 'milestone',
        prefersReduced: false,
        isHidden: false,
      }),
      true
    );
    assert.equal(
      shouldRunCelebrationBurst({
        burstKey: 0,
        burstIntensity: 'milestone',
        prefersReduced: false,
        isHidden: false,
      }),
      false
    );
    assert.equal(
      shouldRunCelebrationBurst({
        burstKey: 2,
        burstIntensity: 'none',
        prefersReduced: false,
        isHidden: false,
      }),
      false
    );
    assert.equal(
      shouldRunCelebrationBurst({
        burstKey: 2,
        burstIntensity: 'goal',
        prefersReduced: true,
        isHidden: false,
      }),
      false
    );
    assert.equal(
      shouldRunCelebrationBurst({
        burstKey: 2,
        burstIntensity: 'goal',
        prefersReduced: false,
        isHidden: true,
      }),
      false
    );
  });

  it('uses compositor scaleX for progress bars instead of width transitions and enforces CSS reduced-motion rules', () => {
    const homeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/HomeView.tsx'), 'utf8');
    const analyticsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AnalyticsView.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

    assert.equal(homeSrc.includes('animate={{ width:'), false);
    assert.equal(analyticsSrc.includes('animate={{ width:'), false);
    assert.ok(homeSrc.includes('scaleX'));
    assert.ok(analyticsSrc.includes('scaleX'));

    assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'));
    assert.ok(cssSrc.includes('.ambient-drift-active'));
  });
});
