import 'fake-indexeddb/auto';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBackupImport,
  buildBackupPayload,
  db,
  deleteHabitEntry,
  deleteTrackerAndEntries,
  parseBackupJson,
  quickCheckInEntry,
  saveJournalEntry,
  saveTrackerRecord,
  setPreference,
} from '../src/db/database';
import {
  CloudEntryRecord,
  CloudPreferenceRecord,
  CloudPullResult,
  CloudSyncTransport,
  CloudSyncUser,
  CloudTrackerRecord,
  CloudUserProfileDoc,
  createCloudSyncManager,
  toSafeCloudEntryDocId,
  toSafeCloudTrackerDocId,
} from '../src/services/cloudSync';
import {
  downloadDriveBackup,
  listDriveBackups,
  uploadDriveBackup,
} from '../src/services/googleDriveSync';
import { HabitEntry, Tracker } from '../src/types/etcha';

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  return {
    id: overrides.id ?? 'habit_walk',
    title: overrides.title ?? 'Morning Walk',
    icon: overrides.icon ?? '🌱',
    sortOrder: overrides.sortOrder ?? 0,
    accentColor: overrides.accentColor ?? null,
    type: overrides.type ?? 'good',
    frequencyType: overrides.frequencyType ?? 'daily',
    targetDays: overrides.targetDays ?? 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: overrides.targetCount ?? 1,
    timeOfDay: overrides.timeOfDay ?? 'morning',
    weeklyTarget: overrides.weeklyTarget ?? 7,
    isArchived: overrides.isArchived ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTime: overrides.reminderTime ?? '08:00',
    pausedUntilDate: overrides.pausedUntilDate ?? null,
    ...(overrides.pausedFromDate ? { pausedFromDate: overrides.pausedFromDate } : {}),
    ...(overrides.pausedRanges ? { pausedRanges: overrides.pausedRanges } : {}),
    ...(overrides.pausedDates ? { pausedDates: overrides.pausedDates } : {}),
    ...(overrides.createdDate ? { createdDate: overrides.createdDate } : {}),
    defaultFocusMinutes: overrides.defaultFocusMinutes ?? 25,
    ...(overrides.updatedAt ? { updatedAt: overrides.updatedAt } : {}),
  };
}

interface AccountBucket {
  profile: CloudUserProfileDoc | null;
  trackers: Map<string, CloudTrackerRecord>;
  entries: Map<string, CloudEntryRecord>;
  preferences: Map<string, CloudPreferenceRecord>;
}

class InMemoryCloudTransport implements CloudSyncTransport {
  accounts = new Map<string, AccountBucket>();
  failNextPullError: Error | null = null;
  failNextUpsertErrors: Error[] = [];

  private bucket(uid: string): AccountBucket {
    let b = this.accounts.get(uid);
    if (!b) {
      b = {
        profile: null,
        trackers: new Map(),
        entries: new Map(),
        preferences: new Map(),
      };
      this.accounts.set(uid, b);
    }
    return b;
  }

  async ensureUserProfile(
    user: CloudSyncUser,
    profile: Omit<CloudUserProfileDoc, 'ownerId'>
  ): Promise<void> {
    const b = this.bucket(user.uid);
    b.profile = { ownerId: user.uid, ...profile };
  }

  async pullAll(user: CloudSyncUser): Promise<CloudPullResult> {
    if (this.failNextPullError) {
      const err = this.failNextPullError;
      this.failNextPullError = null;
      throw err;
    }
    const b = this.bucket(user.uid);
    return {
      profile: b.profile ? { ...b.profile } : null,
      trackers: Array.from(b.trackers.values()).map((r) => ({
        ...r,
        tracker: r.tracker ? structuredClone(r.tracker) : null,
      })),
      entries: Array.from(b.entries.values()).map((r) => ({
        ...r,
        entry: r.entry ? { ...r.entry } : null,
      })),
      preferences: Array.from(b.preferences.values()).map((r) => ({ ...r })),
    };
  }

  async upsertTracker(
    user: CloudSyncUser,
    tracker: Tracker,
    updatedAt: number,
    deviceId: string
  ): Promise<void> {
    if (this.failNextUpsertErrors.length > 0) {
      throw this.failNextUpsertErrors.shift()!;
    }
    const b = this.bucket(user.uid);
    b.trackers.set(tracker.id, {
      docId: toSafeCloudTrackerDocId(tracker.id),
      id: tracker.id,
      deleted: false,
      deletedAt: null,
      updatedAt,
      deviceId,
      tracker: structuredClone(tracker),
    });
  }

