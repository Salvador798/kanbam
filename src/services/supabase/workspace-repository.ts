// Supabase-backed WorkspacePersistence. Same observable behaviour as the in-memory double:
// optimistic `rev` checks (STALE), coalesced revs, events appended after boards, replaceAll.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersistChange, PortError, WorkspacePersistence } from '../ports.ts';
import type { StorageAdapter } from '../storage.ts';
import type { BoardEvent } from '../../domain/events.ts';
import type { Board, Ctx, Result } from '../../domain/model.ts';
import { isBoard, isBoardEvent, sanitizeBoard, sanitizeEvent } from '../persistence/guards-v3.ts';
import { STALE_MESSAGE } from '../persistence/persist-rules.ts';
import { err, ok } from '../persistence/result.ts';
import { createSeedWorkspace } from '../persistence/seed.ts';
import { resolveDefaultStorage } from '../storage.ts';

export const ACTIVE_BOARD_KEY_PREFIX = 'kanbam:active-board:';

const BOARDS = 'kanbam_boards';
const EVENTS = 'kanbam_board_events';

export interface SupabaseWorkspaceRepositoryOptions {
  readonly client: SupabaseClient;
  readonly userId: string;
  readonly clock: () => string;
  readonly newId: () => string;
  /** Per-device storage for the active board id; defaults to `localStorage`. */
  readonly storage?: StorageAdapter | null;
}

interface BoardRow {
  readonly id: string;
  readonly name: string;
  readonly data: unknown;
  readonly rev: number;
  readonly position: number;
}

interface EventRow {
  readonly id: string;
  readonly board_id: string;
  readonly at: string;
  readonly type: string;
  readonly origin: string;
  readonly data: unknown;
}

interface DbErrorLike {
  readonly message?: string;
  readonly code?: string;
}

/** Maps a Postgrest/network error to the port's error type. */
/** Postgres error raised by `kanbam_commit` when a board is missing or its rev is not the expected one. */
export const STALE_ERROR_CODE = 'P0409';

// Limits mirrored from schema.sql CHECK constraints; keep both in sync. Checked before any
// network call so an oversized write fails cleanly instead of failing (atomically) on the server.
/** kanbam_boards_data_size (pg_column_size <= 2 MB); approximated by the UTF-8 length of the JSON. */
export const BOARD_DATA_MAX_BYTES = 2_097_152;
/** kanbam_board_events_data_size. */
export const EVENT_DATA_MAX_BYTES = 16_384;
/** kanbam_boards.id / kanbam_board_events.id length check (1-100). */
export const ID_MAX_LENGTH = 100;
/** kanbam_boards.name length check (1-80). */
export const BOARD_NAME_MAX_LENGTH = 80;
/** kanbam_board_events.type length check (1-40). */
export const EVENT_TYPE_MAX_LENGTH = 40;
/** kanbam_board_events.origin check. */
export const EVENT_ORIGINS: readonly string[] = ['user', 'undo', 'redo', 'migration', 'import'];

const TOO_LARGE: PortError = { code: 'QUOTA', message: 'El tablero es demasiado grande para guardarlo.' };
const INVALID: PortError = { code: 'WRITE_FAILED', message: 'Los datos no son válidos y no se guardaron.' };

const encoder = new TextEncoder();
const byteLength = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;
const idOk = (id: string): boolean => id.length >= 1 && id.length <= ID_MAX_LENGTH;

/** Returns the first schema violation of these rows as a port error, or `null` when they would be accepted. */
export function validateRows(boards: readonly Board[], events: readonly BoardEvent[]): PortError | null {
  for (const board of boards) {
    if (!idOk(board.id) || board.name.length < 1 || board.name.length > BOARD_NAME_MAX_LENGTH) return INVALID;
    if (byteLength(sanitizeBoard(board)) > BOARD_DATA_MAX_BYTES) return TOO_LARGE;
  }
  for (const event of events) {
    if (!idOk(event.id) || !idOk(event.boardId)) return INVALID;
    if (event.type.length < 1 || event.type.length > EVENT_TYPE_MAX_LENGTH) return INVALID;
    if (!EVENT_ORIGINS.includes(event.origin)) return INVALID;
    const { id, boardId, at, origin, type, ...payload } = event as BoardEvent & Record<string, unknown>;
    void [id, boardId, at, origin, type];
    if (byteLength(payload) > EVENT_DATA_MAX_BYTES) return TOO_LARGE;
  }
  return null;
}

/** Maps a Postgrest/network error to the port's error type. */
export function toPortError(error: DbErrorLike): PortError {
  const text = (error.message ?? '').toLowerCase();
  if (error.code === STALE_ERROR_CODE) return { code: 'STALE', message: STALE_MESSAGE };
  if (error.code === '23514' || error.code === '54000' || text.includes('payload too large')) return TOO_LARGE;
  if (text.includes('fetch') || text.includes('network') || text.includes('timeout')) {
    return { code: 'UNAVAILABLE', message: 'Sin conexión con el servidor; los cambios no se guardaron.' };
  }
  return { code: 'WRITE_FAILED', message: 'No se pudo guardar en el servidor.' };
}

const unavailable = (): PortError => ({
  code: 'UNAVAILABLE',
  message: 'Sin conexión con el servidor; los cambios no se guardaron.',
});

function eventToRow(event: BoardEvent): Record<string, unknown> {
  const { id, boardId, at, origin, type, ...payload } = event as BoardEvent & Record<string, unknown>;
  return { id, board_id: boardId, at, type, origin, data: payload };
}

