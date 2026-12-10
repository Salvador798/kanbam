// Supabase-backed WorkspacePersistence: queries and mutations only. Same observable behaviour as
// the in-memory double: optimistic `rev` checks (STALE), coalesced revs, events after boards, replaceAll.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersistChange, PortError, WorkspaceBundle, WorkspacePersistence } from '../ports.ts';
import type { BoardEvent } from '../../domain/events.ts';
import type { Board, Result } from '../../domain/model.ts';
import { isBoard, isBoardEvent, sanitizeBoard, sanitizeEvent } from '../../domain/guards.ts';
import { STALE_MESSAGE } from '../../domain/persistence-rules.ts';
import { err, ok } from '../../domain/result.ts';

const BOARDS = 'kanbam_boards';
const EVENTS = 'kanbam_board_events';

export interface SupabaseWorkspaceRepositoryOptions {
  readonly client: SupabaseClient;
  readonly userId: string;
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

/** Postgres error raised by `kanbam_commit` when a board is missing or its rev is not the expected one. */
const STALE_ERROR_CODE = 'P0409';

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

const TOO_LARGE: PortError = { code: 'QUOTA', message: 'El tablero es demasiado grande para guardarlo.' };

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
  const { client, userId } = options;

  return {
    async loadBoards() {
      const { data, error } = await client
        .from(BOARDS)
        .select('id,name,data,rev,position')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('position', { ascending: true });
      if (error !== null) throw new Error(toPortError(error).message);
      const rows = (data ?? []) as readonly BoardRow[];
      const boards = rows.flatMap((row) => rowToBoard(row) ?? []);
      return { boards, skipped: rows.length - boards.length };
    },

    /** The server ignores the seed when the user already has boards (two tabs open at once). */
    async seedWorkspace(bundle: WorkspaceBundle) {
      const { error } = await client.rpc('kanbam_seed_workspace', {
        p_boards: bundle.workspace.boards.map(boardToRow),
        p_events: bundle.events.map(eventToRow),
      });
      if (error !== null) throw new Error(toPortError(error).message);
    },

    async commit(change: PersistChange): Promise<Result<void, PortError>> {
      try {
        const { error } = await client.rpc('kanbam_commit', {
          p_change: {
            put: change.putBoards.map((board) => ({
              ...boardToRow(board),
              expected: change.expectedRevs[board.id] ?? null,
            })),
            delete: change.deleteBoardIds.map((id) => ({ id, expected: change.expectedRevs[id] ?? null })),
            events: change.events.map(eventToRow),
          },
        });
        if (error !== null) return err(toPortError(error));
        return ok(undefined);
      } catch {
        return err(unavailable());
      }
    },

    async replaceAll(workspace, events) {
      try {
        const { error } = await client.rpc('kanbam_replace_workspace', {
          p_boards: workspace.boards.map(boardToRow),
          p_events: events.map(eventToRow),
        });
        if (error !== null) return err(toPortError(error));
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
