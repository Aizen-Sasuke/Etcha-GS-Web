import QRCode from 'qrcode';
import { BackupPayload } from '../types/etcha';

export const SYNC_HASH_PREFIX = 'etcha-sync=';
// QR Version 40 Error Correction Level L holds up to 2,953 bytes in byte mode.
export const MAX_QR_CHARS = 2950;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function runTransformStreamWithBackpressure(
  stream: TransformStream<Uint8Array, Uint8Array>,
  inputBytes: Uint8Array
): Promise<Uint8Array> {
  // Read side MUST be attached concurrently with write/close to avoid
  // Web Streams backpressure deadlocks on payloads larger than the buffer highWaterMark.
  const readPromise = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  const writePromise = (async () => {
    try {
      await writer.write(new Uint8Array(inputBytes));
      await writer.close();
    } catch (err) {
      await writer.abort(err).catch(() => {});
      throw err;
    }
  })();
  const [buf] = await Promise.all([readPromise, writePromise]);
  return new Uint8Array(buf);
}

async function compressGzip(inputBytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') {
    return null;
  }
  try {
    return await runTransformStreamWithBackpressure(
      new CompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>,
      inputBytes
    );
  } catch {
    return null;
  }
}

async function decompressGzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') {
    throw new Error('This browser cannot decompress gzip sync links.');
  }
  return runTransformStreamWithBackpressure(
    new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>,
    bytes
  );
}

export interface EncodedSyncPayload {
  url: string;
  code: string;
  compressed: boolean;
  qrSupported: boolean;
  urlByteLength: number;
}

export interface GeneratedSyncQrData extends EncodedSyncPayload {
  qrDataUrl: string | null;
  qrStatus: 'ready' | 'oversized';
  qrMessage: string | null;
  summary: string;
}

export interface GenerateSyncQrOptions {
  maxQrBytes?: number;
  toDataUrl?: (text: string) => Promise<string>;
  toSvgString?: (text: string) => Promise<string>;
}

async function encodeSerializableSyncObject(
  data: unknown,
  maxQrBytes = MAX_QR_CHARS
): Promise<EncodedSyncPayload> {
  const jsonText = JSON.stringify(data);
  if (!jsonText) {
    throw new Error('Unable to serialize sync payload.');
  }

  const encoder = new TextEncoder();
  const utf8 = encoder.encode(jsonText);
  const gzipped = await compressGzip(utf8);
  const code = gzipped
    ? `gz.${bytesToBase64Url(gzipped)}`
    : `raw.${bytesToBase64Url(utf8)}`;

  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  const url = `${baseUrl}#${SYNC_HASH_PREFIX}${code}`;
  const urlByteLength = encoder.encode(url).length;

  return {
    url,
    code,
    compressed: Boolean(gzipped),
    qrSupported: urlByteLength > 0 && urlByteLength <= maxQrBytes,
    urlByteLength,
  };
}

/**
 * Produces a smaller, 100% parseBackupJson-compatible sync object by stripping
 * local-only/derived metadata (id, deviceId, updatedAt, default tracker flags,
 * empty preferences) and grouping entries by trackerId.
 */
function compactSyncPayloadForQr(payload: BackupPayload): Record<string, unknown> {
  const entriesByTracker: Record<string, Array<Record<string, unknown>>> = {};
  for (const e of payload.entries) {
    const item: Record<string, unknown> = { date: e.dateString };
    if (e.count !== 1) item.count = e.count;
    if (e.notes) item.notes = e.notes;
    (entriesByTracker[e.trackerId] ??= []).push(item);
  }

  const trackers = payload.trackers.map((t, idx) => {
    const out: Record<string, unknown> = {
      id: t.id,
      title: t.title,
      icon: t.icon,
    };
    if (t.sortOrder !== idx) out.sortOrder = t.sortOrder;
    if (t.accentColor) out.accentColor = t.accentColor;
    if (t.type !== 'good') out.type = t.type;
    if (t.frequencyType !== 'daily') out.frequencyType = t.frequencyType;
    if (t.targetDays !== 'MON,TUE,WED,THU,FRI,SAT,SUN') out.targetDays = t.targetDays;
    if (t.targetCount !== 1) out.targetCount = t.targetCount;
    if (t.timeOfDay !== 'anytime') out.timeOfDay = t.timeOfDay;
    if (t.weeklyTarget !== 7) out.weeklyTarget = t.weeklyTarget;
    if (t.isArchived) out.isArchived = true;
    if (t.reminderEnabled) out.reminderEnabled = true;
    if (t.reminderTime !== '21:00') out.reminderTime = t.reminderTime;
    if (t.pausedUntilDate) out.pausedUntilDate = t.pausedUntilDate;
    if (t.pausedFromDate) out.pausedFromDate = t.pausedFromDate;
    if (t.pausedRanges && t.pausedRanges.length > 0) out.pausedRanges = t.pausedRanges;
    if (t.pausedDates && t.pausedDates.length > 0) out.pausedDates = t.pausedDates;
    if (t.createdDate) out.createdDate = t.createdDate;
    if (t.defaultFocusMinutes !== 25) out.defaultFocusMinutes = t.defaultFocusMinutes;
    return out;
  });

  const preferences: Record<string, string> = {};
  if (payload.preferences && typeof payload.preferences === 'object') {
    for (const [k, v] of Object.entries(payload.preferences)) {
      if (v !== '' && !k.startsWith('__sync_') && k !== 'active_focus_session_json') {
        preferences[k] = v;
      }
    }
  }

  return {
    app: payload.app || 'EtchaHabitBackup',
    version: payload.version || 3,
    exported_at: payload.exported_at,
    trackers,
    entries: entriesByTracker,
    preferences,
  };
}

