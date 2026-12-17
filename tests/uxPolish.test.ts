import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  batchCompleteEntries,
  createCheckInUndoCoordinator,
  db,
  stepHabitEntryCount,
  undoBatchEntryMutations,
  upsertHabitEntry,
} from '../src/db/database';
import { Tracker } from '../src/types/etcha';
import { QUICK_HABIT_PRESETS } from '../src/utils/onboarding';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  return {
    id: overrides.id ?? 'habit_1',
    title: overrides.title ?? 'Hydration',
    icon: overrides.icon ?? '💧',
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

describe('UX Polish — Stepper, Batch Check-Ins, Presets & Navigation Contracts', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('steps habit entry counts safely, deletes empty rows, and preserves journal notes/moods at zero', async () => {
    const habit = makeTracker({ id: 'h_water', title: 'Water', targetCount: 4 });
    await db.trackers.put(habit);

    // Step +1 from missing creates entry with count 1
    const s1 = await stepHabitEntryCount(habit.id, '2026-12-17', 1);
    assert.equal(s1.prevEntry, null);
    assert.equal(s1.entry?.count, 1);

    // Step +1 again increments to 2
    const s2 = await stepHabitEntryCount(habit.id, '2026-12-17', 1);
    assert.equal(s2.prevEntry?.count, 1);
    assert.equal(s2.entry?.count, 2);

    // Step -1 decrements back to 1
    const s3 = await stepHabitEntryCount(habit.id, '2026-12-17', -1);
    assert.equal(s3.entry?.count, 1);

    // Step -5 floors at 0 and deletes row since notes are empty, queuing a delete mutation
    const s4 = await stepHabitEntryCount(habit.id, '2026-12-17', -5);
    assert.equal(s4.entry, null);
    assert.equal(s4.entries.length, 0);
    const deleteOp = await db.syncQueue.get('entry:h_water__2026-12-17');
    assert.equal(deleteOp?.action, 'delete');

    // When notes/mood exist, stepping down to 0 retains the entry and preserves notes
    await upsertHabitEntry(habit.id, '2026-12-17', 2, '[mood:😊] Felt energized');
    const sWithNotes = await stepHabitEntryCount(habit.id, '2026-12-17', -2);
    assert.ok(sWithNotes.entry);
    assert.equal(sWithNotes.entry.count, 0);
    assert.equal(sWithNotes.entry.notes, '[mood:😊] Felt energized');

    await assert.rejects(
      () => stepHabitEntryCount(habit.id, 'bad-date', 1),
      /Invalid entry date/
    );
    await assert.rejects(
      () => stepHabitEntryCount(habit.id, '2026-12-17', Number.NaN),
      /valid number/
    );
  });

  it('batch-completes due habits atomically while skipping done ones and preserving existing notes', async () => {
    const hWalk = makeTracker({ id: 'h_walk', title: 'Walk', targetCount: 1 });
    const hWater = makeTracker({ id: 'h_water', title: 'Water', targetCount: 8 });
    const hRead = makeTracker({ id: 'h_read', title: 'Read', targetCount: 1 });
    await db.trackers.bulkPut([hWalk, hWater, hRead]);

    // Pre-existing partial progress with journal note on Water, and already-completed Read (over target)
    await upsertHabitEntry(hWater.id, '2026-12-17', 3, '[mood:💧] Morning bottles');
    await upsertHabitEntry(hRead.id, '2026-12-17', 2, 'Finished two chapters');

    const res = await batchCompleteEntries(
      [
        { trackerId: hWalk.id, targetCount: hWalk.targetCount },
        { trackerId: hWater.id, targetCount: hWater.targetCount },
        { trackerId: hRead.id, targetCount: hRead.targetCount },
      ],
      '2026-12-17'
    );

    // Only Walk (0 -> 1) and Water (3 -> 8) needed completion; Read (2 >= 1) untouched
    assert.equal(res.completedCount, 2);
    assert.equal(res.prevEntries.length, 2);

    const byId = new Map(res.entries.map((e) => [e.trackerId, e]));
    assert.equal(byId.get(hWalk.id)?.count, 1);
    assert.equal(byId.get(hWater.id)?.count, 8);
    assert.equal(byId.get(hWater.id)?.notes, '[mood:💧] Morning bottles');
    assert.equal(byId.get(hRead.id)?.count, 2);

    // Undo restores Walk back to deleted, Water back to 3 with its notes intact
    const undone = await undoBatchEntryMutations('2026-12-17', res.prevEntries);
    const afterUndoById = new Map(undone.entries.map((e) => [e.trackerId, e]));
    assert.equal(afterUndoById.get(hWalk.id), undefined);
    assert.equal(afterUndoById.get(hWater.id)?.count, 3);
    assert.equal(afterUndoById.get(hWater.id)?.notes, '[mood:💧] Morning bottles');
    assert.equal(afterUndoById.get(hRead.id)?.count, 2);
  });

  it('coordinates single step and batch check-in undo lifecycles and invalidation', async () => {
    const h1 = makeTracker({ id: 'h_1', title: 'Meditate', targetCount: 1 });
    const h2 = makeTracker({ id: 'h_2', title: 'Stretch', targetCount: 2 });
    await db.trackers.bulkPut([h1, h2]);

    const coordinator = createCheckInUndoCoordinator();

    // Batch check-in populates undo record with readable label
    const batchRes = await coordinator.batchCheckIn([h1, h2], '2026-12-17');
    assert.equal(batchRes.completedCount, 2);
    assert.ok(batchRes.undoRecord?.label?.includes('2 due habits'));
    assert.equal(coordinator.getUndo()?.batchRestores?.length, 2);

    // Invalidation when editing one of the batch entries for the same date clears undo
    coordinator.invalidateForEntry(h2.id, '2026-12-17');
    assert.equal(coordinator.getUndo(), null);

    // Step -1 on h2 records undo and restores count back on undo()
    const stepRes = await coordinator.step(h2, '2026-12-17', -1);
    assert.equal(stepRes.entry?.count, 1);
    assert.match(stepRes.undoRecord?.label ?? '', /Removed 1 check-in from Stretch/);

    const undone = await coordinator.undo();
    assert.ok(undone);
    assert.equal(undone.restoredEntry?.count, 2);
    assert.equal(coordinator.getUndo(), null);
  });

  it('exposes valid quick habit presets for faster creation', () => {
    assert.ok(QUICK_HABIT_PRESETS.length >= 4);
    const seenIds = new Set<string>();
    for (const preset of QUICK_HABIT_PRESETS) {
      assert.ok(preset.id.trim().length > 0);
      assert.ok(!seenIds.has(preset.id), `Duplicate preset id: ${preset.id}`);
      seenIds.add(preset.id);
      assert.ok(preset.title.trim().length > 0);
      assert.ok(['good', 'bad', 'misc'].includes(preset.type));
      assert.ok(['daily', 'weekly_quota', 'custom'].includes(preset.frequencyType));
      assert.ok(preset.targetDays.length > 0);
      assert.ok(preset.targetCount >= 1);
      assert.ok(preset.defaultFocusMinutes >= 5);
    }
  });

  it('maintains everyday UX polish controls across views, modals, and mobile nav', () => {
    const home = readSrc('src/components/HomeView.tsx');
    assert.match(home, /onStepCheckIn/);
    assert.match(home, /onBatchCompleteDue/);
    assert.match(home, /Complete Due/);
    assert.match(home, /queueFilter/);
    assert.match(home, /Jump to Current Month/);
    assert.match(home, /setViewYear\(todayDateObj\.getFullYear\(\)\)/);
    assert.match(home, /onDismissUndo/);
    assert.match(home, /SlidersHorizontal/);

    const history = readSrc('src/components/HistoryView.tsx');
    assert.match(history, /Reset Filters/);
    assert.match(history, /No Check-Ins Logged Yet/);
    assert.match(history, /No Matching Logs/);
    assert.match(history, /h-10 w-10/);

    const editor = readSrc('src/components/modals/HabitEditorModal.tsx');
    assert.match(editor, /QUICK_HABIT_PRESETS/);
    assert.match(editor, /autoFocus=\{isNew\}/);
    assert.match(editor, /\+3d/);
    assert.match(editor, /\+1w/);

    const sheet = readSrc('src/components/modals/DayDetailSheet.tsx');
    assert.match(sheet, /Clear \(0\)/);
    assert.match(sheet, /Set Target/);

    const nav = readSrc('src/components/NavShell.tsx');
    assert.match(nav, /onOpenFocus/);
    assert.match(nav, /Focusing/);

    const analytics = readSrc('src/components/AnalyticsView.tsx');
    assert.match(analytics, /Today & Calendar/);
    assert.match(analytics, /Create First Habit/);
  });
});