  async deleteTracker(
    user: CloudSyncUser,
    trackerId: string,
    deletedAt: number,
    deviceId: string
  ): Promise<void> {
    if (this.failNextUpsertErrors.length > 0) {
      throw this.failNextUpsertErrors.shift()!;
    }
    const b = this.bucket(user.uid);
    b.trackers.set(trackerId, {
      docId: toSafeCloudTrackerDocId(trackerId),
      id: trackerId,
      deleted: true,
      deletedAt,
      updatedAt: deletedAt,
      deviceId,
      tracker: null,
    });
  }

  async upsertEntry(
    user: CloudSyncUser,
    entry: HabitEntry,
    updatedAt: number,
    deviceId: string
  ): Promise<void> {
    if (this.failNextUpsertErrors.length > 0) {
      throw this.failNextUpsertErrors.shift()!;
    }
    const b = this.bucket(user.uid);
    const key = `${entry.trackerId}__${entry.dateString}`;
    b.entries.set(key, {
      docId: toSafeCloudEntryDocId(entry.trackerId, entry.dateString),
      key,
      trackerId: entry.trackerId,
      dateString: entry.dateString,
      deleted: false,
      deletedAt: null,
      updatedAt,
      deviceId,
      entry: { ...entry, updatedAt, deviceId },
    });
  }

  async deleteEntry(
    user: CloudSyncUser,
    trackerId: string,
    dateString: string,
    deletedAt: number,
    deviceId: string
  ): Promise<void> {
    if (this.failNextUpsertErrors.length > 0) {
      throw this.failNextUpsertErrors.shift()!;
    }
    const b = this.bucket(user.uid);
    const key = `${trackerId}__${dateString}`;
    b.entries.set(key, {
      docId: toSafeCloudEntryDocId(trackerId, dateString),
      key,
      trackerId,
      dateString,
      deleted: true,
      deletedAt,
      updatedAt: deletedAt,
      deviceId,
      entry: null,
    });
  }

  async upsertPreference(
    user: CloudSyncUser,
    key: string,
    value: string,
    updatedAt: number,
    deviceId: string
  ): Promise<void> {
    const b = this.bucket(user.uid);
    b.preferences.set(key, {
      key,
      value,
      deleted: false,
      deletedAt: null,
      updatedAt,
      deviceId,
    });
  }
}

async function resetAllDbTables() {
  await db.transaction(
    'rw',
    [
      db.trackers,
      db.entries,
      db.preferences,
      db.snapshots,
      db.syncQueue,
      db.tombstones,
      db.syncBaselines,
      db.syncConflicts,
    ],
    async () => {
      await db.entries.clear();
      await db.trackers.clear();
      await db.preferences.clear();
      await db.snapshots.clear();
      await db.syncQueue.clear();
      await db.tombstones.clear();
      await db.syncBaselines.clear();
      await db.syncConflicts.clear();
    }
  );
}

const USER_A: CloudSyncUser = {
  uid: 'user_alpha_111',
  email: 'alpha@example.com',
  displayName: 'Alpha User',
  emailVerified: true,
};

const USER_B: CloudSyncUser = {
  uid: 'user_beta_222',
  email: 'beta@example.com',
  displayName: 'Beta User',
  emailVerified: true,
};

