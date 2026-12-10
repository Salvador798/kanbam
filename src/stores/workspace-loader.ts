// Startup orchestration: turns what the persistence port stores into the workspace a store starts from.
import type { Board, Ctx, Workspace } from '../domain/index.ts';
import type { DemoFactory, PreferencesPersistence, WorkspacePersistence } from '../services/ports.ts';

export interface LoadWorkspaceDeps {
  readonly persistence: WorkspacePersistence;
  /** Source of the per-device active board id; the first live board is used when absent. */
  readonly preferences?: PreferencesPersistence | undefined;
  readonly createDemo: DemoFactory;
  readonly clock: () => string;
  readonly newId: () => string;
}

export interface LoadedWorkspace {
  readonly workspace: Workspace;
  /** Set when some stored boards were unreadable and left out. */
  readonly warning?: string;
}

/**
 * Loads the stored boards, seeding the demo workspace into an empty account, and picks the active
 * board: the remembered one, else the first live board, else the first board. Rejects when storage
 * cannot be read or holds no readable board (nothing is modified in that case).
 */
export async function loadWorkspace(deps: LoadWorkspaceDeps): Promise<LoadedWorkspace> {
  let stored = await deps.persistence.loadBoards();
  if (stored.boards.length === 0 && stored.skipped === 0) {
    const ctx: Ctx = { now: deps.clock(), newId: deps.newId };
    await deps.persistence.seedWorkspace(deps.createDemo(ctx, new Date(ctx.now)));
    // another tab may have seeded first: always read back what is stored
    stored = await deps.persistence.loadBoards();
  }
  const { boards, skipped } = stored;
  if (boards.length === 0) {
    throw new Error('Los tableros guardados no se pudieron leer; no se modificó ningún dato.');
  }
  const remembered = deps.preferences?.loadActiveBoardId() ?? null;
  const active =
    boards.find((board) => board.id === remembered) ??
    boards.find((board) => board.archivedAt === null) ??
    (boards[0] as Board);
  return {
    workspace: { boards, activeBoardId: active.id },
    ...(skipped > 0 ? { warning: `Se omitieron ${skipped} tablero(s) con datos no válidos.` } : {}),
  };
}
