import { ComponentType, lazy } from 'react';

export function isChunkLoadError(err: unknown): boolean {
  const message =
    err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    message
  );
}

/**
 * Wraps React.lazy with a single automatic retry for transient network or
 * dynamic-module chunk hiccups without forcing an unexpected page reload.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      if (!isChunkLoadError(firstErr)) {
        throw firstErr;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      return await loader();
    }
  });
}
