import 'fake-indexeddb/auto';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackupPayload,
  db,
  initializeDatabase,
  parseBackupJson,
} from '../src/db/database';
import {
  decodeSyncInput,
  encodeSyncPayload,
  generateSyncQrCode,
  MAX_QR_CHARS,
} from '../src/utils/syncLink';
import { BackupPayload } from '../src/types/etcha';

function makePayload(entryCount = 2, noteLength = 20): BackupPayload {
  const entries = Array.from({ length: entryCount }, (_, idx) => {
    // Deterministic varied note text so large payloads remain non-trivial for gzip
    const chars = Array.from({ length: noteLength }, (__, j) =>
      String.fromCharCode(65 + ((idx * 17 + j * 31 + (j % 7) * 13) % 26))
    ).join('');
    return {
      id: idx + 1,
      trackerId: 'habit_1',
      dateString: `2026-01-${String((idx % 28) + 1).padStart(2, '0')}`,
      timestamp: 1700000000000 + idx,
      count: 1,
      notes: chars,
      updatedAt: 1700000000000 + idx,
    };
  });

  return {
    app: 'Etcha',
    version: 1,
    exported_at: '2026-12-15T00:00:00.000Z',
    trackers: [
      {
        id: 'habit_1',
        title: 'Daily Reading',
        icon: '📖',
        sortOrder: 0,
        accentColor: null,
        type: 'good',
        frequencyType: 'daily',
        targetDays: 'MON,TUE,WED,THU,FRI,SAT,SUN',
        targetCount: 1,
        timeOfDay: 'evening',
        weeklyTarget: 7,
        isArchived: false,
        reminderEnabled: false,
        reminderTime: '20:00',
        pausedUntilDate: null,
        defaultFocusMinutes: 25,
      },
    ],
    entries,
    preferences: { selected_theme: 'stone-editorial' },
  };
}

