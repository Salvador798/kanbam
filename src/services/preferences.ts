import type {
  BoardFilters,
  PreferencesPersistence,
  SavedView,
  SortDirection,
  SortKey,
  SortSpec,
  ViewMode,
} from './ports.ts';
import { resolveDefaultStorage } from './storage.ts';
import type { StorageAdapter } from './storage.ts';

export const PREFERENCES_KEY_PREFIX = 'kanbam:prefs:';
const ACTIVE_BOARD_KEY_PREFIX = 'kanbam:active-board:';

const VIEW_MODES: readonly ViewMode[] = ['board', 'list', 'calendar', 'metrics'];
const SORT_KEYS: readonly SortKey[] = [
  'title',
  'column',
  'priority',
  'dueDate',
  'updatedAt',
  'estimate',
];
const SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];
const PRIORITIES: readonly string[] = ['all', 'low', 'medium', 'high'];
const DUE_STATUSES: readonly string[] = ['all', 'none', 'on_track', 'due_soon', 'overdue'];
const BLOCKED: readonly string[] = ['all', 'blocked', 'unblocked'];
const MAX_NAME = 40;
const MAX_VIEWS = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && options.some((option) => option === value);
}

function readFilters(value: unknown): BoardFilters | null {
  if (!isRecord(value)) return null;
  const { search, priority, labelId, dueStatus, blocked } = value;
  if (
    typeof search !== 'string' ||
    typeof labelId !== 'string' ||
    !oneOf(PRIORITIES, priority) ||
    !oneOf(DUE_STATUSES, dueStatus) ||
    !oneOf(BLOCKED, blocked)
  ) {
    return null;
  }
  // rebuilt field by field: unknown keys are dropped
  return {
    search,
    priority: priority as BoardFilters['priority'],
    labelId,
    dueStatus: dueStatus as BoardFilters['dueStatus'],
    blocked: blocked as BoardFilters['blocked'],
  };
}

function readSort(value: unknown): SortSpec | null {
  if (!isRecord(value)) return null;
  const { key, direction } = value;
  return oneOf(SORT_KEYS, key) && oneOf(SORT_DIRECTIONS, direction) ? { key, direction } : null;
}

function readView(value: unknown): SavedView | null {
  if (!isRecord(value)) return null;
  const { id, name, view } = value;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.length > MAX_NAME || !oneOf(VIEW_MODES, view)) return null;
  const filters = readFilters(value['filters']);
  if (filters === null) return null;
  const sort = readSort(value['sort']);
  return { id, name: trimmed, filters, view, ...(sort === null ? {} : { sort }) };
}

function readViews(value: unknown): readonly SavedView[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const views: SavedView[] = [];
  for (const item of value as readonly unknown[]) {
    const parsed = readView(item);
    if (parsed === null || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    views.push(parsed);
    if (views.length >= MAX_VIEWS) break;
  }
  return views;
}

function memoryStorage(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/**
 * Per-device preferences over `localStorage`. Every access is best-effort: failures degrade to
 * empty values; with no storage at all the preferences live in memory. `userId` scopes the
 * active board id so accounts sharing a browser do not overwrite each other.
 */
export function createLocalStoragePreferences(
  storage: StorageAdapter | null = resolveDefaultStorage(),
  userId = '',
): PreferencesPersistence {
  const store = storage ?? memoryStorage();
  const viewsKey = (boardId: string): string => `${PREFERENCES_KEY_PREFIX}views:${boardId}`;
  const lastKey = (boardId: string): string => `${PREFERENCES_KEY_PREFIX}last:${boardId}`;
  const activeKey = `${ACTIVE_BOARD_KEY_PREFIX}${userId}`;

  const read = (key: string): unknown => {
    try {
      const raw = store.getItem(key);
      return raw === null ? null : (JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  };
  const write = (key: string, value: unknown): void => {
    try {
      store.setItem(key, JSON.stringify(value));
    } catch {
      // preferences are best-effort; losing them is harmless
    }
  };

  return {
    loadActiveBoardId: () => {
      try {
        return store.getItem(activeKey);
      } catch {
        return null;
      }
    },
    saveActiveBoardId: (boardId) => {
      try {
        store.setItem(activeKey, boardId);
      } catch {
        // a per-device preference: losing it only means falling back to the first board
      }
    },
    loadViews: (boardId) => readViews(read(viewsKey(boardId))),
    saveViews: (boardId, views) => {
      write(viewsKey(boardId), views);
    },
    loadLastView: (boardId) => {
      const value = read(lastKey(boardId));
      return oneOf(VIEW_MODES, value) ? value : null;
    },
    saveLastView: (boardId, view) => {
      write(lastKey(boardId), view);
    },
  };
}
