import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createCheckInUndoCoordinator,
  db,
  UndoMutationRecord,
  upsertHabitEntry,
} from '../src/db/database';
import { Tracker } from '../src/types/etcha';
import {
  createUndoBannerController,
  UNDO_BANNER_DURATION_MS,
  UndoTimerScheduler,
} from '../src/utils/undoBanner';

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  return {
    id: overrides.id ?? 'habit_1',
    title: overrides.title ?? 'Morning Walk',
    icon: overrides.icon ?? '🌱',
    sortOrder: overrides.sortOrder ?? 0,
    accentColor: overrides.accentColor ?? null,
    type: overrides.type ?? 'good',
    frequencyType: overrides.frequencyType ?? 'daily',
    targetDays: overrides.targetDays ?? 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: overrides.targetCount ?? 1,
    timeOfDay: overrides.timeOfDay ?? 'anytime',
    weeklyTarget: overrides.weeklyTarget ?? 7,
    isArchived: overrides.isArchived ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTime: overrides.reminderTime ?? '21:00',
    pausedUntilDate: overrides.pausedUntilDate ?? null,
    pausedFromDate: overrides.pausedFromDate ?? null,
    pausedRanges: overrides.pausedRanges,
    createdDate: overrides.createdDate ?? '2026-12-01',
    defaultFocusMinutes: overrides.defaultFocusMinutes ?? 25,
  };
}

function createFakeScheduler() {
  let nextId = 1;
  const active = new Map<number, { fn: () => void; ms: number }>();
  const allCreated: Array<{ id: number; fn: () => void; ms: number }> = [];
  const clearedIds: number[] = [];

  const scheduler: UndoTimerScheduler = {
    setTimeout(fn, ms) {
      const id = nextId++;
      const entry = { id, fn, ms };
      active.set(id, { fn, ms });
      allCreated.push(entry);
      return id;
    },
    clearTimeout(id) {
      const numId = id as number;
      clearedIds.push(numId);
      active.delete(numId);
    },
  };

  return {
    scheduler,
    active,
    allCreated,
    clearedIds,
    fire(id: number) {
      const entry = active.get(id);
      if (!entry) return false;
      active.delete(id);
      entry.fn();
      return true;
    },
    forceInvokeRaw(id: number) {
      const entry = allCreated.find((item) => item.id === id);
      if (!entry) throw new Error(`Missing timer ${id}`);
      entry.fn();
    },
  };
}

async function resetDb() {
  await db.transaction(
    'rw',
    [db.trackers, db.entries, db.preferences, db.snapshots, db.syncQueue, db.tombstones],
    async () => {
      await db.entries.clear();
      await db.trackers.clear();
      await db.preferences.clear();
      await db.snapshots.clear();
      await db.syncQueue.clear();
      await db.tombstones.clear();
    }
  );
}