export async function encodeSyncPayload(
  payload: BackupPayload,
  maxQrBytes = MAX_QR_CHARS
): Promise<EncodedSyncPayload> {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.trackers) ||
    !Array.isArray(payload.entries)
  ) {
    throw new Error('Invalid sync payload: habits and log entries lists are required.');
  }

  return encodeSerializableSyncObject(payload, maxQrBytes);
}

function isQrCapacityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('too big') || msg.includes('capacity') || msg.includes('overflow');
}

export async function generateSyncQrCode(
  payload: BackupPayload,
  options?: GenerateSyncQrOptions
): Promise<GeneratedSyncQrData> {
  const maxBytes = options?.maxQrBytes ?? MAX_QR_CHARS;
  let encoded = await encodeSyncPayload(payload, maxBytes);
  const summary = `${payload.trackers.length} habits · ${payload.entries.length} logs`;

  // Use lossless compact representation whenever raw payload approaches dense QR sizes
  // or exceeds maxBytes, keeping small payloads verbatim and larger histories scannable.
  if (encoded.urlByteLength > Math.min(maxBytes, 1400)) {
    const compacted = await encodeSerializableSyncObject(
      compactSyncPayloadForQr(payload),
      maxBytes
    );
    if (compacted.qrSupported && compacted.urlByteLength < encoded.urlByteLength) {
      encoded = compacted;
    }
  }

  if (!encoded.qrSupported) {
    return {
      ...encoded,
      qrDataUrl: null,
      qrStatus: 'oversized',
      qrMessage: `Sync payload (${encoded.urlByteLength.toLocaleString()} bytes) exceeds single-QR limit (${maxBytes.toLocaleString()} bytes). Use Copy Sync Link, Copy Sync Code, Cloud Sync, or Backup JSON instead.`,
      summary,
    };
  }

  const renderPng =
    options?.toDataUrl ??
    ((text: string) =>
      QRCode.toDataURL(text, {
        width: 360,
        margin: 2,
        color: { dark: '#131311', light: '#FFFFFF' },
        errorCorrectionLevel: 'L',
      }));

  const renderSvg =
    options?.toSvgString ??
    ((text: string) =>
      QRCode.toString(text, {
        type: 'svg',
        width: 360,
        margin: 2,
        color: { dark: '#131311', light: '#FFFFFF' },
        errorCorrectionLevel: 'L',
      }));

  try {
    const qrDataUrl = await renderPng(encoded.url);
    return {
      ...encoded,
      qrDataUrl,
      qrStatus: 'ready',
      qrMessage: null,
      summary,
    };
  } catch (pngErr) {
    if (isQrCapacityError(pngErr)) {
      return {
        ...encoded,
        qrSupported: false,
        qrDataUrl: null,
        qrStatus: 'oversized',
        qrMessage:
          'Sync payload is too dense for a scannable QR code. Use Copy Sync Link, Copy Sync Code, or Cloud Sync instead.',
        summary,
      };
    }

    // Fallback to client-side SVG QR if canvas PNG generation fails in a restricted WebView
    try {
      const svgText = await renderSvg(encoded.url);
      if (!svgText || !svgText.includes('<svg')) {
        throw new Error('Empty SVG output');
      }
      return {
        ...encoded,
        qrDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`,
        qrStatus: 'ready',
        qrMessage: null,
        summary,
      };
    } catch (svgErr) {
      if (isQrCapacityError(svgErr)) {
        return {
          ...encoded,
          qrSupported: false,
          qrDataUrl: null,
          qrStatus: 'oversized',
          qrMessage:
            'Sync payload is too dense for a scannable QR code. Use Copy Sync Link, Copy Sync Code, or Cloud Sync instead.',
          summary,
        };
      }
      const reason =
        svgErr instanceof Error
          ? svgErr.message
          : pngErr instanceof Error
          ? pngErr.message
          : 'Unknown QR rendering error';
      throw new Error(`Could not render QR code (${reason}).`);
    }
  }
}

export async function decodeSyncInput(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste a sync link or sync code first.');
  }

  let code = trimmed;
  const hashIdx = trimmed.indexOf(`#${SYNC_HASH_PREFIX}`);
  if (hashIdx >= 0) {
    code = trimmed.slice(hashIdx + SYNC_HASH_PREFIX.length + 1);
  } else if (trimmed.startsWith(SYNC_HASH_PREFIX)) {
    code = trimmed.slice(SYNC_HASH_PREFIX.length);
  } else if (trimmed.startsWith('#')) {
    const cleanHash = trimmed.slice(1);
    if (cleanHash.startsWith(SYNC_HASH_PREFIX)) {
      code = cleanHash.slice(SYNC_HASH_PREFIX.length);
    }
  }

  // Raw JSON pasted directly
  if (code.startsWith('{')) {
    return code;
  }

  if (code.startsWith('gz.')) {
    const bytes = base64UrlToBytes(code.slice(3));
    const unzipped = await decompressGzip(bytes);
    return new TextDecoder().decode(unzipped);
  }

  if (code.startsWith('raw.')) {
    const bytes = base64UrlToBytes(code.slice(4));
    return new TextDecoder().decode(bytes);
  }

  throw new Error('Unrecognized Etcha sync link or code.');
}
