import type { UndoMutationRecord } from '../db/database';

export const UNDO_BANNER_DURATION_MS = 10_000;

export interface UndoTimerScheduler {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

const DEFAULT_SCHEDULER: UndoTimerScheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => {
    globalThis.clearTimeout(id as ReturnType<typeof setTimeout>);
  },
};

export interface UndoCoordinatorHandle {
  getUndo(): UndoMutationRecord | null;
  clearUndo(expectedToken?: number): boolean;
  invalidateForEntry(trackerId: string, dateString?: string): void;
  undo(): Promise<{ undoneRecord: UndoMutationRecord } | null>;
}

export function createUndoBannerController<
  TCoordinator extends UndoCoordinatorHandle,
>(options: {
  coordinator: TCoordinator;
  onUndoStateChange: (next: UndoMutationRecord | null) => void;
  durationMs?: number;
  scheduler?: UndoTimerScheduler;
}) {
  const durationMs = options.durationMs ?? UNDO_BANNER_DURATION_MS;
  const scheduler = options.scheduler ?? DEFAULT_SCHEDULER;

  let activeTimerId: unknown = null;
  let activeTimerToken: number | null = null;
  let timerSeq = 0;

  const cancelAutoHide = () => {
    timerSeq++;
    if (activeTimerId !== null) {
      scheduler.clearTimeout(activeTimerId);
      activeTimerId = null;
    }
    activeTimerToken = null;
  };

  const show = (record?: UndoMutationRecord | null) => {
    const active = record ?? options.coordinator.getUndo();
    const coordinatorRecord = options.coordinator.getUndo();

    if (!active || !coordinatorRecord) {
      cancelAutoHide();
      options.onUndoStateChange(null);
      return;
    }

    // Prefer the coordinator's authoritative record if a newer mutation already replaced `active`.
    const authoritative =
      coordinatorRecord.token !== active.token ? coordinatorRecord : active;

    cancelAutoHide();
    const seq = timerSeq;
    const targetToken = authoritative.token;
    activeTimerToken = targetToken;
    activeTimerId = scheduler.setTimeout(() => {
      if (seq !== timerSeq || activeTimerToken !== targetToken) {
        return;
      }
      activeTimerId = null;
      activeTimerToken = null;
      options.coordinator.clearUndo(targetToken);
      options.onUndoStateChange(options.coordinator.getUndo());
    }, durationMs);

    options.onUndoStateChange(authoritative);
  };

  const dismiss = () => {
    cancelAutoHide();
    options.coordinator.clearUndo();
    options.onUndoStateChange(null);
  };

  const invalidateForEntry = (trackerId: string, dateString?: string) => {
    options.coordinator.invalidateForEntry(trackerId, dateString);
    const next = options.coordinator.getUndo();
    if (!next || next.token !== activeTimerToken) {
      cancelAutoHide();
    }
    options.onUndoStateChange(next);
  };

  const undo = async (): Promise<Awaited<ReturnType<TCoordinator['undo']>>> => {
    try {
      const result = (await options.coordinator.undo()) as Awaited<
        ReturnType<TCoordinator['undo']>
      >;
      if (!result) {
        return null as Awaited<ReturnType<TCoordinator['undo']>>;
      }
      const next = options.coordinator.getUndo();
      if (!next || activeTimerToken === result.undoneRecord.token) {
        cancelAutoHide();
      }
      options.onUndoStateChange(next);
      return result;
    } catch (err) {
      const recovered = options.coordinator.getUndo();
      if (recovered) {
        if (recovered.token !== activeTimerToken || activeTimerId === null) {
          show(recovered);
        } else {
          options.onUndoStateChange(recovered);
        }
      } else {
        cancelAutoHide();
        options.onUndoStateChange(null);
      }
      throw err;
    }
  };

  return {
    show,
    dismiss,
    invalidateForEntry,
    undo,
    cancelAutoHide,
  };
}
