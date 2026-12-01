// IndexedDB WorkspacePersistence (design §3).
import type { PersistChange, PortError, WorkspacePersistence } from '../application/ports.ts';
import type { BoardEvent } from '../domain/events.ts';
import type { Board, Workspace } from '../domain/model.ts';
import { resolveInitialData } from './bootstrap.ts';
import type { InitialData } from './bootstrap.ts';
import { isBoard, isBoardEvent, sanitizeBoard, sanitizeEvent } from './guards-v3.ts';
import {
  IdbAbortError,
  STORE_BOARDS,
  STORE_EVENTS,
  STORE_META,
  openDatabase,
  runTransaction,
  toPortError,
} from './idb.ts';
import type { TxScope } from './idb.ts';
import { createMemoryWorkspaceRepository } from './memory-repository.ts';
import { createSeedWorkspace } from './seed.ts';
import { boardIdsToCheck, findStaleBoardId, nextBoardOrder, STALE_MESSAGE } from './persist-rules.ts';
import { err, ok } from './v2/result.ts';
import { resolveDefaultStorage } from './v2/storage.ts';
import type { StorageAdapter } from './v2/storage.ts';

export const META_KEY = 'workspace';

export interface WorkspaceMeta {
  readonly schemaVersion: 3;
  readonly activeBoardId: string;
  readonly boardOrder: readonly string[];
  readonly migratedFrom?: 'localStorage';
}

export interface IdbWorkspaceRepositoryOptions {
  /** `undefined` uses the browser `indexedDB`; `null` forces the in-memory fallback. */
  readonly indexedDB?: IDBFactory | null;
  /** `undefined` uses `localStorage`; `null` disables the localStorage source. */
  readonly storage?: StorageAdapter | null;
  readonly clock: () => string;
  readonly newId: () => string;
}

/** Data that could not be written yet; merged into the first successful commit. */
interface PendingWrite {
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
  /** Wipe whatever is stored first (corrupt data recovery). */
  readonly reset: boolean;
  readonly migratedFrom?: 'localStorage';
  /** Raw unreadable records to back up (under `quarantine:<ts>`) before they are overwritten. */
  readonly quarantine?: QuarantineEntry;
}

interface QuarantineEntry {
  readonly key: string;
  readonly value: { readonly reason: string; readonly boards: readonly unknown[]; readonly meta: unknown };
}

const STORED_CORRUPTION_WARNING =
  'Los datos guardados estaban dañados. Se cargó el tablero de demostración y se guardó una copia de respaldo.';

const UNAVAILABLE_WARNING =
  'El almacenamiento persistente no está disponible: los cambios se perderán al cerrar o recargar la pestaña.';
const MIGRATION_RETRY_WARNING =
  'No se pudo guardar el tablero migrado en este momento. Se volverá a intentar al guardar o en el próximo inicio.';

function resolveFactory(option: IDBFactory | null | undefined): IDBFactory | null {
  if (option !== undefined) return option;
  try {
    const candidate: unknown = Reflect.get(globalThis, 'indexedDB');
    return typeof candidate === 'object' && candidate !== null ? (candidate as IDBFactory) : null;
  } catch {
    return null;
  }
}

function isMeta(value: unknown): value is WorkspaceMeta {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'schemaVersion') === 3 &&
    typeof Reflect.get(value, 'activeBoardId') === 'string' &&
    Array.isArray(Reflect.get(value, 'boardOrder'))
  );
}

function buildMeta(
  activeBoardId: string,
  boardOrder: readonly string[],
  migratedFrom: 'localStorage' | undefined,
): WorkspaceMeta {
  return migratedFrom === undefined
    ? { schemaVersion: 3, activeBoardId, boardOrder }
    : { schemaVersion: 3, activeBoardId, boardOrder, migratedFrom };
}

function joinWarnings(...parts: readonly (string | undefined)[]): string | undefined {
  const present = parts.filter((part): part is string => part !== undefined);
  return present.length > 0 ? present.join(' ') : undefined;
}

function writeWorkspace(
  scope: TxScope,
  workspace: Workspace,
  events: readonly BoardEvent[],
  meta: WorkspaceMeta,
): void {
  workspace.boards.forEach((board) => scope.put(STORE_BOARDS, board));
  events.forEach((event) => scope.add(STORE_EVENTS, event));
  scope.put(STORE_META, meta, META_KEY);
}

interface StoredState {
  readonly meta: unknown;
  readonly boards: readonly unknown[];
}

