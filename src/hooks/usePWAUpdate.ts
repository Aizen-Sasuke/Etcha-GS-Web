import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface PWAUpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
  isUpdating: boolean;
  applyUpdate: () => Promise<void>;
  dismissNeedRefresh: () => void;
  dismissOfflineReady: () => void;
}

type Listener = () => void;

interface ControllerState {
  needRefresh: boolean;
  offlineReady: boolean;
  isUpdating: boolean;
}

const listeners = new Set<Listener>();
let state: ControllerState = {
  needRefresh: false,
  offlineReady: false,
  isUpdating: false,
};
let registered = false;
let updateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<ControllerState>) {
  state = { ...state, ...patch };
  notify();
}

export function initPWAUpdateRegistration(): void {
  if (registered || typeof window === 'undefined') return;
  registered = true;
  try {
    updateFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        setState({ needRefresh: true, isUpdating: false });
      },
      onOfflineReady() {
        setState({ offlineReady: true });
      },
      onRegisterError() {
        // Silent in environments where SW is unavailable (e.g. insecure origin or blocked)
      },
    });
  } catch {
    // Ignore registration errors in unsupported environments
  }
}

export function usePWAUpdate(): PWAUpdateState {
  const [snapshot, setSnapshot] = useState<ControllerState>(state);

  useEffect(() => {
    initPWAUpdateRegistration();
    const onChange = () => setSnapshot({ ...state });
    listeners.add(onChange);
    onChange();
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    if (!updateFn) return;
    setState({ isUpdating: true });
    try {
      await updateFn(true);
    } catch {
      setState({ isUpdating: false });
    }
  }, []);

  const dismissNeedRefresh = useCallback(() => {
    setState({ needRefresh: false });
  }, []);

  const dismissOfflineReady = useCallback(() => {
    setState({ offlineReady: false });
  }, []);

  return {
    needRefresh: snapshot.needRefresh,
    offlineReady: snapshot.offlineReady,
    isUpdating: snapshot.isUpdating,
    applyUpdate,
    dismissNeedRefresh,
    dismissOfflineReady,
  };
}