describe('Undo Banner Lifecycle & Coordinator Synchronization', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('clears both UI state and underlying coordinator undo record when the 10-second timer expires', async () => {
    const h1 = makeTracker({ id: 'h_1', title: 'Read' });
    const h2 = makeTracker({ id: 'h_2', title: 'Water' });
    await db.trackers.bulkPut([h1, h2]);

    const fake = createFakeScheduler();
    const coordinator = createCheckInUndoCoordinator();
    let uiUndoState: UndoMutationRecord | null = null;
    const controller = createUndoBannerController({
      coordinator,
      onUndoStateChange: (next) => {
        uiUndoState = next;
      },
      scheduler: fake.scheduler,
    });

    assert.equal(UNDO_BANNER_DURATION_MS, 10_000);

    const checkInRes = await coordinator.checkIn(h1, '2026-12-17');
    controller.show(checkInRes.undoRecord);

    assert.ok(uiUndoState);
    assert.ok(coordinator.getUndo());
    assert.equal(fake.allCreated.length, 1);
    assert.equal(fake.allCreated[0].ms, 10_000);

    // Fire the 10s expiry timer
    assert.equal(fake.fire(fake.allCreated[0].id), true);

    assert.equal(uiUndoState, null);
    assert.equal(coordinator.getUndo(), null);

    // Subsequent unrelated entry invalidation must not resurrect an expired undo banner
    controller.invalidateForEntry(h2.id, '2026-12-17');
    assert.equal(uiUndoState, null);
    assert.equal(coordinator.getUndo(), null);

    // Calling undo after expiry must be a safe no-op
    assert.equal(await controller.undo(), null);
  });

  it('replaces the active undo timer cleanly when a newer undo operation occurs and ignores zero-op batches', async () => {
    const h1 = makeTracker({ id: 'h_1', title: 'Read', targetCount: 1 });
    const h2 = makeTracker({ id: 'h_2', title: 'Meditate', targetCount: 2 });
    await db.trackers.bulkPut([h1, h2]);

    const fake = createFakeScheduler();
    const coordinator = createCheckInUndoCoordinator();
    let uiUndoState: UndoMutationRecord | null = null;
    const controller = createUndoBannerController({
      coordinator,
      onUndoStateChange: (next) => {
        uiUndoState = next;
      },
      scheduler: fake.scheduler,
    });

    const r1 = await coordinator.checkIn(h1, '2026-12-17');
    controller.show(r1.undoRecord);
    const firstToken = r1.undoRecord!.token;
    const firstTimerId = fake.allCreated[0].id;

    // Newer undo operation cancels old timer and starts a fresh 10s timer
    const r2 = await coordinator.step(h2, '2026-12-17', 1);
    controller.show(r2.undoRecord);
    const secondToken = r2.undoRecord!.token;
    const secondTimerId = fake.allCreated[1].id;

    assert.notEqual(secondToken, firstToken);
    assert.ok(fake.clearedIds.includes(firstTimerId));
    assert.equal(fake.active.has(firstTimerId), false);
    assert.equal(fake.active.has(secondTimerId), true);
    assert.equal((uiUndoState as UndoMutationRecord | null)?.token, secondToken);

    // Zero-op batch returns null undoRecord so it does not invent a fake undo banner
    await upsertHabitEntry(h1.id, '2026-12-17', 1, null);
    const zeroBatch = await coordinator.batchCheckIn([h1], '2026-12-17');
    assert.equal(zeroBatch.completedCount, 0);
    assert.equal(zeroBatch.undoRecord, null);
  });

  it('protects newer undo operations against stale timer callbacks and stale token clears', async () => {
    const h1 = makeTracker({ id: 'h_1', title: 'Walk' });
    const h2 = makeTracker({ id: 'h_2', title: 'Journal' });
    await db.trackers.bulkPut([h1, h2]);

    const fake = createFakeScheduler();
    const coordinator = createCheckInUndoCoordinator();
    let uiUndoState: UndoMutationRecord | null = null;
    const controller = createUndoBannerController({
      coordinator,
      onUndoStateChange: (next) => {
        uiUndoState = next;
      },
      scheduler: fake.scheduler,
    });

    const r1 = await coordinator.checkIn(h1, '2026-12-17');
    controller.show(r1.undoRecord);
    const token1 = r1.undoRecord!.token;
    const timer1Id = fake.allCreated[0].id;

    const r2 = await coordinator.checkIn(h2, '2026-12-17');
    controller.show(r2.undoRecord);
    const token2 = r2.undoRecord!.token;
    const timer2Id = fake.allCreated[1].id;

    // Simulate a queued stale callback from timer 1 executing late
    fake.forceInvokeRaw(timer1Id);
    assert.equal(coordinator.getUndo()?.token, token2);
    assert.equal((uiUndoState as UndoMutationRecord | null)?.token, token2);

    // Direct token-scoped clear with stale token must also refuse to clear token 2
    assert.equal(coordinator.clearUndo(token1), false);
    assert.equal(coordinator.getUndo()?.token, token2);

    // Firing the active timer 2 expires token 2 cleanly
    assert.equal(fake.fire(timer2Id), true);
    assert.equal(coordinator.getUndo(), null);
    assert.equal(uiUndoState, null);
  });

  it('cancels active timers and clears coordinator state on manual dismissal, conflicting edit, and successful undo', async () => {
    const h1 = makeTracker({ id: 'h_1', title: 'Walk' });
    const h2 = makeTracker({ id: 'h_2', title: 'Stretch' });
    await db.trackers.bulkPut([h1, h2]);

    const fake = createFakeScheduler();
    const coordinator = createCheckInUndoCoordinator();
    let uiUndoState: UndoMutationRecord | null = null;
    const controller = createUndoBannerController({
      coordinator,
      onUndoStateChange: (next) => {
        uiUndoState = next;
      },
      scheduler: fake.scheduler,
    });

    // 1. Manual dismissal
    const r1 = await coordinator.checkIn(h1, '2026-12-17');
    controller.show(r1.undoRecord);
    const timer1 = fake.allCreated[0].id;

    controller.dismiss();
    assert.equal(uiUndoState, null);
    assert.equal(coordinator.getUndo(), null);
    assert.equal(fake.active.size, 0);

    // Late stale timer 1 callback cannot affect a later operation
    const r2 = await coordinator.checkIn(h2, '2026-12-17');
    controller.show(r2.undoRecord);
    const timer2 = fake.allCreated[1].id;
    fake.forceInvokeRaw(timer1);
    assert.equal(coordinator.getUndo()?.token, r2.undoRecord!.token);

    // Non-conflicting edit preserves active undo + timer
    controller.invalidateForEntry(h1.id, '2026-12-17');
    assert.equal(coordinator.getUndo()?.token, r2.undoRecord!.token);
    assert.equal(fake.active.has(timer2), true);

    // 2. Conflicting edit clears coordinator undo, UI state, and cancels timer 2
    controller.invalidateForEntry(h2.id, '2026-12-17');
    assert.equal(uiUndoState, null);
    assert.equal(coordinator.getUndo(), null);
    assert.equal(fake.active.has(timer2), false);

    // 3. Successful undo reverts DB entry, clears coordinator, and cancels timer 3
    const r3 = await coordinator.checkIn(h1, '2026-12-17');
    controller.show(r3.undoRecord);
    const timer3 = fake.allCreated[2].id;
    assert.equal((await db.entries.where('[trackerId+dateString]').equals([h1.id, '2026-12-17']).first())?.count, 2);

    const undone = await controller.undo();
    assert.ok(undone);
    assert.equal(uiUndoState, null);
    assert.equal(coordinator.getUndo(), null);
    assert.equal(fake.active.has(timer3), false);
    assert.equal((await db.entries.where('[trackerId+dateString]').equals([h1.id, '2026-12-17']).first())?.count, 1);
  });

  it('wires App.tsx through createUndoBannerController without bypassing timer synchronization', () => {
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.match(appSrc, /createUndoBannerController/);
    assert.match(appSrc, /undoController\.show\(/);
    assert.match(appSrc, /undoController\.dismiss\(\)/);
    assert.match(appSrc, /undoController\.invalidateForEntry\(/);
    assert.match(appSrc, /undoController\.undo\(\)/);
    assert.doesNotMatch(appSrc, /scheduleUndoBannerAutoHide/);
  });
});
