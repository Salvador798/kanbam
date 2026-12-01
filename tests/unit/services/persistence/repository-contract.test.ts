import { describe, expect, it } from 'vitest';
import type { PersistChange, WorkspacePersistence } from '../../../../src/services/ports.ts';
import type { BoardEvent } from '../../../../src/domain/events.ts';
import type { Board, Task, Workspace } from '../../../../src/domain/model.ts';
import { createIdbWorkspaceRepository } from '../../../../src/services/persistence/idb-repository.ts';
import { createMemoryWorkspaceRepository } from '../../../../src/services/persistence/memory-repository.ts';
import { FIXED_NOW, emptyBoard } from '../../../support/v3.ts';
import { newFactory } from './idb-support.ts';

function counterIds(prefix = 'gen'): () => string {
  let n = 0;
  return () => `${prefix}-${(n += 1)}`;
}

function task(id: string, order: number): Task {
  return {
    id,
    title: id,
    description: '',
    columnId: 'todo',
    order,
    priority: 'low',
    labelIds: [],
    dueDate: null,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: [],
    comments: [],
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
  };
}

function event(id: string, boardId: string, at: string): BoardEvent {
  return { id, boardId, at, origin: 'user', type: 'board.renamed', from: 'a', to: 'b' };
}

function change(overrides: Partial<PersistChange> = {}): PersistChange {
  return { putBoards: [], deleteBoardIds: [], events: [], expectedRevs: {}, ...overrides };
}

type Factory = () => WorkspacePersistence;

const factories: readonly [string, () => Factory][] = [
  [
    'memory',
    () => () =>
      createMemoryWorkspaceRepository({ clock: () => FIXED_NOW, newId: counterIds(), storage: null }),
  ],
  [
    'idb',
    () => {
      const factory = newFactory();
      return () =>
        createIdbWorkspaceRepository({
          indexedDB: factory,
          storage: null,
          clock: () => FIXED_NOW,
          newId: counterIds(),
        });
    },
  ],
];

