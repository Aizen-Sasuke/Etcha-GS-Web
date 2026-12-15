import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCheckInUndoCoordinator,
  db,
  deleteHabitEntry,
  deleteTrackerAndEntries,
  quickCheckInEntry,
  saveJournalEntry,
} from '../src/db/database';
import { HabitEntry, Tracker } from '../src/types/etcha';
import { formatNotesWithMood, parseMoodFromNotes } from '../src/utils/habits';
import {
  cancelDeleteTarget,
  confirmDeleteTarget,
  initialDeleteState,
  requestDeleteTarget,
} from '../src/utils/deleteConfirmation';

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  return {
    id: overrides.id ?? 'habit_water',
    title: overrides.title ?? 'Hydration',
    icon: overrides.icon ?? '💧',
    sortOrder: overrides.sortOrder ?? 0,
    accentColor: overrides.accentColor ?? null,
    type: overrides.type ?? 'good',
    frequencyType: overrides.frequencyType ?? 'daily',
    targetDays: overrides.targetDays ?? 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: overrides.targetCount ?? 8,
    timeOfDay: overrides.timeOfDay ?? 'anytime',
    weeklyTarget: overrides.weeklyTarget ?? 7,
    isArchived: overrides.isArchived ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTime: overrides.reminderTime ?? '09:00',
    pausedUntilDate: overrides.pausedUntilDate ?? null,
    defaultFocusMinutes: overrides.defaultFocusMinutes ?? 25,
  };
}

async function resetDb() {
  await db.transaction('rw', db.trackers, db.entries, db.preferences, db.snapshots, async () => {
    await db.entries.clear();
    await db.trackers.clear();
    await db.preferences.clear();
    await db.snapshots.clear();
  });
}

