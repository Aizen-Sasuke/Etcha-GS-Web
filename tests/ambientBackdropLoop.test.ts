import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBackdropLoopController } from '../src/components/AmbientBackdrop';

interface FakeRafHarness {
  pending: Map<number, (timeMs: number) => void>;
  cancelledIds: number[];
  scheduleRaf: (cb: (timeMs: number) => void) => number;
  cancelRaf: (id: number) => void;
  stepNext: (timeMs: number) => boolean;
}

function createFakeRafHarness(): FakeRafHarness {
  let nextId = 1;
  const pending = new Map<number, (timeMs: number) => void>();
  const cancelledIds: number[] = [];

  return {
    pending,
    cancelledIds,
    scheduleRaf: (cb) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    },
    cancelRaf: (id) => {
      cancelledIds.push(id);
      pending.delete(id);
    },
    stepNext: (timeMs) => {
      const first = pending.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      pending.delete(id);
      cb(timeMs);
      return true;
    },
  };
}

describe('AmbientBackdrop RAF lifecycle controller', () => {
  it('never schedules more than one pending animation frame across active frames', () => {
    const raf = createFakeRafHarness();
    const drawnTimes: number[] = [];

    const controller = createBackdropLoopController({
      shouldAnimate: true,
      paused: false,
      frameIntervalMs: 1000 / 60,
      drawFrame: (t) => drawnTimes.push(t),
      scheduleRaf: raf.scheduleRaf,
      cancelRaf: raf.cancelRaf,
    });

    controller.start();
    assert.equal(raf.pending.size, 1);
    assert.equal(drawnTimes.length, 0);

    for (let i = 1; i <= 10; i++) {
      assert.equal(raf.stepNext(i * 17), true);
      assert.equal(
        raf.pending.size,
        1,
        `Expected strictly 1 pending RAF after frame ${i}, found ${raf.pending.size}`
      );
      assert.notEqual(controller.getPendingFrameId(), 0);
    }

    assert.equal(drawnTimes.length, 10);
    controller.dispose();
    assert.equal(raf.pending.size, 0);
  });

  it('preserves frame cadence throttling while keeping exactly one pending RAF', () => {
    const raf = createFakeRafHarness();
    const drawnTimes: number[] = [];

    const controller = createBackdropLoopController({
      shouldAnimate: true,
      paused: false,
      frameIntervalMs: 1000 / 60, // ~16.67ms, threshold ~14.67ms
      drawFrame: (t) => drawnTimes.push(t),
      scheduleRaf: raf.scheduleRaf,
      cancelRaf: raf.cancelRaf,
    });

    controller.start();
    raf.stepNext(100);
    raf.stepNext(105); // skipped due to cadence
    raf.stepNext(110); // skipped due to cadence
    raf.stepNext(118); // >= 14.67ms after 100 -> drawn

    assert.deepEqual(drawnTimes, [100, 118]);
    assert.equal(raf.pending.size, 1);
    controller.dispose();
  });

  it('draws exactly one static frame without scheduling RAF when reduced-motion, paused, hidden, or offscreen on start', () => {
    const scenarios = [
      { name: 'reduced-motion / static', shouldAnimate: false, paused: false, initialVisible: true, initialInViewport: true },
      { name: 'paused', shouldAnimate: true, paused: true, initialVisible: true, initialInViewport: true },
      { name: 'hidden tab', shouldAnimate: true, paused: false, initialVisible: false, initialInViewport: true },
      { name: 'offscreen', shouldAnimate: true, paused: false, initialVisible: true, initialInViewport: false },
    ];

    for (const s of scenarios) {
      const raf = createFakeRafHarness();
      const drawnTimes: number[] = [];
      const controller = createBackdropLoopController({
        shouldAnimate: s.shouldAnimate,
        paused: s.paused,
        initialVisible: s.initialVisible,
        initialInViewport: s.initialInViewport,
        frameIntervalMs: 1000 / 120,
        drawFrame: (t) => drawnTimes.push(t),
        scheduleRaf: raf.scheduleRaf,
        cancelRaf: raf.cancelRaf,
      });

      controller.start();
      assert.deepEqual(drawnTimes, [0], `${s.name}: expected 1 static draw at t=0`);
      assert.equal(raf.pending.size, 0, `${s.name}: expected 0 scheduled RAF calls`);
      assert.equal(controller.getPendingFrameId(), 0);
      controller.dispose();
    }
  });

  it('cancels pending frame on pause, tab hide, or leaving viewport and restarts strictly one loop on resume', () => {
    const raf = createFakeRafHarness();
    const drawnTimes: number[] = [];

    const controller = createBackdropLoopController({
      shouldAnimate: true,
      paused: false,
      frameIntervalMs: 1000 / 120,
      drawFrame: (t) => drawnTimes.push(t),
      scheduleRaf: raf.scheduleRaf,
      cancelRaf: raf.cancelRaf,
    });

    controller.start();
    assert.equal(raf.pending.size, 1);

    // Pause cancels pending RAF
    controller.setPaused(true);
    assert.equal(raf.pending.size, 0);
    assert.equal(controller.getPendingFrameId(), 0);

    // Resume restarts exactly one loop (redundant true calls do not duplicate)
    controller.setPaused(false);
    controller.setPaused(false);
    assert.equal(raf.pending.size, 1);

    // Tab hidden cancels pending RAF
    controller.setVisible(false);
    assert.equal(raf.pending.size, 0);
    assert.equal(controller.getPendingFrameId(), 0);

    // Tab visible restarts exactly one loop
    controller.setVisible(true);
    controller.setVisible(true);
    assert.equal(raf.pending.size, 1);

    // Leaving viewport cancels pending RAF
    controller.setInViewport(false);
    assert.equal(raf.pending.size, 0);
    assert.equal(controller.getPendingFrameId(), 0);

    // Re-entering viewport restarts exactly one loop
    controller.setInViewport(true);
    assert.equal(raf.pending.size, 1);

    // Advancing frame draws and keeps strictly 1 pending RAF
    raf.stepNext(20);
    assert.equal(drawnTimes.length, 1);
    assert.equal(raf.pending.size, 1);

    controller.dispose();
    assert.equal(raf.pending.size, 0);
  });

  it('does not schedule RAF on resume when shouldAnimate is false (reduced motion)', () => {
    const raf = createFakeRafHarness();
    const drawnTimes: number[] = [];

    const controller = createBackdropLoopController({
      shouldAnimate: false,
      paused: false,
      frameIntervalMs: 1000 / 60,
      drawFrame: (t) => drawnTimes.push(t),
      scheduleRaf: raf.scheduleRaf,
      cancelRaf: raf.cancelRaf,
    });

    controller.start();
    controller.setVisible(false);
    controller.setVisible(true);
    controller.setInViewport(false);
    controller.setInViewport(true);
    controller.setPaused(true);
    controller.setPaused(false);

    assert.deepEqual(drawnTimes, [0]);
    assert.equal(raf.pending.size, 0);
    controller.dispose();
  });

  it('keeps requestAnimationFrame confined to createBackdropLoopController in AmbientBackdrop.tsx', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AmbientBackdrop.tsx'),
      'utf8'
    );
    const matches = src.match(/requestAnimationFrame/g) ?? [];
    assert.equal(
      matches.length,
      1,
      `Expected exactly 1 requestAnimationFrame reference in AmbientBackdrop.tsx, found ${matches.length}`
    );
    assert.ok(src.includes('createBackdropLoopController'));
  });
});