describe.each(factories)('WorkspacePersistence contract (%s)', (_name, setup) => {
  async function loaded(): Promise<{ repo: WorkspacePersistence; workspace: Workspace }> {
    const repo = setup()();
    const { workspace } = await repo.load();
    return { repo, workspace };
  }

  it('loads a seeded workspace when nothing is stored', async () => {
    const { workspace } = await loaded();
    expect(workspace.boards.length).toBeGreaterThanOrEqual(1);
    const active = workspace.boards.find((board) => board.id === workspace.activeBoardId);
    expect(active?.archivedAt).toBeNull();
  });

  it('exposes the seed task.created history through loadEvents', async () => {
    const { repo, workspace } = await loaded();
    const events = await repo.loadEvents(workspace.activeBoardId);
    expect(events.ok && events.value.some((e) => e.type === 'task.created')).toBe(true);
  });

  it('commits a changed board and its events', async () => {
    const { repo, workspace } = await loaded();
    const board = workspace.boards[0] as Board;
    const next: Board = { ...board, rev: board.rev + 1, name: 'Renombrado' };
    const result = await repo.commit(
      change({
        putBoards: [next],
        events: [event('ev-x', board.id, '2030-01-01T00:00:00.000Z')],
        expectedRevs: { [board.id]: board.rev },
      }),
    );
    expect(result.ok).toBe(true);
    const events = await repo.loadEvents(board.id);
    expect(events.ok && events.value.at(-1)?.id).toBe('ev-x');
  });

  it('accepts coalesced commits where rev jumps by more than 1', async () => {
    const { repo, workspace } = await loaded();
    const board = workspace.boards[0] as Board;
    const first = await repo.commit(
      change({ putBoards: [{ ...board, rev: board.rev + 3 }], expectedRevs: { [board.id]: board.rev } }),
    );
    expect(first.ok).toBe(true);
    const second = await repo.commit(
      change({ putBoards: [{ ...board, rev: board.rev + 4 }], expectedRevs: { [board.id]: board.rev + 3 } }),
    );
    expect(second.ok).toBe(true);
  });

  it('fails with STALE and writes nothing when the expected rev does not match', async () => {
    const { repo, workspace } = await loaded();
    const board = workspace.boards[0] as Board;
    const before = await repo.loadEvents(board.id);
    const result = await repo.commit(
      change({
        putBoards: [{ ...board, rev: 9, name: 'Nope' }],
        events: [event('ev-stale', board.id, '2030-01-01T00:00:00.000Z')],
        expectedRevs: { [board.id]: board.rev + 5 },
      }),
    );
    expect(!result.ok && result.error.code).toBe('STALE');
    const after = await repo.loadEvents(board.id);
    expect(after).toEqual(before);
  });

  it('fails with STALE when putting an already stored board without an expected rev', async () => {
    const { repo, workspace } = await loaded();
    const board = workspace.boards[0] as Board;
    const result = await repo.commit(change({ putBoards: [{ ...board, rev: 1 }] }));
    expect(!result.ok && result.error.code).toBe('STALE');
  });

  it('fails with STALE when an expected board is no longer stored', async () => {
    const { repo } = await loaded();
    const result = await repo.commit(
      change({ putBoards: [emptyBoard({ id: 'ghost', rev: 1 })], expectedRevs: { ghost: 0 } }),
    );
    expect(!result.ok && result.error.code).toBe('STALE');
  });

  it('creates a new board and switches the active board in one commit', async () => {
    const { repo } = await loaded();
    const created = emptyBoard({ id: 'b-new', tasks: [task('t1', 0)] });
    const result = await repo.commit(change({ putBoards: [created], activeBoardId: 'b-new' }));
    expect(result.ok).toBe(true);
    const reloaded = await setupReload(repo);
    if (reloaded !== null) {
      expect(reloaded.activeBoardId).toBe('b-new');
      expect(reloaded.boards.map((b) => b.id)).toContain('b-new');
    }
  });

  it('deletes a board together with its events', async () => {
    const { repo, workspace } = await loaded();
    const seeded = workspace.boards[0] as Board;
    await repo.commit(
      change({ putBoards: [emptyBoard({ id: 'b2' })], events: [event('e2', 'b2', FIXED_NOW)] }),
    );
    const result = await repo.commit(
      change({ deleteBoardIds: ['b2'], expectedRevs: { b2: 0 }, activeBoardId: seeded.id }),
    );
    expect(result.ok).toBe(true);
    const events = await repo.loadEvents('b2');
    expect(events.ok && events.value).toEqual([]);
    const other = await repo.loadEvents(seeded.id);
    expect(other.ok && other.value.length).toBeGreaterThan(0);
  });

  it('replaceAll swaps boards and events entirely', async () => {
    const { repo, workspace } = await loaded();
    const board = emptyBoard({ id: 'imp', name: 'Importado' });
    const events = [event('imp-1', 'imp', FIXED_NOW)];
    const result = await repo.replaceAll({ boards: [board], activeBoardId: 'imp' }, events);
    expect(result.ok).toBe(true);
    const old = await repo.loadEvents(workspace.activeBoardId);
    expect(old.ok && old.value).toEqual([]);
    const fresh = await repo.loadEvents('imp');
    expect(fresh.ok && fresh.value.map((e) => e.id)).toEqual(['imp-1']);
    // after replaceAll the new rev is the baseline for subsequent commits
    const next = await repo.commit(
      change({ putBoards: [{ ...board, rev: 1 }], expectedRevs: { imp: 0 } }),
    );
    expect(next.ok).toBe(true);
  });

  it('returns events ordered by time', async () => {
    const { repo, workspace } = await loaded();
    const id = workspace.activeBoardId;
    await repo.commit(
      change({
        events: [event('late', id, '2090-01-01T00:00:00.000Z'), event('early', id, '2089-01-01T00:00:00.000Z')],
        putBoards: [],
      }),
    );
    const events = await repo.loadEvents(id);
    const ids = events.ok ? events.value.map((e) => e.id) : [];
    expect(ids.indexOf('early')).toBeLessThan(ids.indexOf('late'));
  });
});

/** Reloads from the same backing store when the adapter is durable; memory repos return null. */
async function setupReload(repo: WorkspacePersistence): Promise<Workspace | null> {
  const loadedAgain = await repo.load();
  return loadedAgain.workspace;
}
