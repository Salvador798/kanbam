// In-memory WorkspacePersistence: starts from the workspace it is given; nothing survives a reload.
import type { PersistChange, PortError, StoredBoards, WorkspaceBundle, WorkspacePersistence } from '../../src/services/ports.ts';
import type { BoardEvent } from '../../src/domain/events.ts';
import type { Board, Workspace } from '../../src/domain/model.ts';
import { STALE_MESSAGE } from '../../src/domain/index.ts';
import { findStaleBoardId, nextBoardOrder } from './persist-rules.ts';
import { err, ok } from '../../src/domain/result.ts';

export interface MemoryWorkspaceRepositoryOptions {
  /** Data the repository starts from. */
  readonly initial: { readonly workspace: Workspace; readonly events?: readonly BoardEvent[] };
}

export interface MemoryWorkspaceRepository extends WorkspacePersistence {
  /** Makes the next `commit` / `replaceAll` fail with this error (then resets). */
  failNext(error: PortError): void;
  /** Test convenience, not part of the port: the stored workspace (active id comes from the data it was given). */
  load(): Promise<{ workspace: Workspace }>;
  /** Every change accepted by `commit`, in order. */
  readonly commits: readonly PersistChange[];
  snapshot(): { readonly workspace: Workspace; readonly events: readonly BoardEvent[] };
}

export function createMemoryWorkspaceRepository(
  options: MemoryWorkspaceRepositoryOptions,
): MemoryWorkspaceRepository {
  const boards = new Map<string, Board>();
  let order: readonly string[] = [];
  let activeBoardId = '';
  let events: BoardEvent[] = [];
  let pendingFailure: PortError | null = null;
  const commits: PersistChange[] = [];
  adopt(options.initial.workspace, options.initial.events ?? []);

  function adopt(workspace: Workspace, newEvents: readonly BoardEvent[]): void {
    boards.clear();
    workspace.boards.forEach((board) => boards.set(board.id, board));
    order = workspace.boards.map((board) => board.id);
    activeBoardId = workspace.activeBoardId;
    events = [...newEvents];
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
      return { workspace: currentWorkspace(), events: [...events] };
    },
    load() {
      return Promise.resolve({ workspace: currentWorkspace() });
    },
    loadBoards(): Promise<StoredBoards> {
      return Promise.resolve({ boards: currentWorkspace().boards, skipped: 0 });
    },
    seedWorkspace(bundle: WorkspaceBundle) {
      if (boards.size === 0) adopt(bundle.workspace, bundle.events);
      return Promise.resolve();
    },
    commit(change) {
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
      commits.push(change);
      return Promise.resolve(ok(undefined));
    },
    replaceAll(workspace, newEvents) {
      const failure = takeFailure();
      if (failure !== null) return Promise.resolve(err(failure));
      adopt(workspace, newEvents);
      return Promise.resolve(ok(undefined));
    },
    loadEvents(boardId) {
      const own = events
        .filter((event) => event.boardId === boardId)
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      return Promise.resolve(ok(own));
    },
  };
}
