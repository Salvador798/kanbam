import { resolveDefaultStorage } from './storage.ts';
import type { StorageAdapter } from './storage.ts';

export const THEME_STORAGE_KEY = 'kanbam:theme';

type ThemeValue = 'light' | 'dark';

export interface ThemeRepository {
  load(): ThemeValue;
  save(theme: ThemeValue): void;
}

/** Initial theme when nothing was saved: follows the OS preference, `light` if unknown. */
function systemTheme(): ThemeValue {
  try {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Persists the light/dark preference; any storage failure silently degrades to `light`. */
export function createLocalStorageThemeRepository(
  storage: StorageAdapter | null = resolveDefaultStorage(),
  storageKey: string = THEME_STORAGE_KEY,
): ThemeRepository {
  return {
    load() {
      try {
        if (storage === null) {
          return systemTheme();
        }
        const stored = storage.getItem(storageKey);
        return stored === null ? systemTheme() : stored === 'dark' ? 'dark' : 'light';
      } catch {
        return 'light';
      }
    },
    save(theme) {
      try {
        storage?.setItem(storageKey, theme);
      } catch {
        // the preference is best-effort; losing it is harmless
      }
    },
  };
}