describe('syncLink QR generation and compression', () => {
  it('generates a client-side PNG QR data URL and round-trips url/code cleanly', async () => {
    const payload = makePayload(2, 24);
    const result = await generateSyncQrCode(payload);

    assert.equal(result.qrStatus, 'ready');
    assert.equal(result.qrSupported, true);
    assert.equal(result.qrMessage, null);
    assert.ok(result.qrDataUrl?.startsWith('data:image/png;base64,'));
    assert.equal(result.summary, '1 habits · 2 logs');

    const decodedFromUrl = await decodeSyncInput(result.url);
    const decodedFromCode = await decodeSyncInput(result.code);
    assert.deepEqual(JSON.parse(decodedFromUrl), payload);
    assert.deepEqual(JSON.parse(decodedFromCode), payload);
  });

  it('does not deadlock CompressionStream/DecompressionStream on large >128KB payloads and marks oversized gracefully', async () => {
    const largePayload = makePayload(900, 180);
    const start = Date.now();
    const result = await generateSyncQrCode(largePayload);
    const elapsedMs = Date.now() - start;

    assert.ok(elapsedMs < 3000, `Expected fast completion without stream deadlock, took ${elapsedMs}ms`);
    assert.equal(result.qrStatus, 'oversized');
    assert.equal(result.qrSupported, false);
    assert.equal(result.qrDataUrl, null);
    assert.ok(result.urlByteLength > MAX_QR_CHARS);
    assert.ok(result.qrMessage?.includes('exceeds single-QR limit'));
    assert.ok(result.qrMessage?.includes('Copy Sync Link'));

    // Link & code alternatives still decode accurately
    const roundTripped = JSON.parse(await decodeSyncInput(result.url));
    assert.equal(roundTripped.entries.length, 900);
    assert.equal(roundTripped.entries[899].notes, largePayload.entries[899].notes);
  });

  it('rejects invalid or malformed payloads cleanly', async () => {
    await assert.rejects(
      () => encodeSyncPayload(null as unknown as BackupPayload),
      /Invalid sync payload/
    );
    await assert.rejects(
      () =>
        generateSyncQrCode({
          app: 'Etcha',
          version: 1,
          exported_at: '',
          trackers: [],
          entries: null as unknown as BackupPayload['entries'],
          preferences: {},
        }),
      /Invalid sync payload/
    );
  });

  it('handles QR capacity errors from the QR encoder as oversized while preserving link and code', async () => {
    const payload = makePayload(2, 16);
    const result = await generateSyncQrCode(payload, {
      toDataUrl: async () => {
        throw new Error('The amount of data is too big to be stored in a QR Code');
      },
    });

    assert.equal(result.qrStatus, 'oversized');
    assert.equal(result.qrSupported, false);
    assert.equal(result.qrDataUrl, null);
    assert.ok(result.qrMessage?.includes('too dense'));
    assert.ok(result.url.includes('#etcha-sync='));
    assert.ok(result.code.length > 0);
  });

  it('falls back to client-side SVG QR when PNG rendering fails with a non-capacity error', async () => {
    const payload = makePayload(2, 16);
    const result = await generateSyncQrCode(payload, {
      toDataUrl: async () => {
        throw new Error('Canvas 2D context unavailable');
      },
      toSvgString: async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
    });

    assert.equal(result.qrStatus, 'ready');
    assert.equal(result.qrMessage, null);
    assert.ok(result.qrDataUrl?.startsWith('data:image/svg+xml;charset=utf-8,'));
  });

  it('throws a clear error when both PNG and SVG QR rendering fail', async () => {
    const payload = makePayload(2, 16);
    await assert.rejects(
      () =>
        generateSyncQrCode(payload, {
          toDataUrl: async () => {
            throw new Error('Canvas blocked');
          },
          toSvgString: async () => {
            throw new Error('SVG encoder failed');
          },
        }),
      /Could not render QR code \(SVG encoder failed\)\./
    );
  });

  it('generates a crisp QR code for a seeded starter database and preserves all records on import', async () => {
    await db.trackers.clear();
    await db.entries.clear();
    await db.preferences.clear();
    await initializeDatabase();

    const payload = await buildBackupPayload();
    const result = await generateSyncQrCode(payload);

    assert.equal(result.qrStatus, 'ready');
    assert.equal(result.qrSupported, true);
    assert.ok(result.qrDataUrl?.startsWith('data:image/png;base64,'));
    assert.ok(result.urlByteLength <= MAX_QR_CHARS);

    const decoded = await decodeSyncInput(result.url);
    const preview = parseBackupJson(decoded);
    assert.equal(preview.trackerCount, payload.trackers.length);
    assert.equal(preview.entryCount, payload.entries.length);
  });

  it('compacts redundant metadata so medium-large histories (>3KB raw URL) still generate a valid QR code', async () => {
    const base = makePayload(180, 28);
    // Add extra deviceIds/default properties to simulate a larger real-device export
    base.entries = base.entries.map((e, i) => ({
      ...e,
      dateString: `2026-${String((i % 9) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      deviceId: `dev_1234567890_${i}`,
      notes: i % 3 === 0 ? `Focused check-in #${i}` : null,
    }));

    const rawEncoded = await encodeSyncPayload(base, MAX_QR_CHARS);
    assert.ok(
      rawEncoded.urlByteLength > 1800,
      `Expected raw URL to be large enough to trigger compaction, got ${rawEncoded.urlByteLength}`
    );

    const result = await generateSyncQrCode(base);
    assert.equal(result.qrStatus, 'ready');
    assert.equal(result.qrSupported, true);
    assert.ok(result.qrDataUrl?.startsWith('data:image/png;base64,'));
    assert.ok(result.urlByteLength < rawEncoded.urlByteLength);

    const preview = parseBackupJson(await decodeSyncInput(result.url));
    assert.equal(preview.trackerCount, 1);
    assert.equal(preview.entryCount, 180);
  });
});
