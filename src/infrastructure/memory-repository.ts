// In-memory WorkspacePersistence: fallback when IndexedDB is unavailable and test fake.
import type { PersistChange, PortError, WorkspacePersistence } from '../application/ports.ts';
import type { BoardEvent } from '../domain/events.ts';
import type { Board, Workspace } from '../domain/model.ts';
import { resolveInitialData } from './bootstrap.ts';
import type { InitialData } from './bootstrap.ts';
import { findStaleBoardId, nextBoardOrder, STALE_MESSAGE } from './persist-rules.ts';
import { err, ok } from './v2/result.ts';
import { resolveDefaultStorage } from './v2/storage.ts';
import type { StorageAdapter } from './v2/storage.ts';

export interface MemoryWorkspaceRepositoryOptions {
  readonly clock: () => string;
  readonly newId: () => string;
  /** `undefined` uses `localStorage`; `null` skips the localStorage seed source. */
  readonly storage?: StorageAdapter | null;
  /** Data to start from instead of localStorage/seed (test convenience). */
  readonly initial?: { readonly workspace: Workspace; readonly events?: readonly BoardEvent[] };
  /** Warning reported on every `load()` (e.g. persistence is unavailable). */
  readonly persistentWarning?: string;
}

export interface MemoryWorkspaceRepository extends WorkspacePersistence {
  /** Makes the next `commit` / `replaceAll` fail with this error (then resets). */
  failNext(error: PortError): void;
  /** Every change accepted by `commit`, in order. */
  readonly commits: readonly PersistChange[];
  snapshot(): { readonly workspace: Workspace; readonly events: readonly BoardEvent[] };
}

function joinWarnings(...parts: readonly (string | undefined)[]): string | undefined {
  const present = parts.filter((part): part is string => part !== undefined);
  return present.length > 0 ? present.join(' ') : undefined;
}

export function createMemoryWorkspaceRepository(
  options: MemoryWorkspaceRepositoryOptions,
): MemoryWorkspaceRepository {
  const { clock, newId } = options;
  const boards = new Map<string, Board>();
  let order: readonly string[] = [];
  let activeBoardId = '';
  let events: BoardEvent[] = [];
  let initialWarning: string | undefined;
  let initialized = false;
  let pendingFailure: PortError | null = null;
  const commits: PersistChange[] = [];

  function adopt(workspace: Workspace, newEvents: readonly BoardEvent[]): void {
    boards.clear();
    workspace.boards.forEach((board) => boards.set(board.id, board));
    order = workspace.boards.map((board) => board.id);
    activeBoardId = workspace.activeBoardId;
    events = [...newEvents];
  }

  function initialize(): void {
    if (initialized) return;
    initialized = true;
    if (options.initial !== undefined) {
      adopt(options.initial.workspace, options.initial.events ?? []);
      return;
    }
    const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
    const data: InitialData = resolveInitialData(storage, { now: clock(), newId });
    adopt(data.workspace, data.events);
    initialWarning = data.warning;
  }

  function currentWorkspace(): Workspace {
    return {
      boards: order.flatMap((id) => boards.get(id) ?? []),
      activeBoardId,
    };
  }

  function takeFailure(): PortError | null {
    const failure = pendingFailure;
    pendingFailure = null;
    return failure;
  }

  return {
    commits,
    failNext(error) {
      pendingFailure = error;
    },
    snapshot() {
      initialize();
      return { workspace: currentWorkspace(), events: [...events] };
    },
    load() {
      initialize();
      const warning = joinWarnings(options.persistentWarning, initialWarning);
      initialWarning = undefined;
      return Promise.resolve(
        warning === undefined
          ? { workspace: currentWorkspace() }
          : { workspace: currentWorkspace(), warning },
      );
    },
    commit(change) {
      initialize();
      const failure = takeFailure();
      if (failure !== null) return Promise.resolve(err(failure));
      const stale = findStaleBoardId(change, (id) => boards.get(id)?.rev);
      if (stale !== null) {
        return Promise.resolve(err({ code: 'STALE', message: STALE_MESSAGE }));
      }
      order = nextBoardOrder(order, change);
      change.deleteBoardIds.forEach((id) => boards.delete(id));
      change.putBoards.forEach((board) => boards.set(board.id, board));
      const deleted = new Set(change.deleteBoardIds);
      events = [...events.filter((event) => !deleted.has(event.boardId)), ...change.events];
      if (change.activeBoardId !== undefined) activeBoardId = change.activeBoardId;
      commits.push(change);
      return Promise.resolve(ok(undefined));
    },
    replaceAll(workspace, newEvents) {
      initialize();
      const failure = takeFailure();
      if (failure !== null) return Promise.resolve(err(failure));
      adopt(workspace, newEvents);
      return Promise.resolve(ok(undefined));
    },
    loadEvents(boardId) {
      initialize();
      const own = events
        .filter((event) => event.boardId === boardId)
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      return Promise.resolve(ok(own));
    },
  };
}
