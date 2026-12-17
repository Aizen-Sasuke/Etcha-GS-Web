import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildCsvExport,
  DEFAULT_PREFERENCES,
  parseBackupJson,
} from '../src/db/database';
import {
  collectPaginatedDocs,
  sanitizeTrackerForCloud,
  truncateUtf8Bytes,
} from '../src/services/cloudSync';
import { BackupPayload, HabitEntry, Tracker } from '../src/types/etcha';
import { isChunkLoadError } from '../src/utils/lazyWithRetry';
import { decodeSyncInput, generateSyncQrCode } from '../src/utils/syncLink';

function utf8Bytes(str: string): number {
  return Buffer.byteLength(str, 'utf8');
}

function makeTracker(overrides: Partial<Tracker> & { id: string }): Tracker {
  return {
    title: 'Habit',
    icon: '🌱',
    sortOrder: 0,
    accentColor: '#C32021',
    type: 'good',
    frequencyType: 'daily',
    targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
    targetCount: 1,
    timeOfDay: 'morning',
    weeklyTarget: 7,
    isArchived: false,
    reminderEnabled: false,
    reminderTime: '09:00',
    pausedUntilDate: null,
    defaultFocusMinutes: 25,
    ...overrides,
  };
}

describe('Phase 9 — Final QA & Launch Readiness Guards', () => {
  it('paginates Firestore pull batches with cursor progression without dropping tail records', async () => {
    const allDocs = Array.from({ length: 55 }, (_, i) => ({ id: `doc_${i + 1}` }));
    const calls: Array<string | null> = [];

    const fetched = await collectPaginatedDocs<{ id: string }>(
      async (cursor, pageSize) => {
        calls.push(cursor?.id ?? null);
        const startIdx = cursor
          ? allDocs.findIndex((d) => d.id === cursor.id) + 1
          : 0;
        return allDocs.slice(startIdx, startIdx + pageSize);
      },
      20
    );

    assert.equal(fetched.length, 55);
    assert.deepEqual(
      fetched.map((d) => d.id),
      allDocs.map((d) => d.id)
    );
    assert.deepEqual(calls, [null, 'doc_20', 'doc_40']);

    // Exact multiple of pageSize terminates cleanly after trailing empty batch
    const exactDocs = Array.from({ length: 40 }, (_, i) => ({ id: `exact_${i + 1}` }));
    const exactCalls: Array<string | null> = [];
    const exactFetched = await collectPaginatedDocs<{ id: string }>(
      async (cursor, pageSize) => {
        exactCalls.push(cursor?.id ?? null);
        const startIdx = cursor
          ? exactDocs.findIndex((d) => d.id === cursor.id) + 1
          : 0;
        return exactDocs.slice(startIdx, startIdx + pageSize);
      },
      20
    );
    assert.equal(exactFetched.length, 40);
    assert.deepEqual(exactCalls, [null, 'exact_20', 'exact_40']);
  });

  it('truncates multi-byte CJK and emoji fields strictly within Firestore UTF-8 byte limits without splitting surrogates', () => {
    const cjkTitle = '習慣'.repeat(120); // 240 chars = 720 UTF-8 bytes
    const emojiIcon = '🏋️‍♂️🔥🌱💧🧘‍♂️🚀✨'.repeat(3);

    const truncatedTitle = truncateUtf8Bytes(cjkTitle, 200);
    assert.ok(utf8Bytes(truncatedTitle) <= 200);
    assert.ok(!/\uFFFD/.test(Buffer.from(truncatedTitle, 'utf8').toString('utf8')));

    // Verify no lone UTF-16 surrogates
    for (let i = 0; i < truncatedTitle.length; i++) {
      const code = truncatedTitle.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = truncatedTitle.charCodeAt(i + 1);
        assert.ok(next >= 0xdc00 && next <= 0xdfff, 'High surrogate must be paired');
        i++;
      }
    }

    const sanitized = sanitizeTrackerForCloud(
      makeTracker({
        id: '習慣_'.repeat(30),
        title: cjkTitle,
        icon: emojiIcon,
      }),
      Date.now(),
      'web-dev-1'
    );

    assert.ok(utf8Bytes(sanitized.id) >= 1 && utf8Bytes(sanitized.id) <= 128);
    assert.ok(utf8Bytes(sanitized.title) >= 1 && utf8Bytes(sanitized.title) <= 200);
    assert.ok(utf8Bytes(sanitized.icon) >= 1 && utf8Bytes(sanitized.icon) <= 32);
    assert.ok(utf8Bytes(sanitized.targetDays) <= 64);
    assert.ok(utf8Bytes(sanitized.reminderTime) <= 16);
  });

  it('escapes spreadsheet formula prefixes and CR characters safely in CSV exports', () => {
    const trackers: Tracker[] = [
      makeTracker({ id: '=evil_id', title: '+Daily Walk' }),
    ];
    const entries: HabitEntry[] = [
      {
        trackerId: '=evil_id',
        dateString: '2026-06-10',
        count: 2,
        timestamp: 1700000000000,
        notes: '=HYPERLINK("https://example.com","click")\rline2',
      },
      {
        trackerId: '=evil_id',
        dateString: '2026-06-09',
        count: 1,
        timestamp: 1699900000000,
        notes: '@cmd|calc',
      },
    ];

    const csv = buildCsvExport(trackers, entries);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'date,habit_id,habit_title,type,count,notes,timestamp');
    assert.ok(lines.some((l) => l.includes("'=evil_id")));
    assert.ok(lines.some((l) => l.includes("'+Daily Walk")));
    assert.ok(lines.some((l) => l.includes('"\'=HYPERLINK(""https://example.com"",""click"")\r')));
    assert.ok(lines.some((l) => l.includes("'@cmd|calc")));
  });

  it('preserves full tracker/entry/preference fidelity across QR sync code roundtrip and strips local runtime keys', async () => {
    const payload: BackupPayload = {
      app: 'Etcha',
      version: 3,
      exported_at: '2026-06-10T12:00:00.000Z',
      deviceName: 'Etcha QA Web',
      trackers: [
        makeTracker({
          id: 'h_focus',
          title: 'Deep Focus',
          type: 'good',
          frequencyType: 'custom_days',
          targetDays: 'MON,WED,FRI',
          targetCount: 3,
          pausedRanges: [{ start: '2026-02-01', end: '2026-02-04' }],
          pausedDates: ['2026-03-10'],
          createdDate: '2026-01-01',
          defaultFocusMinutes: 45,
        }),
        makeTracker({
          id: 'h_archived',
          title: 'Old Habit',
          isArchived: true,
          type: 'bad',
        }),
      ],
      entries: [
        {
          trackerId: 'h_focus',
          dateString: '2026-06-01',
          count: 3,
          timestamp: 1780000000100,
          notes: '🔥 Felt energized',
        },
      ],
      preferences: {
        ...DEFAULT_PREFERENCES,
        selected_theme: 'aizen_honey',
        active_focus_session_json: '{"isRunning":true}',
        __sync_owner_uid: 'secret-uid-123',
      },
    };

    const qrResult = await generateSyncQrCode(payload);
    assert.ok(qrResult.qrDataUrl);

    const decodedJson = await decodeSyncInput(qrResult.code);
    const parsed = parseBackupJson(decodedJson);

    assert.equal(parsed.payload.preferences.selected_theme, 'aizen_honey');
    assert.equal(parsed.payload.preferences.active_focus_session_json, undefined);
    assert.equal(parsed.payload.preferences.__sync_owner_uid, undefined);
    assert.equal(parsed.trackerCount, 2);
    assert.equal(parsed.entryCount, 1);
    const focusT = parsed.payload.trackers.find((t) => t.id === 'h_focus')!;
    assert.deepEqual(focusT.pausedRanges, [{ start: '2026-02-01', end: '2026-02-04' }]);
    assert.deepEqual(focusT.pausedDates, ['2026-03-10']);
    assert.equal(focusT.createdDate, '2026-01-01');
    assert.equal(focusT.defaultFocusMinutes, 45);
    assert.equal(parsed.payload.trackers.find((t) => t.id === 'h_archived')?.isArchived, true);
    assert.equal(parsed.payload.entries[0]?.notes, '🔥 Felt energized');
  });

  it('keeps initial App entry free of static Firebase imports and ensures accurate Drive backup copy', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(!appSrc.includes("from './services/cloudSync'"));
    assert.ok(!appSrc.includes("from './services/firebaseClient'"));
    assert.ok(!appSrc.includes("from 'firebase/"));

    const syncModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/modals/CrossDeviceSyncModal.tsx'),
      'utf8'
    );
    assert.ok(!/encrypted personal backups in Google Drive/i.test(syncModalSrc));

    assert.equal(
      isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/SettingsView.js')),
      true
    );
    assert.equal(isChunkLoadError(new Error('Network offline')), false);
  });
});
