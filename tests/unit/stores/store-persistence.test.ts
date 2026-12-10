import { describe, expect, it, vi } from 'vitest';
import type { PortError } from '../../../src/stores/index.ts';
import { addColumn } from '../../../src/domain/index.ts';
import type { Board, Workspace } from '../../../src/domain/index.ts';
import { labelColorForName } from '../../../src/domain/index.ts';
import { ctx, emptyBoard, unwrapOk } from '../../support/v3.ts';
import { createLocalStoragePreferences } from '../../../src/services/index.ts';
import { NOW, buildBoard, createManualPersistence, createTestStore } from '../../support/store.ts';

function twoBoards(): Workspace {
  const first = buildBoard([{ title: 'A1' }]);
  const second: Board = {
    ...buildBoard([{ title: 'B1' }], emptyBoard({ id: 'board-two', name: 'Segundo' })),
  };
  return { boards: [first, second], activeBoardId: first.id };
}

describe('events on commit', () => {
  it('emits diffBoard events with origin user on mutations', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const a = store.getColumnTasks('todo')[0];
    if (!a) throw new Error('missing task');

    store.addTask({ title: 'B' });
    store.moveTask(a.id, 'done');
    await store.flush();

    const events = repository.commits.flatMap((commit) => commit.events);
    expect(events.map((event) => event.type)).toEqual(['task.created', 'task.moved']);
    expect(events.every((event) => event.origin === 'user' && event.at === NOW)).toBe(true);
    expect(events[1]).toMatchObject({ type: 'task.moved', taskId: a.id, from: 'todo', to: 'done' });
  });

  it('emits compensating events with origin undo and redo', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const a = store.getColumnTasks('todo')[0];
    if (!a) throw new Error('missing task');
    store.moveTask(a.id, 'done');

    store.undo();
    store.redo();
    await store.flush();

    const events = repository.commits.flatMap((commit) => commit.events);
    expect(events.map((event) => [event.type, event.origin])).toEqual([
      ['task.moved', 'user'],
      ['task.moved', 'undo'],
      ['task.moved', 'redo'],
    ]);
    expect(events[1]).toMatchObject({ from: 'done', to: 'todo' });
  });

  it('does not emit events for an in-column reorder', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }, { title: 'B' }]);
    const a = store.getColumnTasks('todo')[0];
    if (!a) throw new Error('missing task');

    store.reorderTask(a.id, 1);
    await store.flush();

    expect(repository.commits.flatMap((commit) => commit.events)).toEqual([]);
    expect(repository.commits).toHaveLength(1);
  });

  it('bumps the board rev by one per mutation', () => {
    const { store } = createTestStore([{ title: 'A' }]);
    const start = store.getBoard().rev;

    store.addTask({ title: 'B' });
    store.addTask({ title: 'C' });

    expect(store.getBoard().rev).toBe(start + 2);
  });
});

describe('write queue', () => {
  it('sends the first change at once and keeps writes serial', async () => {
    const handle: { pending: ReturnType<typeof createManualPersistence>['pending'] | null } = { pending: null };
    const { store } = createTestStore([{ title: 'A' }], {
      wrap: (repository) => {
        const created = createManualPersistence(repository);
        handle.pending = created.pending;
        return created.persistence;
      },
    });
    const pending = handle.pending;
    if (!pending) throw new Error('no queue');

    store.addTask({ title: 'B' });
    expect(pending).toHaveLength(1);
    expect(store.getState().persistence).toBe('saving');

    store.addTask({ title: 'C' });
    expect(pending).toHaveLength(1);

    pending[0]?.resolve();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1]?.resolve();
    await store.flush();

    expect(store.getState().persistence).toBe('idle');
  });

  it('coalesces queued changes per board with the latest snapshot and joined events', async () => {
    const handle: { pending: ReturnType<typeof createManualPersistence>['pending'] | null } = { pending: null };
    const { store } = createTestStore([{ title: 'A' }], {
      wrap: (repository) => {
        const created = createManualPersistence(repository);
        handle.pending = created.pending;
        return created.persistence;
      },
    });
    const pending = handle.pending;
    if (!pending) throw new Error('no queue');
    const initialRev = store.getBoard().rev;
    const boardId = store.getBoard().id;

    store.addTask({ title: 'B' });
    const afterFirst = store.getBoard().rev;
    store.addTask({ title: 'C' });
    store.addTask({ title: 'D' });
    const latest = store.getBoard();

    pending[0]?.resolve();
    await vi.waitFor(() => expect(pending).toHaveLength(2));

    const first = pending[0]?.change;
    const second = pending[1]?.change;
    expect(first?.expectedRevs).toEqual({ [boardId]: initialRev });
    expect(first?.putBoards.map((board) => board.rev)).toEqual([afterFirst]);
    expect(second?.expectedRevs).toEqual({ [boardId]: afterFirst });
    expect(second?.putBoards).toEqual([latest]);
    expect(second?.events.map((event) => event.type)).toEqual(['task.created', 'task.created']);

    pending[1]?.resolve();
    await store.flush();
    expect(store.getState().persistence).toBe('idle');
  });

  it('records the confirmed rev so later writes expect it (no false STALE)', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const errors: PortError[] = [];
    store.onPersistError((error) => errors.push(error));

    store.addTask({ title: 'B' });
    await store.flush();
    store.addTask({ title: 'C' });
    await store.flush();

    expect(errors).toEqual([]);
    expect(repository.commits).toHaveLength(2);
    expect(repository.snapshot().workspace.boards[0]?.rev).toBe(store.getBoard().rev);
    expect(store.getState().persistence).toBe('idle');
  });
});

