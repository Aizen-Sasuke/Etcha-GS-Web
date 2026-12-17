import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { BackupPayload } from '../types/etcha';
import { firebaseAuth } from './firebaseClient';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
export const CLOUD_BACKUP_FILENAME = 'etcha-cloud-backup.json';

const provider = new GoogleAuthProvider();
for (const scope of DRIVE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Cache the OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

export interface DriveFetchOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
): () => void {
  return onAuthStateChanged(firebaseAuth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.(null);
    }
  });
}

export async function googleSignIn(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(firebaseAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Drive access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentFirebaseUser(): User | null {
  return firebaseAuth.currentUser;
}

export async function logoutGoogle(): Promise<void> {
  cachedAccessToken = null;
  await firebaseAuth.signOut();
}

function clearTokenIfUnauthorized(status: number) {
  if (status === 401) {
    cachedAccessToken = null;
  }
}

export function formatDriveErrorMessage(
  actionLabel: string,
  status: number,
  bodyText: string
): string {
  let detail = bodyText;
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
    };
    if (parsed?.error?.message) {
      detail = parsed.error.message;
    }
  } catch {
    // keep raw text fallback
  }

  if (status === 401) {
    return `Google Drive authorization expired (401). Reconnect Google Drive to continue.`;
  }
  if (status === 403) {
    return `Google Drive access denied (403): ${detail || 'Check Drive permissions.'}`;
  }
  if (status === 404) {
    return `Drive backup file was not found (404). Refresh the list and try again.`;
  }
  if (status === 429) {
    return `Google Drive rate limit reached (429). Please wait a moment and retry.`;
  }
  return `${actionLabel} (${status}): ${detail || 'Unexpected Drive response.'}`;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchDriveWithRetry(
  url: string,
  init: RequestInit,
  actionLabel: string,
  options?: DriveFetchOptions
): Promise<Response> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 15000;
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.retryDelayMs ?? 600;

  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        ...init,
        signal: controller.signal,
      });
      clearTokenIfUnauthorized(res.status);

      if (res.ok) {
        return res;
      }

      if (isRetryableStatus(res.status) && attempt < maxRetries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
        continue;
      }

      const errText = await res.text().catch(() => '');
      throw new Error(formatDriveErrorMessage(actionLabel, res.status, errText));
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'));
      const isHttpThrown =
        err instanceof Error && /\(\d{3}\)/.test(err.message);
      if (isHttpThrown) {
        throw err;
      }
      lastErr = isAbort
        ? new Error(`${actionLabel} timed out. Check your internet connection and retry.`)
        : err;
      if (attempt < maxRetries) {
        await sleep(baseDelayMs * Math.pow(2, attempt));
        continue;
      }
      throw lastErr instanceof Error
        ? lastErr
        : new Error(`${actionLabel} failed due to a network error.`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(`${actionLabel} failed.`);
}

export async function listDriveBackups(
  accessToken: string,
  options?: DriveFetchOptions
): Promise<DriveBackupFile[]> {
  const query = encodeURIComponent(
    "trashed = false and mimeType = 'application/json' and (name contains 'etcha' or name contains 'Etcha')"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,size)');
  const res = await fetchDriveWithRetry(
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&orderBy=modifiedTime desc&pageSize=20&fields=${fields}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    'Google Drive list failed',
    options
  );
  const data = (await res.json()) as { files?: DriveBackupFile[] };
  return data.files ?? [];
}

export async function uploadDriveBackup(
  accessToken: string,
  payload: BackupPayload,
  existingFileId?: string,
  options?: DriveFetchOptions & { fileName?: string }
): Promise<DriveBackupFile> {
  const fileName = options?.fileName || CLOUD_BACKUP_FILENAME;
  const metadata = existingFileId
    ? { name: fileName }
    : {
        name: fileName,
        mimeType: 'application/json',
        description: 'Etcha Habit & Routine Tracker cross-device backup (v3)',
      };

  const boundary = `etcha_sync_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingFileId
      )}?uploadType=multipart&fields=id,name,modifiedTime,size`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size`;

  const res = await fetchDriveWithRetry(
    url,
    {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    'Google Drive upload failed',
    options
  );
  return (await res.json()) as DriveBackupFile;
}

export async function downloadDriveBackup(
  accessToken: string,
  fileId: string,
  options?: DriveFetchOptions
): Promise<string> {
  const res = await fetchDriveWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    'Google Drive download failed',
    options
  );
  return await res.text();
}

export async function deleteDriveBackup(
  accessToken: string,
  fileId: string,
  options?: DriveFetchOptions
): Promise<void> {
  await fetchDriveWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    'Google Drive delete failed',
    options
  );
}