/** Rebuilds a workspace from stored rows; `null` when anything is invalid. */
function restoreWorkspace(state: StoredState): Workspace | null {
  const { meta } = state;
  if (!isMeta(meta) || !state.boards.every(isBoard)) return null;
  const byId = new Map<string, Board>(state.boards.map((board) => [board.id, sanitizeBoard(board)]));
  const ordered = [
    ...meta.boardOrder.flatMap((id) => (typeof id === 'string' ? (byId.get(id) ?? []) : [])),
    ...[...byId.values()].filter((board) => !meta.boardOrder.includes(board.id)),
  ];
  const active =
    ordered.find((board) => board.id === meta.activeBoardId && board.archivedAt === null) ??
    ordered.find((board) => board.archivedAt === null);
  return active === undefined ? null : { boards: ordered, activeBoardId: active.id };
}

export function createIdbWorkspaceRepository(
  options: IdbWorkspaceRepositoryOptions,
): WorkspacePersistence {
  const { clock, newId } = options;
  const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
  let db: IDBDatabase | null = null;
  let fallback: WorkspacePersistence | null = null;
  let pending: PendingWrite | null = null;

  function degrade(reason?: string): WorkspacePersistence {
    fallback = createMemoryWorkspaceRepository({
      clock,
      newId,
      storage,
      persistentWarning: joinWarnings(reason, UNAVAILABLE_WARNING),
    });
    return fallback;
  }

  function readState(connection: IDBDatabase): Promise<StoredState> {
    return runTransaction<StoredState>(
      connection,
      [STORE_META, STORE_BOARDS],
      'readonly',
      (scope, done) => {
        scope.get(STORE_META, META_KEY, (meta) => {
          scope.getAll(STORE_BOARDS, (boards) => done({ meta, boards }));
        });
      },
    );
  }

  /** Writes initial data (seed or migration) in one transaction. */
  function writeInitial(connection: IDBDatabase, data: InitialData): Promise<void> {
    const meta = buildMeta(
      data.workspace.activeBoardId,
      data.workspace.boards.map((board) => board.id),
      data.source === 'localStorage' ? 'localStorage' : undefined,
    );
    return runTransaction(connection, [STORE_META, STORE_BOARDS, STORE_EVENTS], 'readwrite', (scope) =>
      writeWorkspace(scope, data.workspace, data.events, meta),
    );
  }

  async function initialLoad(
    connection: IDBDatabase,
  ): Promise<{ workspace: Workspace; warning?: string }> {
    const stored = await readState(connection);
    if (stored.meta !== undefined) {
      const workspace = restoreWorkspace(stored);
      if (workspace !== null) return { workspace };
      return recover(STORED_CORRUPTION_WARNING, stored);
    }
    const data = resolveInitialData(storage, { now: clock(), newId });
    try {
      await writeInitial(connection, data);
      return data.warning === undefined
        ? { workspace: data.workspace }
        : { workspace: data.workspace, warning: data.warning };
    } catch {
      pending = {
        workspace: data.workspace,
        events: data.events,
        reset: false,
        ...(data.source === 'localStorage' ? { migratedFrom: 'localStorage' as const } : {}),
      };
      return {
        workspace: data.workspace,
        warning: joinWarnings(data.warning, MIGRATION_RETRY_WARNING) ?? MIGRATION_RETRY_WARNING,
      };
    }
  }

  /** Stored data is unusable: run from the seed and overwrite storage on the first commit. */
  function recover(warning: string, stored: StoredState): { workspace: Workspace; warning: string } {
    const seed = createSeedWorkspace({ now: clock(), newId }, new Date(clock()));
    pending = {
      workspace: seed.workspace,
      events: seed.events,
      reset: true,
      quarantine: {
        key: `quarantine:${clock()}`,
        value: { reason: 'invalid-stored-workspace', boards: stored.boards, meta: stored.meta },
      },
    };
    return { workspace: seed.workspace, warning };
  }

  function commitWithPending(connection: IDBDatabase, change: PersistChange, base: PendingWrite): Promise<void> {
    const putIds = new Set(change.putBoards.map((board) => board.id));
    const deleted = new Set(change.deleteBoardIds);
    const carried = base.workspace.boards.filter((board) => !putIds.has(board.id) && !deleted.has(board.id));
    const boards = [...carried, ...change.putBoards];
    const activeBoardId = change.activeBoardId ?? base.workspace.activeBoardId;
    const meta = buildMeta(activeBoardId, boards.map((board) => board.id), base.migratedFrom);
    const carriedEvents = base.events.filter((event) => !deleted.has(event.boardId));
    return runTransaction(connection, [STORE_META, STORE_BOARDS, STORE_EVENTS], 'readwrite', (scope) => {
      if (base.quarantine !== undefined) {
        scope.put(STORE_META, base.quarantine.value, base.quarantine.key);
      }
      if (base.reset) {
        scope.clear(STORE_BOARDS);
        scope.clear(STORE_EVENTS);
      }
      change.deleteBoardIds.forEach((id) => {
        scope.delete(STORE_BOARDS, id);
        scope.deleteByBoard(STORE_EVENTS, id);
      });
      writeWorkspace(scope, { boards, activeBoardId }, [...carriedEvents, ...change.events], meta);
    });
  }

  function commitNormal(connection: IDBDatabase, change: PersistChange): Promise<void> {
    const ids = boardIdsToCheck(change);
    return runTransaction(connection, [STORE_META, STORE_BOARDS, STORE_EVENTS], 'readwrite', (scope) => {
      const storedRevs = new Map<string, number | undefined>();
      let storedMeta: unknown;
      let remaining = ids.length + 1;
      const apply = (): void => {
        if (findStaleBoardId(change, (id) => storedRevs.get(id)) !== null) {
          scope.abort(new IdbAbortError('STALE', STALE_MESSAGE));
          return;
        }
        const previous = isMeta(storedMeta) ? storedMeta : null;
        const boardOrder = nextBoardOrder(previous?.boardOrder ?? [], change);
        const activeBoardId = change.activeBoardId ?? previous?.activeBoardId ?? boardOrder[0] ?? '';
        change.deleteBoardIds.forEach((id) => {
          scope.delete(STORE_BOARDS, id);
          scope.deleteByBoard(STORE_EVENTS, id);
        });
        change.putBoards.forEach((board) => scope.put(STORE_BOARDS, board));
        change.events.forEach((event) => scope.add(STORE_EVENTS, event));
        scope.put(STORE_META, buildMeta(activeBoardId, boardOrder, previous?.migratedFrom), META_KEY);
      };
      const settle = (): void => {
        remaining -= 1;
        if (remaining === 0) apply();
      };
      scope.get(STORE_META, META_KEY, (meta) => {
        storedMeta = meta;
        settle();
      });
      ids.forEach((id) => {
        scope.get<Board>(STORE_BOARDS, id, (board) => {
          storedRevs.set(id, board?.rev);
          settle();
        });
      });
    });
  }

  async function load(): Promise<{ workspace: Workspace; warning?: string }> {
    if (fallback !== null) return fallback.load();
    const factory = resolveFactory(options.indexedDB);
    if (factory === null) return degrade().load();
    try {
      db ??= await openDatabase(factory);
      return await initialLoad(db);
    } catch {
      return degrade('No se pudo abrir el almacenamiento del navegador.').load();
    }
  }

  async function commit(change: PersistChange) {
    if (fallback !== null) return fallback.commit(change);
    if (db === null) return err<PortError>({ code: 'UNAVAILABLE', message: 'El almacenamiento no está listo.' });
    try {
      if (pending !== null) {
        await commitWithPending(db, change, pending);
        pending = null;
      } else {
        await commitNormal(db, change);
      }
      return ok(undefined);
    } catch (error) {
      return err(toPortError(error));
    }
  }

  async function replaceAll(workspace: Workspace, events: readonly BoardEvent[]) {
    if (fallback !== null) return fallback.replaceAll(workspace, events);
    if (db === null) return err<PortError>({ code: 'UNAVAILABLE', message: 'El almacenamiento no está listo.' });
    const meta = buildMeta(workspace.activeBoardId, workspace.boards.map((board) => board.id), undefined);
    try {
      await runTransaction(db, [STORE_META, STORE_BOARDS, STORE_EVENTS], 'readwrite', (scope) => {
        if (pending?.quarantine !== undefined) {
          scope.put(STORE_META, pending.quarantine.value, pending.quarantine.key);
        }
        scope.clear(STORE_BOARDS);
        scope.clear(STORE_EVENTS);
        writeWorkspace(scope, workspace, events, meta);
      });
      pending = null;
      return ok(undefined);
    } catch (error) {
      return err(toPortError(error));
    }
  }

  async function loadEvents(boardId: string) {
    if (fallback !== null) return fallback.loadEvents(boardId);
    if (db === null) return err<PortError>({ code: 'UNAVAILABLE', message: 'El almacenamiento no está listo.' });
    try {
      const rows = await runTransaction<readonly unknown[]>(db, [STORE_EVENTS], 'readonly', (scope, done) => {
        scope.getAllByBoard(STORE_EVENTS, boardId, done);
      });
      const stored = rows.filter(isBoardEvent).map(sanitizeEvent);
      const unwritten = pending === null || pending.reset ? [] : pending.events;
      return ok([...unwritten.filter((event) => event.boardId === boardId), ...stored]);
    } catch (error) {
      return err(toPortError(error));
    }
  }

  return { load, commit, replaceAll, loadEvents };
}
