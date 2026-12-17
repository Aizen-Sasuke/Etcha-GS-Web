import {
  db,
  getSyncMetaValue,
  subscribeLocalMutations,
  SYNC_META_LAST_ERROR,
  SYNC_META_LAST_SYNCED_AT,
  SYNC_META_OWNER_EMAIL,
  SYNC_META_OWNER_UID,
} from '../db/database';
import type { SyncStatusSnapshot } from '../types/etcha';

type CloudSyncModule = typeof import('./cloudSync');
type FirebaseClientModule = typeof import('./firebaseClient');

let loadedModule: CloudSyncModule | null = null;
let loadPromise: Promise<CloudSyncModule> | null = null;
let moduleUnsub: (() => void) | null = null;
let mutationUnsub: (() => void) | null = null;
let dataAppliedListener: (() => void | Promise<unknown>) | null = null;
let started = false;

let snapshot: SyncStatusSnapshot = {
  state: 'signed_out',
  uid: null,
  email: null,
  displayName: null,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingCount: 0,
  conflictCount: 0,
  lastSyncedAt: null,
  lastError: null,
  accountMismatch: null,
};

const listeners = new Set<(next: SyncStatusSnapshot) => void>();

function emitSnapshot(next: SyncStatusSnapshot) {
  snapshot = next;
  for (const listener of listeners) {
    try {
      listener(next);
    } catch {
      // isolate subscriber errors
    }
  }
}

async function refreshLightweightSnapshot(): Promise<{
  hasCloudBinding: boolean;
}> {
  const [ownerUid, ownerEmail, metaSynced, metaErr, pendingCount, conflictCount] =
    await Promise.all([
      getSyncMetaValue(SYNC_META_OWNER_UID),
      getSyncMetaValue(SYNC_META_OWNER_EMAIL),
      getSyncMetaValue(SYNC_META_LAST_SYNCED_AT),
      getSyncMetaValue(SYNC_META_LAST_ERROR),
      db.syncQueue.count(),
      db.syncConflicts.count(),
    ]);

  const parsedSynced = metaSynced ? Number(metaSynced) : null;
  const lastSyncedAt =
    parsedSynced !== null && Number.isFinite(parsedSynced) && parsedSynced > 0
      ? parsedSynced
      : null;

  if (!loadedModule) {
    emitSnapshot({
      state: conflictCount > 0 ? 'conflict' : 'signed_out',
      uid: null,
      email: ownerEmail,
      displayName: null,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      pendingCount,
      conflictCount,
      lastSyncedAt,
      lastError: metaErr,
      accountMismatch: null,
    });
  }

  return {
    hasCloudBinding: Boolean(ownerUid || conflictCount > 0),
  };
}

export async function ensureCloudSyncLoaded(): Promise<CloudSyncModule> {
  if (loadedModule) return loadedModule;
  if (!loadPromise) {
    loadPromise = Promise.all([
      import('./cloudSync'),
      import('./firebaseClient') as Promise<FirebaseClientModule>,
    ])
      .then(([cloudMod, fbMod]) => {
        loadedModule = cloudMod;
        if (dataAppliedListener) {
          cloudMod.setCloudSyncDataAppliedListener(dataAppliedListener);
        }
        if (mutationUnsub) {
          mutationUnsub();
          mutationUnsub = null;
        }
        if (!moduleUnsub) {
          moduleUnsub = cloudMod.cloudSyncManager.subscribe((next) => {
            emitSnapshot(next);
          });
        }
        if (started) {
          cloudMod.cloudSyncManager.start();
        }
        void fbMod.testFirestoreConnection();
        return cloudMod;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}

export function setDeferredSyncDataAppliedListener(
  cb: (() => void | Promise<unknown>) | null
) {
  dataAppliedListener = cb;
  if (loadedModule) {
    loadedModule.setCloudSyncDataAppliedListener(cb);
  }
}

export function getDeferredSyncSnapshot(): SyncStatusSnapshot {
  return loadedModule ? loadedModule.cloudSyncManager.getSnapshot() : snapshot;
}

export function subscribeDeferredSync(
  listener: (next: SyncStatusSnapshot) => void
): () => void {
  listeners.add(listener);
  listener(getDeferredSyncSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export async function startDeferredCloudSync(): Promise<void> {
  started = true;
  if (loadedModule) {
    loadedModule.cloudSyncManager.start();
    return;
  }

  if (!mutationUnsub) {
    mutationUnsub = subscribeLocalMutations(() => {
      if (!loadedModule) {
        void refreshLightweightSnapshot();
      }
    });
  }

  const { hasCloudBinding } = await refreshLightweightSnapshot();
  if (hasCloudBinding) {
    await ensureCloudSyncLoaded();
  }
}

export function stopDeferredCloudSync(): void {
  started = false;
  if (mutationUnsub) {
    mutationUnsub();
    mutationUnsub = null;
  }
  if (moduleUnsub) {
    moduleUnsub();
    moduleUnsub = null;
  }
  if (loadedModule) {
    loadedModule.setCloudSyncDataAppliedListener(null);
    loadedModule.cloudSyncManager.stop();
  }
}

export async function triggerCloudSyncNow(opts?: {
  force?: boolean;
}): Promise<SyncStatusSnapshot> {
  const mod = await ensureCloudSyncLoaded();
  return mod.cloudSyncManager.syncNow(opts);
}

export async function resolveCloudConflict(
  conflictId: string,
  choice: 'local' | 'remote' | 'merge'
): Promise<void> {
  const mod = await ensureCloudSyncLoaded();
  return mod.cloudSyncManager.resolveConflict(conflictId, choice);
}

export async function confirmCloudAccountSwitch(): Promise<void> {
  const mod = await ensureCloudSyncLoaded();
  return mod.cloudSyncManager.confirmAccountSwitch();
}

export async function cancelCloudAccountSwitch(): Promise<void> {
  const mod = await ensureCloudSyncLoaded();
  return mod.cloudSyncManager.cancelAccountSwitch();
}
