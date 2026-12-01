// Pure rules shared by every WorkspacePersistence adapter.
import type { PersistChange } from '../application/ports.ts';

export const STALE_MESSAGE = 'Datos modificados en otra pestaña; recarga.';

/**
 * Stale-write guard (design §0.1). `storedRev` returns the persisted rev of a board, or
 * `undefined` when it is not stored. Returns the offending board id, or `null` when fresh.
 *
 * - every id in `expectedRevs` must be stored with exactly that rev;
 * - a board put without an expected rev must not exist in storage yet.
 */
export function findStaleBoardId(
  change: PersistChange,
  storedRev: (boardId: string) => number | undefined,
): string | null {
  for (const [boardId, expected] of Object.entries(change.expectedRevs)) {
    if (storedRev(boardId) !== expected) {
      return boardId;
    }
  }
  for (const board of change.putBoards) {
    if (!(board.id in change.expectedRevs) && storedRev(board.id) !== undefined) {
      return board.id;
    }
  }
  return null;
}

/** Board ids that a commit must read from storage to run the stale check. */
export function boardIdsToCheck(change: PersistChange): readonly string[] {
  return [
    ...new Set([
      ...Object.keys(change.expectedRevs),
      ...change.putBoards.map((board) => board.id),
    ]),
  ];
}

/** Applies a commit to an ordered list of board ids: deletions first, new ids appended. */
export function nextBoardOrder(current: readonly string[], change: PersistChange): readonly string[] {
  const deleted = new Set(change.deleteBoardIds);
  const kept = current.filter((id) => !deleted.has(id));
  const known = new Set(kept);
  const added = change.putBoards.map((board) => board.id).filter((id) => !known.has(id) && !deleted.has(id));
  return [...kept, ...new Set(added)];
}
