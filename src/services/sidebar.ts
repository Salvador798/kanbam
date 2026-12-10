import { resolveDefaultStorage } from './storage.ts';
import type { StorageAdapter } from './storage.ts';
import type { SidebarPersistence } from './ports.ts';

const SIDEBAR_STORAGE_KEY = 'kanbam:sidebar-collapsed';

/** Persists whether the sidebar is collapsed; any storage failure degrades to "expanded". */
export function createLocalStorageSidebarPreference(
  storage: StorageAdapter | null = resolveDefaultStorage(),
  storageKey: string = SIDEBAR_STORAGE_KEY,
): SidebarPersistence {
  return {
    loadCollapsed() {
      try {
        return storage?.getItem(storageKey) === 'true';
      } catch {
        return false;
      }
    },
    saveCollapsed(collapsed) {
      try {
        storage?.setItem(storageKey, String(collapsed));
      } catch {
        // a per-device preference: losing it is harmless
      }
    },
  };
}
