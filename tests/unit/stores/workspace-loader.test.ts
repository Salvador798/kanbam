import { describe, expect, it } from 'vitest';
import { createSeedWorkspace } from '../../../src/domain/index.ts';
import type { Board } from '../../../src/domain/index.ts';
import { createLocalStoragePreferences } from '../../../src/services/index.ts';
import type { StoredBoards, WorkspaceBundle, WorkspacePersistence } from '../../../src/services/ports.ts';
import { loadWorkspace } from '../../../src/stores/workspace-loader.ts';
import { createMemoryWorkspaceRepository } from '../../support/memory-repository.ts';
import { counterIds } from '../../support/store.ts';
import { FIXED_NOW, emptyBoard } from '../../support/v3.ts';

const ACTIVE_KEY = 'kanbam:active-board:user-1';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

function persistenceWith(
  boards: readonly Board[],
  skipped = 0,
  onSeed: (bundle: WorkspaceBundle) => void = () => undefined,
): WorkspacePersistence & { seeds: number } {
  const base = createMemoryWorkspaceRepository({ initial: { workspace: { boards: [], activeBoardId: '' } } });
  let stored: StoredBoards = { boards, skipped };
  const result = {
    ...base,
    seeds: 0,
    loadBoards: () => Promise.resolve(stored),
    seedWorkspace: (bundle: WorkspaceBundle) => {
      result.seeds += 1;
      onSeed(bundle);
      stored = { boards: bundle.workspace.boards, skipped: 0 };
      return Promise.resolve();
    },
  };
  return result;
}

const deps = (persistence: WorkspacePersistence, storage = memoryStorage()) => ({
  persistence,
  preferences: createLocalStoragePreferences(storage, 'user-1'),
  createDemo: createSeedWorkspace,
  clock: () => FIXED_NOW,
  newId: counterIds('seed'),
});

describe('loadWorkspace', () => {
  it('seeds the demo workspace when the account has no boards, then reads back what is stored', async () => {
    const persistence = persistenceWith([]);
    const { workspace, warning } = await loadWorkspace(deps(persistence));
    expect(persistence.seeds).toBe(1);
    expect(workspace.boards.length).toBeGreaterThanOrEqual(1);
    expect(workspace.activeBoardId).toBe(workspace.boards[0]?.id);
    expect(warning).toBeUndefined();
  });

  it('does not seed when boards exist, and warns about the skipped invalid ones', async () => {
    const persistence = persistenceWith([emptyBoard({ id: 'a' }), emptyBoard({ id: 'b' })], 1);
    const { workspace, warning } = await loadWorkspace(deps(persistence));
    expect(persistence.seeds).toBe(0);
    expect(workspace.boards.map((b) => b.id)).toEqual(['a', 'b']);
    expect(warning).toMatch(/1 tablero/);
  });

  it('does not seed an account whose only rows are invalid, and fails without touching data', async () => {
    const persistence = persistenceWith([], 2);
    await expect(loadWorkspace(deps(persistence))).rejects.toThrow(/no se pudieron leer/);
    expect(persistence.seeds).toBe(0);
  });

  it('restores the stored active board', async () => {
    const persistence = persistenceWith([emptyBoard({ id: 'a' }), emptyBoard({ id: 'b' })]);
    const { workspace } = await loadWorkspace(deps(persistence, memoryStorage({ [ACTIVE_KEY]: 'b' })));
    expect(workspace.activeBoardId).toBe('b');
  });

  it('falls back to the first live board when the stored id is unknown or missing', async () => {
    const archived = { ...emptyBoard({ id: 'a' }), archivedAt: FIXED_NOW };
    const persistence = persistenceWith([archived, emptyBoard({ id: 'b' })]);
    const unknown = await loadWorkspace(deps(persistence, memoryStorage({ [ACTIVE_KEY]: 'missing' })));
    expect(unknown.workspace.activeBoardId).toBe('b');
    const none = await loadWorkspace(deps(persistence));
    expect(none.workspace.activeBoardId).toBe('b');
  });

  it('falls back to the first board when every board is archived', async () => {
    const archived = (id: string): Board => ({ ...emptyBoard({ id }), archivedAt: FIXED_NOW });
    const { workspace } = await loadWorkspace(deps(persistenceWith([archived('a'), archived('b')])));
    expect(workspace.activeBoardId).toBe('a');
  });

  it('works without preferences', async () => {
    const { workspace } = await loadWorkspace({ ...deps(persistenceWith([emptyBoard({ id: 'a' })])), preferences: undefined });
    expect(workspace.activeBoardId).toBe('a');
  });
});