describe('Phase 1 — Data Integrity & Safe Mutations', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('produces exactly five increments across five rapid concurrent check-ins', async () => {
    const hydration = makeTracker({ id: 'water', title: 'Hydration', targetCount: 8 });
    await db.trackers.put(hydration);
    const coordinator = createCheckInUndoCoordinator();
    const dateString = '2026-12-13';

    const results = await Promise.all([
      coordinator.checkIn(hydration, dateString),
      coordinator.checkIn(hydration, dateString),
      coordinator.checkIn(hydration, dateString),
      coordinator.checkIn(hydration, dateString),
      coordinator.checkIn(hydration, dateString),
    ]);

    assert.deepEqual(
      results.map((r) => r.entry.count),
      [1, 2, 3, 4, 5]
    );

    const persisted = await db.entries
      .where('[trackerId+dateString]')
      .equals([hydration.id, dateString])
      .toArray();
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].count, 5);
  });

  it('restores the exact previous database state on Undo', async () => {
    const walk = makeTracker({ id: 'walk', title: 'Morning Walk', targetCount: 1 });
    await db.trackers.put(walk);
    const coordinator = createCheckInUndoCoordinator();
    const date1 = '2026-12-13';

    // 1. Check in from empty -> Undo deletes entry completely
    await coordinator.checkIn(walk, date1);
    assert.equal((await db.entries.toArray()).length, 1);

    const undoEmpty = await coordinator.undo();
    assert.ok(undoEmpty);
    assert.equal(undoEmpty.restoredEntry, null);
    assert.equal((await db.entries.toArray()).length, 0);

    // Double-undo is a safe no-op
    assert.equal(await coordinator.undo(), null);

    // 2. Pre-existing entry with count, mood, notes, and timestamp -> check-in -> Undo restores exact prior state
    const date2 = '2026-12-12';
    const originalNotes = formatNotesWithMood('⚡', 'Strong pace');
    const originalTimestamp = 1700000000123;
    const preId = await db.entries.add({
      trackerId: walk.id,
      dateString: date2,
      count: 2,
      notes: originalNotes,
      timestamp: originalTimestamp,
    });

    await coordinator.checkIn(walk, date2, '😊');
    const afterCheckIn = await db.entries
      .where('[trackerId+dateString]')
      .equals([walk.id, date2])
      .first();
    assert.equal(afterCheckIn?.count, 3);

    await coordinator.undo();
    const afterUndo = await db.entries
      .where('[trackerId+dateString]')
      .equals([walk.id, date2])
      .first();
    assert.ok(afterUndo);
    assert.equal(afterUndo.id, preId);
    assert.equal(afterUndo.count, 2);
    assert.equal(afterUndo.notes, originalNotes);
    assert.equal(afterUndo.timestamp, originalTimestamp);

    // 3. Rapid 5 check-ins followed by Undo restores count = 4 (state immediately preceding 5th check-in)
    const water = makeTracker({ id: 'water', title: 'Hydration', targetCount: 8 });
    await db.trackers.put(water);
    const date3 = '2026-12-14';

    await Promise.all([
      coordinator.checkIn(water, date3),
      coordinator.checkIn(water, date3),
      coordinator.checkIn(water, date3),
      coordinator.checkIn(water, date3),
      coordinator.checkIn(water, date3),
    ]);
    await coordinator.undo();
    const waterAfterUndo = await db.entries
      .where('[trackerId+dateString]')
      .equals([water.id, date3])
      .first();
    assert.equal(waterAfterUndo?.count, 4);
  });

  it('prevents concurrent Undo and check-in from interleaving or corrupting entries', async () => {
    const water = makeTracker({ id: 'water', title: 'Hydration', targetCount: 8 });
    await db.trackers.put(water);
    const coordinator = createCheckInUndoCoordinator();
    const dateString = '2026-12-13';

    await coordinator.checkIn(water, dateString); // count = 1

    // Trigger check-in #2 and Undo simultaneously before #2 settles
    const [checkIn2, undoAttempt] = await Promise.all([
      coordinator.checkIn(water, dateString),
      coordinator.undo(),
    ]);

    assert.equal(checkIn2.entry.count, 2);
    assert.equal(undoAttempt, null);

    const stored = await db.entries
      .where('[trackerId+dateString]')
      .equals([water.id, dateString])
      .first();
    assert.equal(stored?.count, 2);

    // Subsequent Undo cleanly restores count = 1
    await coordinator.undo();
    const afterUndo = await db.entries
      .where('[trackerId+dateString]')
      .equals([water.id, dateString])
      .first();
    assert.equal(afterUndo?.count, 1);
  });

  it('preserves count = 0 when saving journal notes for good and avoidance habits, and preserves existing entry counts', async () => {
    const goodHabit = makeTracker({ id: 'reading', title: 'Reading', type: 'good', targetCount: 1 });
    const badHabit = makeTracker({ id: 'smoke_free', title: 'Smoke-Free', type: 'bad', targetCount: 1 });
    await db.trackers.bulkPut([goodHabit, badHabit]);

    const dateString = '2026-12-13';
    const goodNotes = formatNotesWithMood('🧘', 'Planned evening chapters.');
    const badNotes = formatNotesWithMood('🎯', 'Stayed clean despite stress.');

    // Unlogged good habit journal save -> count must stay 0
    await saveJournalEntry(goodHabit.id, dateString, goodNotes);
    const goodEntry = await db.entries
      .where('[trackerId+dateString]')
      .equals([goodHabit.id, dateString])
      .first();
    assert.ok(goodEntry);
    assert.equal(goodEntry.count, 0);
    assert.equal(goodEntry.notes, goodNotes);

    // Unlogged avoidance habit journal save -> count must stay 0 (no relapse logged)
    await saveJournalEntry(badHabit.id, dateString, badNotes);
    const badEntry = await db.entries
      .where('[trackerId+dateString]')
      .equals([badHabit.id, dateString])
      .first();
    assert.ok(badEntry);
    assert.equal(badEntry.count, 0);
    assert.equal(badEntry.notes, badNotes);

    // Existing entry with count = 3 -> editing journal note & mood preserves count = 3
    const existingDate = '2026-12-10';
    await quickCheckInEntry(goodHabit.id, existingDate);
    await quickCheckInEntry(goodHabit.id, existingDate);
    await quickCheckInEntry(goodHabit.id, existingDate, '😊');

    const editedNotes = formatNotesWithMood('⚡', 'Updated reflection note');
    await saveJournalEntry(goodHabit.id, existingDate, editedNotes);
    const editedEntry = await db.entries
      .where('[trackerId+dateString]')
      .equals([goodHabit.id, existingDate])
      .first();
    assert.ok(editedEntry);
    assert.equal(editedEntry.count, 3);
    assert.deepEqual(parseMoodFromNotes(editedEntry.notes), {
      mood: '⚡',
      text: 'Updated reflection note',
    });
  });

  it('leaves all records untouched when History entry deletion is canceled, and deletes only the targeted entry when confirmed', async () => {
    const habit = makeTracker({ id: 'walk', title: 'Morning Walk' });
    await db.trackers.put(habit);

    const id1 = await db.entries.add({
      trackerId: habit.id,
      dateString: '2026-12-10',
      count: 1,
      notes: 'Keep me',
      timestamp: 1000,
    });
    const id2 = await db.entries.add({
      trackerId: habit.id,
      dateString: '2026-12-11',
      count: 2,
      notes: 'Delete me',
      timestamp: 2000,
    });

    const targetEntry = (await db.entries.get(id2))!;

    // Cancel path: request -> cancel -> confirmDeleteTarget is a no-op
    let state = initialDeleteState<HabitEntry>();
    state = requestDeleteTarget(state, targetEntry);
    assert.equal(state.pendingTarget?.id, id2);
    state = cancelDeleteTarget(state);
    assert.equal(state.pendingTarget, null);

    const canceledRes = await confirmDeleteTarget<HabitEntry>(state.pendingTarget, async (e) => {
      if (e.id !== undefined) await deleteHabitEntry(e.id);
    });
    assert.equal(canceledRes.confirmed, false);
    assert.equal((await db.entries.toArray()).length, 2);

    // Confirm path: deletes only id2
    state = requestDeleteTarget(state, targetEntry);
    const confirmedRes = await confirmDeleteTarget(state.pendingTarget, async (e) => {
      if (e.id !== undefined) await deleteHabitEntry(e.id);
    });
    assert.equal(confirmedRes.confirmed, true);
    assert.equal(confirmedRes.deleted, true);

    const remaining = await db.entries.toArray();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, id1);
    assert.equal(remaining[0].notes, 'Keep me');
  });

  it('preserves archived habit and its history when canceled, and removes only that habit and its entries when confirmed', async () => {
    const archivedHabit = makeTracker({
      id: 'archived_run',
      title: '5K Run',
      isArchived: true,
      sortOrder: 0,
    });
    const activeHabit = makeTracker({
      id: 'active_read',
      title: 'Reading',
      isArchived: false,
      sortOrder: 1,
    });
    await db.trackers.bulkPut([archivedHabit, activeHabit]);

    await db.entries.bulkAdd([
      {
        trackerId: archivedHabit.id,
        dateString: '2026-12-01',
        count: 1,
        notes: 'First 5k',
        timestamp: 1000,
      },
      {
        trackerId: archivedHabit.id,
        dateString: '2026-12-05',
        count: 1,
        notes: 'Second 5k',
        timestamp: 2000,
      },
      {
        trackerId: activeHabit.id,
        dateString: '2026-12-05',
        count: 1,
        notes: 'Chapter 3',
        timestamp: 3000,
      },
    ]);

    // Cancel path: preserves both tracker and all 3 entries
    let state = initialDeleteState<Tracker>();
    state = requestDeleteTarget(state, archivedHabit);
    assert.equal(state.pendingTarget?.id, archivedHabit.id);
    state = cancelDeleteTarget(state);
    assert.equal(state.pendingTarget, null);

    const canceledRes = await confirmDeleteTarget<Tracker>(state.pendingTarget, async (t) => {
      await deleteTrackerAndEntries(t.id);
    });
    assert.equal(canceledRes.confirmed, false);
    assert.equal((await db.trackers.toArray()).length, 2);
    assert.equal((await db.entries.toArray()).length, 3);

    // Confirm path: deletes archivedHabit + its 2 entries, leaving activeHabit + its entry intact
    state = requestDeleteTarget(state, archivedHabit);
    const confirmedRes = await confirmDeleteTarget(state.pendingTarget, async (t) => {
      await deleteTrackerAndEntries(t.id);
    });
    assert.equal(confirmedRes.confirmed, true);
    assert.equal(confirmedRes.deleted, true);

    const remainingTrackers = await db.trackers.toArray();
    const remainingEntries = await db.entries.toArray();
    assert.equal(remainingTrackers.length, 1);
    assert.equal(remainingTrackers[0].id, activeHabit.id);
    assert.equal(remainingEntries.length, 1);
    assert.equal(remainingEntries[0].trackerId, activeHabit.id);
    assert.equal(remainingEntries[0].notes, 'Chapter 3');
  });
});