describe('persistence errors', () => {
  it('notifies onPersistError listeners and flags the state', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const listener = vi.fn();
    const unsubscribe = store.onPersistError(listener);
    repository.failNext({ code: 'QUOTA', message: 'sin espacio' });

    store.addTask({ title: 'B' });
    await store.flush();

    expect(listener).toHaveBeenCalledWith({ code: 'QUOTA', message: 'sin espacio' });
    expect(store.getState().persistence).toBe('error');

    unsubscribe();
    repository.failNext({ code: 'QUOTA', message: 'otra vez' });
    store.addTask({ title: 'C' });
    await store.flush();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reports STALE with the reload message when another tab wrote first', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const errors: PortError[] = [];
    store.onPersistError((error) => errors.push(error));
    const stored = repository.snapshot().workspace.boards[0];
    if (!stored) throw new Error('missing board');
    await repository.commit({
      putBoards: [{ ...stored, rev: stored.rev + 7 }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [stored.id]: stored.rev },
    });

    store.addTask({ title: 'B' });
    await store.flush();

    expect(errors).toEqual([
      { code: 'STALE', message: 'Datos modificados en otra pestaña; recarga.' },
    ]);
    expect(store.getState().persistence).toBe('error');
  });

  it('retries a failed batch together with the next change', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    store.onPersistError(() => undefined);
    repository.failNext({ code: 'WRITE_FAILED', message: 'boom' });

    store.addTask({ title: 'B' });
    await store.flush();
    store.addTask({ title: 'C' });
    await store.flush();

    const titles = repository.snapshot().workspace.boards[0]?.tasks.map((task) => task.title);
    expect(titles).toEqual(['A', 'B', 'C']);
    expect(repository.snapshot().events.map((event) => event.type)).toEqual(['task.created', 'task.created']);
    expect(store.getState().persistence).toBe('idle');
  });
});

describe('workspace boards and history', () => {
  it('mutates the active board only and remembers the active board on a switch', async () => {
    const preferences = createLocalStoragePreferences(null);
    const { store, repository } = createTestStore([], { workspace: twoBoards(), preferences });
    expect(store.getBoard().name).toBe('Test board');

    expect(store.switchBoard('board-two').ok).toBe(true);
    store.addTask({ title: 'En el segundo' });
    await store.flush();

    const snapshot = repository.snapshot().workspace;
    expect(preferences.loadActiveBoardId()).toBe('board-two');
    expect(snapshot.boards.find((board) => board.id === 'board-two')?.tasks.map((task) => task.title)).toEqual([
      'B1',
      'En el segundo',
    ]);
    expect(snapshot.boards.find((board) => board.id !== 'board-two')?.tasks.map((task) => task.title)).toEqual(['A1']);
    expect(repository.commits.at(-1)?.expectedRevs).toEqual({ 'board-two': 1 });
  });

  it('resets undo/redo history when switching boards', () => {
    const { store } = createTestStore([], { workspace: twoBoards() });
    store.addTask({ title: 'X' });
    store.undo();
    expect(store.canUndo() || store.canRedo()).toBe(true);

    store.switchBoard('board-two');

    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.undo().ok).toBe(false);
  });

  it('resets filters on a board switch and rejects unknown boards', () => {
    const { store } = createTestStore([], { workspace: twoBoards() });
    store.setFilters({ search: 'a' });

    expect(store.switchBoard('nope').ok).toBe(false);
    expect(store.getFilters().search).toBe('a');

    store.switchBoard('board-two');
    expect(store.hasActiveFilters()).toBe(false);
  });

  it('keeps the new rev after an import so later writes are not stale', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    const errors: PortError[] = [];
    store.onPersistError((error) => errors.push(error));
    const exported = await store.exportJson();
    if (!exported.ok) throw new Error(exported.error.message);

    store.addTask({ title: 'B' });
    expect(store.importJson(exported.value).ok).toBe(true);
    store.addTask({ title: 'C' });
    await store.flush();

    expect(errors).toEqual([]);
    expect(store.getBoard().tasks.map((task) => task.title)).toEqual(['A', 'C']);
  });

  it('exports every board with its stored events', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    store.addTask({ title: 'B' });

    const exported = await store.exportJson();

    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const parsed: unknown = JSON.parse(exported.value);
    expect(parsed).toMatchObject({ app: 'kanbam', schemaVersion: 3 });
    expect(JSON.stringify(parsed)).toContain('task.created');
  });
});

