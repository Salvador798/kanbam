import { parseBoardShape, serializeBoardShape } from '../lib/board-shape.ts';
import type { BoardShape } from '../lib/board-shape.ts';
import type { BoardShapePersistence } from './ports.ts';
import { resolveDefaultStorage } from './storage.ts';
import type { StorageAdapter } from './storage.ts';

export const BOARD_SHAPE_KEY = 'kanbam:board-shape:v2';

/** Persists the board-shape snapshot; every storage failure degrades to "no snapshot". */
export function createLocalStorageBoardShape(
  storage: StorageAdapter | null = resolveDefaultStorage(),
  storageKey: string = BOARD_SHAPE_KEY,
): BoardShapePersistence {
  return {
    load(): BoardShape | null {
      try {
        return parseBoardShape(storage?.getItem(storageKey) ?? null);
      } catch {
        return null;
      }
    },
    save(shape) {
      try {
        storage?.setItem(storageKey, serializeBoardShape(shape));
      } catch {
        // best effort: the skeleton just falls back to the default shape
      }
    },
  };
}
