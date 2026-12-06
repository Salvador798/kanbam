export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function isStorageAdapter(value: unknown): value is StorageAdapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'getItem') === 'function' &&
    typeof Reflect.get(value, 'setItem') === 'function'
  );
}

/** Resolves the browser `localStorage`, or `null` when absent or access is denied. */
export function resolveDefaultStorage(): StorageAdapter | null {
  try {
    const candidate: unknown = Reflect.get(globalThis, 'localStorage');
    return isStorageAdapter(candidate) ? candidate : null;
  } catch {
    return null;
  }
}
