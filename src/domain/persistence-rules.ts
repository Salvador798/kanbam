// Rules about persisting a workspace that do not depend on any storage technology.
import type { BoardEvent } from './events.ts';
import { EVENT_ORIGINS, sanitizeBoard } from './guards.ts';
import type { Board } from './model.ts';

export const STALE_MESSAGE = 'Datos modificados en otra pestaña; recarga.';

// Limits mirrored from the storage schema CHECK constraints; keep both in sync. Checking them
// before a write lets an oversized or malformed payload fail cleanly instead of failing on the server.
/** Board `data` size limit (2 MB); approximated by the UTF-8 length of its JSON. */
const BOARD_DATA_MAX_BYTES = 2_097_152;
/** Event `data` size limit. */
const EVENT_DATA_MAX_BYTES = 16_384;
/** Board / event id length limit (1-100). */
const ID_MAX_LENGTH = 100;
/** Stored board name length limit (1-80); the editing limit in `model.ts` is stricter. */
const STORED_BOARD_NAME_MAX_LENGTH = 80;
/** Event type length limit (1-40). */
const EVENT_TYPE_MAX_LENGTH = 40;

export type RowViolation = 'TOO_LARGE' | 'INVALID';

const encoder = new TextEncoder();
const byteLength = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;
const idOk = (id: string): boolean => id.length >= 1 && id.length <= ID_MAX_LENGTH;

/** Returns the first limit these rows would break when stored, or `null` when they are acceptable. */
export function findRowViolation(
  boards: readonly Board[],
  events: readonly BoardEvent[],
): RowViolation | null {
  for (const board of boards) {
    if (!idOk(board.id) || board.name.length < 1 || board.name.length > STORED_BOARD_NAME_MAX_LENGTH) {
      return 'INVALID';
    }
    if (byteLength(sanitizeBoard(board)) > BOARD_DATA_MAX_BYTES) return 'TOO_LARGE';
  }
  for (const event of events) {
    if (!idOk(event.id) || !idOk(event.boardId)) return 'INVALID';
    if (event.type.length < 1 || event.type.length > EVENT_TYPE_MAX_LENGTH) return 'INVALID';
    if (!EVENT_ORIGINS.includes(event.origin)) return 'INVALID';
    const { id, boardId, at, origin, type, ...payload } = event as BoardEvent & Record<string, unknown>;
    void [id, boardId, at, origin, type];
    if (byteLength(payload) > EVENT_DATA_MAX_BYTES) return 'TOO_LARGE';
  }
  return null;
}