function rowToEvent(row: EventRow): BoardEvent | null {
  const at = new Date(row.at);
  if (Number.isNaN(at.getTime()) || typeof row.data !== 'object' || row.data === null) return null;
  const candidate: unknown = {
    ...(row.data as Record<string, unknown>),
    id: row.id,
    boardId: row.board_id,
    at: at.toISOString(),
    origin: row.origin,
    type: row.type,
  };
  return isBoardEvent(candidate) ? sanitizeEvent(candidate) : null;
}

function rowToBoard(row: BoardRow): Board | null {
  if (typeof row.data !== 'object' || row.data === null) return null;
  const candidate: unknown = {
    ...(row.data as Record<string, unknown>),
    id: row.id,
    name: row.name,
    rev: row.rev,
  };
  return isBoard(candidate) ? sanitizeBoard(candidate) : null;
}

function boardToRow(board: Board): Record<string, unknown> {
  const clean = sanitizeBoard(board);
  return {
    id: clean.id,
    name: clean.name,
    data: clean,
    rev: clean.rev,
    archived_at: clean.archivedAt,
  };
}

export function createSupabaseWorkspaceRepository(
  options: SupabaseWorkspaceRepositoryOptions,
): WorkspacePersistence {
  const { client, userId, clock, newId } = options;
  const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
  const activeKey = `${ACTIVE_BOARD_KEY_PREFIX}${userId}`;

  const readActive = (): string | null => {
    try {
      return storage?.getItem(activeKey) ?? null;
    } catch {
      return null;
    }
  };
  const writeActive = (boardId: string): void => {
    try {
      storage?.setItem(activeKey, boardId);
    } catch {
      // a per-device preference: losing it only means falling back to the first board
    }
  };

  /** Seeds the demo workspace atomically; the server ignores it when the user already has boards. */
  async function seed(): Promise<void> {
    const ctx: Ctx = { now: clock(), newId };
    const demo = createSeedWorkspace(ctx, new Date(ctx.now));
    const { error } = await client.rpc('kanbam_seed_workspace', {
      p_boards: demo.workspace.boards.map(boardToRow),
      p_events: demo.events.map(eventToRow),
    });
    if (error !== null) throw new Error(toPortError(error).message);
  }

  async function fetchBoards(): Promise<readonly BoardRow[]> {
    const { data, error } = await client
      .from(BOARDS)
      .select('id,name,data,rev,position')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('position', { ascending: true });
    if (error !== null) throw new Error(toPortError(error).message);
    return (data ?? []) as readonly BoardRow[];
  }

  return {
    async load() {
      let rows = await fetchBoards();
      if (rows.length === 0) {
        await seed();
        // another tab may have seeded first: always read back what is stored
        rows = await fetchBoards();
      }
      const boards = rows.flatMap((row) => rowToBoard(row) ?? []);
      if (boards.length === 0) {
        throw new Error('Los tableros guardados no se pudieron leer; no se modificó ningún dato.');
      }
      const skipped = rows.length - boards.length;
      const warning =
        skipped > 0 ? `Se omitieron ${skipped} tablero(s) con datos no válidos.` : undefined;
      const stored = readActive();
      const active =
        boards.find((board) => board.id === stored) ??
        boards.find((board) => board.archivedAt === null) ??
        (boards[0] as Board);
      return {
        workspace: { boards, activeBoardId: active.id },
        ...(warning === undefined ? {} : { warning }),
      };
    },

    async commit(change: PersistChange): Promise<Result<void, PortError>> {
      const deleted = new Set(change.deleteBoardIds);
      const puts = change.putBoards.filter((board) => !deleted.has(board.id));
      const events = change.events.filter((event) => !deleted.has(event.boardId));
      const invalid = validateRows(puts, events);
      if (invalid !== null) return err(invalid);
      try {
        const { error } = await client.rpc('kanbam_commit', {
          p_change: {
            put: puts.map((board) => ({ ...boardToRow(board), expected: change.expectedRevs[board.id] ?? null })),
            delete: change.deleteBoardIds.map((id) => ({ id, expected: change.expectedRevs[id] ?? null })),
            events: events.map(eventToRow),
          },
        });
        if (error !== null) return err(toPortError(error));
        if (change.activeBoardId !== undefined) writeActive(change.activeBoardId);
        return ok(undefined);
      } catch {
        return err(unavailable());
      }
    },

    async replaceAll(workspace, events) {
      const known = new Set(workspace.boards.map((board) => board.id));
      const own = events.filter((event) => known.has(event.boardId));
      const invalid = validateRows(workspace.boards, own);
      if (invalid !== null) return err(invalid);
      try {
        const { error } = await client.rpc('kanbam_replace_workspace', {
          p_boards: workspace.boards.map(boardToRow),
          p_events: own.map(eventToRow),
        });
        if (error !== null) return err(toPortError(error));
        writeActive(workspace.activeBoardId);
        return ok(undefined);
      } catch {
        return err(unavailable());
      }
    },

    async loadEvents(boardId) {
      try {
        const { data, error } = await client
          .from(EVENTS)
          .select('id,board_id,at,type,origin,data')
          .eq('user_id', userId)
          .eq('board_id', boardId)
          .order('at', { ascending: true })
          .order('id', { ascending: true });
        if (error !== null) return err(toPortError(error));
        const events = ((data ?? []) as readonly EventRow[]).flatMap((row) => rowToEvent(row) ?? []);
        return ok(events);
      } catch {
        return err(unavailable());
      }
    },
  };
}