describe('Phase 3 — Sync & Backup Reliability', () => {
  beforeEach(async () => {
    await resetAllDbTables();
  });

  it('queues mutations while offline and flushes reliably upon reconnect without reporting synced early', async () => {
    const transport = new InMemoryCloudTransport();
    let online = true;
    const manager = createCloudSyncManager({
      transport,
      getOnlineStatus: () => online,
    });
    manager.start();

    try {
      await manager.setUser(USER_A);

      // Go offline and make multiple edits & a deletion
      online = false;
      manager.setOnlineStatus(false);

      const walk = makeTracker({ id: 'walk', title: 'Morning Walk', targetCount: 2 });
      const read = makeTracker({ id: 'read', title: 'Read 20m', sortOrder: 1 });
      await saveTrackerRecord(walk);
      await saveTrackerRecord(read);
      await quickCheckInEntry('walk', '2026-12-10');
      await saveJournalEntry('walk', '2026-12-10', 'Felt great after rain');
      const { entries } = await quickCheckInEntry('read', '2026-12-10');
      const readEntry = entries.find((e) => e.trackerId === 'read')!;
      await deleteHabitEntry(readEntry.id!);

      // Wait briefly for microtasks
      await new Promise((r) => setTimeout(r, 20));

      const offlineSnap = manager.getSnapshot();
      assert.equal(offlineSnap.state, 'offline_queued');
      assert.ok(offlineSnap.pendingCount >= 4);
      assert.equal(transport.accounts.get(USER_A.uid)?.trackers.size ?? 0, 0);

      // Reconnect -> automatically flushes outbox cleanly
      online = true;
      manager.setOnlineStatus(true);
      await new Promise((r) => setTimeout(r, 40));
      const syncedSnap = await manager.syncNow();

      assert.equal(syncedSnap.state, 'synced');
      assert.equal(syncedSnap.pendingCount, 0);
      assert.equal(syncedSnap.lastError, null);

      const cloudBucket = transport.accounts.get(USER_A.uid)!;
      assert.equal(cloudBucket.trackers.get('walk')?.tracker?.title, 'Morning Walk');
      assert.equal(cloudBucket.entries.get('walk__2026-12-10')?.entry?.count, 1);
      assert.match(
        cloudBucket.entries.get('walk__2026-12-10')?.entry?.notes ?? '',
        /Felt great after rain/
      );
      // Deleted entry propagated as tombstone so another device won't resurrect it
      assert.equal(cloudBucket.entries.get('read__2026-12-10')?.deleted, true);
    } finally {
      manager.stop();
    }
  });

  it('retains failed queue items with retry backoff and honest error status, then recovers on retry', async () => {
    const transport = new InMemoryCloudTransport();
    const manager = createCloudSyncManager({
      transport,
      getOnlineStatus: () => true,
    });
    manager.start();

    try {
      await manager.setUser(USER_A);

      const habit = makeTracker({ id: 'meditate', title: 'Meditate' });
      await saveTrackerRecord(habit);

      transport.failNextUpsertErrors.push(new Error('network timed out'));

      const failedSnap = await manager.syncNow({ force: true });
      assert.equal(failedSnap.state, 'error');
      assert.ok(failedSnap.pendingCount >= 1);
      assert.ok(failedSnap.lastError);

      const queued = await db.syncQueue.get('tracker:meditate');
      assert.ok(queued);
      assert.equal(queued.retryCount, 1);
      assert.ok(queued.nextRetryAt > Date.now());

      // Retry succeeds when cloud connection recovers
      const recoveredSnap = await manager.syncNow({ force: true });
      assert.equal(recoveredSnap.state, 'synced');
      assert.equal(recoveredSnap.pendingCount, 0);
      assert.equal(recoveredSnap.lastError, null);
      assert.equal(
        transport.accounts.get(USER_A.uid)?.trackers.get('meditate')?.tracker?.title,
        'Meditate'
      );
    } finally {
      manager.stop();
    }
  });

  it('auto-merges non-overlapping cross-device edits and surfaces conflicts without silent overwrites', async () => {
    const transport = new InMemoryCloudTransport();
    const manager = createCloudSyncManager({
      transport,
      getOnlineStatus: () => true,
    });
    manager.start();

    try {
      await manager.setUser(USER_A);

      // Establish baseline on both local and cloud
      const baseHabit = makeTracker({
        id: 'journal',
        title: 'Daily Journal',
        weeklyTarget: 5,
        createdDate: '2026-12-01',
        pausedRanges: [{ start: '2026-12-02', end: '2026-12-03' }],
      });
      await saveTrackerRecord(baseHabit);
      await quickCheckInEntry('journal', '2026-12-05');
      await manager.syncNow({ force: true });

      const bucket = transport.accounts.get(USER_A.uid)!;
      const cloudTrackerRec = bucket.trackers.get('journal')!;

      // 1. Non-overlapping edit: Local changes title; Cloud changes weeklyTarget & adds pause range
      await saveTrackerRecord({
        ...baseHabit,
        title: 'Evening Reflection',
      });
      const futureRemoteTs = Date.now() + 5000;
      bucket.trackers.set('journal', {
        ...cloudTrackerRec,
        updatedAt: futureRemoteTs,
        deviceId: 'other_phone',
        tracker: {
          ...cloudTrackerRec.tracker!,
          weeklyTarget: 6,
          pausedRanges: [
            { start: '2026-12-02', end: '2026-12-03' },
            { start: '2026-12-10', end: '2026-12-11' },
          ],
          updatedAt: futureRemoteTs,
        },
      });

      const mergedSnap = await manager.syncNow({ force: true });
      assert.equal(mergedSnap.state, 'synced');
      assert.equal(mergedSnap.conflictCount, 0);

      const mergedLocal = await db.trackers.get('journal');
      assert.equal(mergedLocal?.title, 'Evening Reflection');
      assert.equal(mergedLocal?.weeklyTarget, 6);
      assert.equal(mergedLocal?.pausedRanges?.length, 2);

      // 2. Conflicting entry edit: both devices modify notes/count on same date concurrently
      await saveJournalEntry('journal', '2026-12-05', 'Local desktop note');
      const futureEntryTs = Date.now() + 10000;
      bucket.entries.set('journal__2026-12-05', {
        docId: toSafeCloudEntryDocId('journal', '2026-12-05'),
        key: 'journal__2026-12-05',
        trackerId: 'journal',
        dateString: '2026-12-05',
        deleted: false,
        deletedAt: null,
        updatedAt: futureEntryTs,
        deviceId: 'other_phone',
        entry: {
          trackerId: 'journal',
          dateString: '2026-12-05',
          count: 3,
          timestamp: futureEntryTs,
          notes: 'Mobile check-in note',
          updatedAt: futureEntryTs,
        },
      });

      const conflictSnap = await manager.syncNow({ force: true });
      assert.equal(conflictSnap.state, 'conflict');
      assert.equal(conflictSnap.conflictCount, 1);

      const conflicts = await manager.listConflicts();
      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].entityType, 'entry');

      // Resolving with 'merge' keeps max(count) AND preserves both notes cleanly
      await manager.resolveConflict(conflicts[0].id, 'merge');

      const postResolveSnap = manager.getSnapshot();
      assert.equal(postResolveSnap.state, 'synced');
      assert.equal(postResolveSnap.conflictCount, 0);

      const finalLocalEntry = await db.entries
        .where('[trackerId+dateString]')
        .equals(['journal', '2026-12-05'])
        .first();
      assert.equal(finalLocalEntry?.count, 3);
      assert.match(finalLocalEntry?.notes ?? '', /Local desktop note/);
      assert.match(finalLocalEntry?.notes ?? '', /Mobile check-in note/);
    } finally {
      manager.stop();
    }
  });

  it('propagates cloud deletions cleanly and surfaces delete-vs-edit conflicts instead of resurrecting deleted items', async () => {
    const transport = new InMemoryCloudTransport();
    const manager = createCloudSyncManager({
      transport,
      getOnlineStatus: () => true,
    });
    manager.start();

    try {
      await manager.setUser(USER_A);

      const h1 = makeTracker({ id: 'h1', title: 'Habit One' });
      const h2 = makeTracker({ id: 'h2', title: 'Habit Two' });
      await saveTrackerRecord(h1);
      await saveTrackerRecord(h2);
      await quickCheckInEntry('h1', '2026-12-08');
      await manager.syncNow({ force: true });

      const bucket = transport.accounts.get(USER_A.uid)!;
      const remoteDeleteTs = Date.now() + 5000;

      // h1 deleted on remote with NO local edits -> deleted locally without resurrection
      bucket.trackers.set('h1', {
        docId: 'h1',
        id: 'h1',
        deleted: true,
        deletedAt: remoteDeleteTs,
        updatedAt: remoteDeleteTs,
        deviceId: 'other_device',
        tracker: null,
      });

      // h2 edited locally AND deleted remotely -> explicit conflict!
      await saveTrackerRecord({ ...h2, title: 'Habit Two Edited Locally' });
      bucket.trackers.set('h2', {
        docId: 'h2',
        id: 'h2',
        deleted: true,
        deletedAt: remoteDeleteTs,
        updatedAt: remoteDeleteTs,
        deviceId: 'other_device',
        tracker: null,
      });

      const snap = await manager.syncNow({ force: true });
      assert.equal(snap.state, 'conflict');
      assert.equal(snap.conflictCount, 1);

      // h1 and its orphan entry were removed locally
      assert.equal(await db.trackers.get('h1'), undefined);
      assert.equal(
        (await db.entries.where('trackerId').equals('h1').toArray()).length,
        0
      );

      // h2 was NOT silently deleted because it had local changes
      assert.equal(
        (await db.trackers.get('h2'))?.title,
        'Habit Two Edited Locally'
      );

      // User chooses to keep local edit of h2 -> restores h2 in cloud cleanly
      await manager.resolveConflict('tracker:h2', 'local');
      assert.equal(manager.getSnapshot().state, 'synced');
      assert.equal(
        bucket.trackers.get('h2')?.tracker?.title,
        'Habit Two Edited Locally'
      );
      assert.equal(bucket.trackers.get('h2')?.deleted, false);
    } finally {
      manager.stop();
    }
  });

  it('isolates accounts on user switch, protects local data from leakage, and saves a local safety snapshot', async () => {
    const transport = new InMemoryCloudTransport();
    const manager = createCloudSyncManager({
      transport,
      getOnlineStatus: () => true,
    });
    manager.start();

    try {
      // User A signs in and creates private habit data
      await manager.setUser(USER_A);
      await saveTrackerRecord(makeTracker({ id: 'alpha_secret', title: 'Alpha Habit' }));
      await quickCheckInEntry('alpha_secret', '2026-12-09');
      await manager.syncNow({ force: true });

      // Populate User B's remote account with different data
      const now = Date.now();
      transport.accounts.set(USER_B.uid, {
        profile: {
          ownerId: USER_B.uid,
          email: USER_B.email,
          displayName: USER_B.displayName,
          deviceId: 'beta_device',
          lastSyncAt: now,
          appVersion: 3,
        },
        trackers: new Map([
          [
            'beta_only',
            {
              docId: 'beta_only',
              id: 'beta_only',
              deleted: false,
              deletedAt: null,
              updatedAt: now,
              deviceId: 'beta_device',
              tracker: makeTracker({ id: 'beta_only', title: 'Beta Habit', updatedAt: now }),
            },
          ],
        ]),
        entries: new Map(),
        preferences: new Map(),
      });

      // Sign out A, sign in B on the same browser
      await manager.setUser(null);
      await manager.setUser(USER_B);

      const mismatchSnap = manager.getSnapshot();
      assert.equal(mismatchSnap.state, 'account_mismatch');
      assert.equal(mismatchSnap.accountMismatch?.previousUid, USER_A.uid);
      assert.equal(mismatchSnap.accountMismatch?.incomingUid, USER_B.uid);

      // Verify User A's habit NEVER leaked into User B's cloud account!
      assert.equal(
        transport.accounts.get(USER_B.uid)?.trackers.has('alpha_secret'),
        false
      );

      // Confirm account switch -> creates snapshot of User A, clears old data, pulls User B
      await manager.confirmAccountSwitch();
      assert.equal(manager.getSnapshot().state, 'synced');
      assert.equal(await db.trackers.get('alpha_secret'), undefined);
      assert.equal((await db.trackers.get('beta_only'))?.title, 'Beta Habit');

      const snapshots = await db.snapshots.toArray();
      assert.equal(snapshots.length, 1);
      assert.match(snapshots[0].payloadJson, /Alpha Habit/);
    } finally {
      manager.stop();
    }
  });

  it('validates backups strictly, preserves pause/metadata integrity, creates pre-replace safety snapshots, and merges notes safely', async () => {
    // Reject malformed, empty, and impossible calendar dates
    assert.throws(() => parseBackupJson('not json'), /Invalid JSON/);
    assert.throws(() => parseBackupJson('{}'), /Unrecognized backup format/);
    assert.throws(
      () =>
        parseBackupJson(
          JSON.stringify({ app: 'EtchaHabitBackup', version: 3, trackers: [], entries: [], preferences: {} })
        ),
      /empty/
    );

    const backupWithInvalidDatesAndZeroOrder = JSON.stringify({
      app: 'EtchaHabitBackup',
      version: 3,
      exported_at: '2026-12-15T10:00:00.000Z',
      trackers: [
        {
          id: 't_zero',
          title: 'Zero Sort Habit',
          sortOrder: 0,
          weeklyTarget: 'not-a-number',
          createdDate: '2025-01-10',
          pausedFromDate: '2026-06-01',
          pausedUntilDate: '2026-06-05',
          pausedRanges: [{ start: '2026-06-01', end: '2026-06-05' }],
          pausedDates: ['2026-06-10'],
        },
      ],
      entries: [
        { trackerId: 't_zero', dateString: '2026-02-30', count: 1 }, // invalid leap/Feb date -> skipped
        { trackerId: 't_zero', dateString: '2026-02-28', count: 2, notes: 'Incoming note' },
      ],
      preferences: {
        selected_theme: 'frosted_glacier',
        __sync_owner_uid: 'should_not_import',
      },
    });

    const preview = parseBackupJson(backupWithInvalidDatesAndZeroOrder);
    assert.equal(preview.trackerCount, 1);
    assert.equal(preview.entryCount, 1);
    assert.equal(preview.skippedEntries, 1);
    assert.ok(preview.checksum);
    assert.equal(preview.payload.trackers[0].sortOrder, 0);
    assert.equal(preview.payload.trackers[0].weeklyTarget, 7);
    assert.equal(preview.payload.trackers[0].createdDate, '2025-01-10');
    assert.equal(preview.payload.trackers[0].pausedFromDate, '2026-06-01');
    assert.equal(preview.payload.preferences.__sync_owner_uid, undefined);

    // Seed existing data with earlier createdDate & existing journal note on 2026-02-28
    await saveTrackerRecord(
      makeTracker({
        id: 't_zero',
        title: 'Zero Sort Habit',
        createdDate: '2024-05-01',
        pausedRanges: [{ start: '2025-12-01', end: '2025-12-02' }],
      })
    );
    await saveJournalEntry('t_zero', '2026-02-28', 'Existing local note');

    // Merge import preserves earliest createdDate, merges pause ranges, and preserves BOTH notes
    await applyBackupImport(preview.payload, 'merge');

    const mergedTracker = await db.trackers.get('t_zero');
    assert.equal(mergedTracker?.createdDate, '2024-05-01');
    assert.equal(mergedTracker?.pausedRanges?.length, 2);

    const mergedEntry = await db.entries
      .where('[trackerId+dateString]')
      .equals(['t_zero', '2026-02-28'])
      .first();
    assert.equal(mergedEntry?.count, 2);
    assert.match(mergedEntry?.notes ?? '', /Existing local note/);
    assert.match(mergedEntry?.notes ?? '', /Incoming note/);

    // Replace import automatically creates a local safety snapshot beforehand
    await saveTrackerRecord(makeTracker({ id: 'extra_to_keep_in_snapshot', title: 'Keep In Snapshot' }));
    await applyBackupImport(preview.payload, 'replace');

    assert.equal(await db.trackers.get('extra_to_keep_in_snapshot'), undefined);
    const snapshots = await db.snapshots.toArray();
    assert.equal(snapshots.length, 1);
    assert.match(snapshots[0].payloadJson, /Keep In Snapshot/);

    // Verify exported backup excludes __sync_* keys
    await setPreference('selected_theme', 'obsidian_magma');
    const exported = await buildBackupPayload();
    assert.equal(exported.preferences.selected_theme, 'obsidian_magma');
    assert.equal(
      Object.keys(exported.preferences).some((k) => k.startsWith('__sync_')),
      false
    );
  });

  it('handles Google Drive transient retries, 401 expiry without retry, and timeouts cleanly', async () => {
    // 1. Transient 503 retries and succeeds
    let listAttempts = 0;
    const files = await listDriveBackups('token_ok', {
      retryDelayMs: 1,
      maxRetries: 2,
      fetchImpl: async () => {
        listAttempts++;
        if (listAttempts === 1) {
          return new Response(
            JSON.stringify({ error: { message: 'Backend Error' } }),
            { status: 503 }
          );
        }
        return new Response(
          JSON.stringify({
            files: [
              { id: 'f1', name: 'etcha-cloud-backup.json', modifiedTime: '2026-12-15T00:00:00Z' },
            ],
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(listAttempts, 2);
    assert.equal(files.length, 1);

    // 2. 401 fails immediately without retrying
    let authAttempts = 0;
    await assert.rejects(
      () =>
        downloadDriveBackup('expired_token', 'f1', {
          retryDelayMs: 1,
          maxRetries: 2,
          fetchImpl: async () => {
            authAttempts++;
            return new Response(
              JSON.stringify({ error: { message: 'Invalid Credentials' } }),
              { status: 401 }
            );
          },
        }),
      /authorization expired \(401\)/
    );
    assert.equal(authAttempts, 1);

    // 3. Slow request triggers AbortController timeout and reports clear error
    await assert.rejects(
      () =>
        uploadDriveBackup(
          'token_ok',
          {
            app: 'EtchaHabitBackup',
            version: 3,
            exported_at: '2026-12-15T00:00:00.000Z',
            trackers: [],
            entries: [],
            preferences: {},
          },
          undefined,
          {
            timeoutMs: 15,
            maxRetries: 0,
            retryDelayMs: 1,
            fetchImpl: (_url, init) =>
              new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                  const err = new Error('The operation was aborted.');
                  err.name = 'AbortError';
                  reject(err);
                });
              }),
          }
        ),
      /timed out/
    );
  });
});
