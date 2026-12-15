export interface DeleteConfirmationState<T> {
  pendingTarget: T | null;
  isDeleting: boolean;
  error: string | null;
}

export function initialDeleteState<T>(): DeleteConfirmationState<T> {
  return {
    pendingTarget: null,
    isDeleting: false,
    error: null,
  };
}

export function requestDeleteTarget<T>(
  state: DeleteConfirmationState<T>,
  target: T
): DeleteConfirmationState<T> {
  if (state.isDeleting) return state;
  return {
    pendingTarget: target,
    isDeleting: false,
    error: null,
  };
}

export function cancelDeleteTarget<T>(
  state?: DeleteConfirmationState<T>
): DeleteConfirmationState<T> {
  if (state?.isDeleting) return state;
  return initialDeleteState<T>();
}

export function startConfirmDelete<T>(
  state: DeleteConfirmationState<T>
): DeleteConfirmationState<T> {
  return {
    ...state,
    isDeleting: true,
    error: null,
  };
}

export function failConfirmDelete<T>(
  state: DeleteConfirmationState<T>,
  message: string
): DeleteConfirmationState<T> {
  return {
    ...state,
    isDeleting: false,
    error: message,
  };
}

export async function confirmDeleteTarget<T>(
  target: T | null,
  executor: (item: NonNullable<T>) => Promise<void>
): Promise<{ confirmed: boolean; deleted: boolean; error: string | null }> {
  if (!target) {
    return { confirmed: false, deleted: false, error: null };
  }
  try {
    await executor(target as NonNullable<T>);
    return { confirmed: true, deleted: true, error: null };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to delete record from database.';
    return { confirmed: true, deleted: false, error: message };
  }
}