describe('labels', () => {
  it('finds existing labels case-insensitively and creates missing ones with a deterministic color', async () => {
    const { store, repository } = createTestStore([{ title: 'A', tags: ['Bug'] }]);
    const bug = store.getLabels()[0];
    if (!bug) throw new Error('missing label');

    const resolved = store.resolveLabelNames(['bug', ' Nueva ', 'nueva', 'Otra']);

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value).toHaveLength(3);
    expect(resolved.value[0]).toBe(bug.id);
    const created = store.getLabels().find((label) => label.name === 'Nueva');
    expect(created).toMatchObject({ name: 'Nueva', color: labelColorForName('Nueva') });
    expect(resolved.value[1]).toBe(created?.id);
    expect(store.getLabels().map((label) => label.name)).toEqual(['Bug', 'Nueva', 'Otra']);
    await store.flush();
    expect(repository.snapshot().workspace.boards[0]?.labels).toHaveLength(3);
  });

  it('does not touch the board or history when every name already exists', () => {
    const { store } = createTestStore([{ title: 'A', tags: ['Bug'] }]);
    const before = store.getBoard();

    const resolved = store.resolveLabelNames(['BUG']);

    expect(resolved.ok).toBe(true);
    expect(store.getBoard()).toBe(before);
  });

  it('keeps label creation out of the undo history', () => {
    const { store } = createTestStore();

    store.resolveLabelNames(['Nueva']);

    expect(store.canUndo()).toBe(false);
  });

  it('rejects invalid names without creating anything', () => {
    const { store } = createTestStore();

    const tooLong = store.resolveLabelNames(['x'.repeat(40)]);

    expect(tooLong.ok).toBe(false);
    expect(store.getLabels()).toEqual([]);
  });

  it('filters visible tasks by label id', () => {
    const { store } = createTestStore([
      { title: 'A', tags: ['Bug'] },
      { title: 'B', tags: ['UI'] },
    ]);
    const bug = store.getLabels().find((label) => label.name === 'Bug');

    store.setFilters({ labelId: bug?.id ?? '' });

    expect(store.getVisibleColumnTasks('todo').map((task) => task.title)).toEqual(['A']);
  });
});

describe('reference date', () => {
  it('derives due-date filtering from the injected clock', () => {
    const { store } = createTestStore([
      { title: 'Vencida', dueDate: '2026-03-01' },
      { title: 'En plazo', dueDate: '2026-04-30' },
    ]);

    store.setFilters({ dueStatus: 'overdue' });

    expect(store.getVisibleColumnTasks('todo').map((task) => task.title)).toEqual(['Vencida']);
    expect(store.getReferenceDate().toISOString()).toBe(NOW);
  });
});

describe('dynamic columns', () => {
  it('works on a custom five-column board', () => {
    const base = unwrapOk(
      addColumn(emptyBoard(), { title: 'QA' }, ctx()),
    );
    const workspace: Workspace = { boards: [base], activeBoardId: base.id };
    const { store } = createTestStore([], { workspace });

    expect(store.getColumns()).toHaveLength(5);
    const result = store.addTask({ title: 'Nueva' });

    expect(result.ok).toBe(true);
    expect(store.getColumnTasks(store.getColumns()[0]?.id ?? '')).toHaveLength(1);
    expect(Object.keys(store.getWipEvaluations())).toHaveLength(5);
  });
});

describe('flush', () => {
  it('resolves true when everything is saved', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    store.addTask({ title: 'B' });
    expect(await store.flush()).toBe(true);
  });

  it('resolves false when a write failed and keeps failing, true once the retry succeeds', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    repository.failNext({ code: 'UNAVAILABLE', message: 'offline' });
    store.addTask({ title: 'B' });
    expect(await store.flush()).toBe(false);
    expect(store.getState().persistence).toBe('error');
    // flush retries the retained write
    expect(await store.flush()).toBe(true);
    expect(repository.commits).toHaveLength(1);
    expect(store.getState().persistence).toBe('idle');
  });

  it('resolves false after a stale write that can never succeed', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    repository.failNext({ code: 'STALE', message: 'stale' });
    store.addTask({ title: 'B' });
    expect(await store.flush()).toBe(false);
  });
});
