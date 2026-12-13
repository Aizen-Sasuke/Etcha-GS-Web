import { BackupPayload } from '../types/etcha';

export const SYNC_HASH_PREFIX = 'etcha-sync=';
export const MAX_QR_CHARS = 2400;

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

async function compressGzip(inputBytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    await writer.write(new Uint8Array(inputBytes));
    await writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressGzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress gzip sync links.');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(bytes));
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeSyncPayload(payload: BackupPayload): Promise<{
  url: string;
  code: string;
  compressed: boolean;
  qrSupported: boolean;
}> {
  const jsonText = JSON.stringify(payload);
  const utf8 = new TextEncoder().encode(jsonText);
  const gzipped = await compressGzip(utf8);
  const code = gzipped
    ? `gz.${bytesToBase64Url(gzipped)}`
    : `raw.${bytesToBase64Url(utf8)}`;

  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';
  const url = `${baseUrl}#${SYNC_HASH_PREFIX}${code}`;

  return {
    url,
    code,
    compressed: Boolean(gzipped),
    qrSupported: url.length <= MAX_QR_CHARS,
  };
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
