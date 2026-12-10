import { describe, expect, it } from 'vitest';
import { buildBoard, createTestStore } from '../../support/store.ts';
import { emptyBoard } from '../../support/v3.ts';
import type { Workspace } from '../../../src/domain/index.ts';
import { createLocalStoragePreferences } from '../../../src/services/index.ts';

describe('board management', () => {
  it('createBoard adds a board with default columns and activates it', async () => {
    const preferences = createLocalStoragePreferences(null);
    const { store, repository } = createTestStore([{ title: 'A' }], { preferences });
    const first = store.getActiveBoardId();

    expect(store.createBoard('  Nuevo  ').ok).toBe(true);
    await store.flush();

    expect(store.getActiveBoardId()).not.toBe(first);
    expect(store.getBoard().name).toBe('Nuevo');
    expect(store.getColumns()).toHaveLength(4);
    expect(store.getBoards().map((board) => board.name)).toEqual(['Test board', 'Nuevo']);
    const commit = repository.commits.at(-1);
    expect(commit?.putBoards.map((board) => board.name)).toEqual(['Nuevo']);
    expect(preferences.loadActiveBoardId()).toBe(store.getActiveBoardId());
    expect(commit?.events.map((event) => event.type)).toEqual(['board.created']);
  });

  it('createBoard rejects an empty name', () => {
    const { store } = createTestStore();
    const result = store.createBoard('   ');
    expect(result.ok).toBe(false);
    expect(store.getBoards()).toHaveLength(1);
  });

  it('createBoard resets undo history and filters', () => {
    const { store } = createTestStore([{ title: 'A' }]);
    store.addTask({ title: 'B' });
    store.setFilters({ search: 'x' });
    expect(store.canUndo()).toBe(true);

    store.createBoard('Otro');

    expect(store.canUndo()).toBe(false);
    expect(store.hasActiveFilters()).toBe(false);
  });

  it('renameBoard persists a board.renamed event', async () => {
    const { store, repository } = createTestStore();
    const id = store.getActiveBoardId();

    expect(store.renameBoard(id, 'Renombrado').ok).toBe(true);
    await store.flush();

    expect(store.getBoard().name).toBe('Renombrado');
    expect(repository.commits.at(-1)?.events).toMatchObject([
      { type: 'board.renamed', from: 'Test board', to: 'Renombrado' },
    ]);
    expect(store.renameBoard(id, '').ok).toBe(false);
    expect(store.renameBoard('missing', 'x').ok).toBe(false);
  });

  it('renaming the active board is not an undo step', () => {
    const { store } = createTestStore([{ title: 'A' }]);
    store.addTask({ title: 'B' });
    store.renameBoard(store.getActiveBoardId(), 'Nuevo nombre');

    expect(store.canUndo()).toBe(false);
    expect(store.undo().ok).toBe(false);
    expect(store.getBoard().name).toBe('Nuevo nombre');
  });

  it('duplicateBoard copies the board without activating it', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const original = store.getActiveBoardId();

    expect(store.duplicateBoard(original).ok).toBe(true);
    await store.flush();

    expect(store.getActiveBoardId()).toBe(original);
    const names = store.getBoards().map((board) => board.name);
    expect(names).toEqual(['Test board', 'Test board (copia)']);
    expect(repository.commits.at(-1)?.events.map((event) => event.type)).toEqual([
      'board.created',
      'task.created',
    ]);
    expect(store.duplicateBoard('missing').ok).toBe(false);
  });

  it('archiveBoard hides the board, switches the active one and resets history', async () => {
    const preferences = createLocalStoragePreferences(null);
    const { store, repository } = createTestStore([{ title: 'A' }], { preferences });
    const first = store.getActiveBoardId();
    store.createBoard('Segundo');
    const second = store.getActiveBoardId();
    store.addTask({ title: 'T' });
    await store.flush();

    expect(store.archiveBoard(second).ok).toBe(true);
    await store.flush();

    expect(store.getActiveBoardId()).toBe(first);
    expect(store.getBoards().map((board) => board.id)).toEqual([first]);
    expect(store.getArchivedBoards().map((board) => board.id)).toEqual([second]);
    expect(store.canUndo()).toBe(false);
    expect(repository.commits.at(-1)?.events.map((event) => event.type)).toEqual(['board.archived']);
    expect(preferences.loadActiveBoardId()).toBe(first);
  });

  it('archiveBoard refuses the last live board', () => {
    const { store } = createTestStore();
    expect(store.archiveBoard(store.getActiveBoardId()).ok).toBe(false);
  });

  it('restoreBoard brings an archived board back', async () => {
    const { store, repository } = createTestStore();
    store.createBoard('Segundo');
    const second = store.getActiveBoardId();
    store.archiveBoard(second);
    await store.flush();

    expect(store.restoreBoard(second).ok).toBe(true);
    await store.flush();

    expect(store.getArchivedBoards()).toEqual([]);
    expect(store.getBoards()).toHaveLength(2);
    expect(repository.commits.at(-1)?.events.map((event) => event.type)).toEqual(['board.restored']);
    expect(store.restoreBoard(second).ok).toBe(false);
  });

  it('deleteBoard persists the deletion and removes the board events', async () => {
    const { store, repository } = createTestStore([{ title: 'A' }]);
    const first = store.getActiveBoardId();
    store.createBoard('Segundo');
    const second = store.getActiveBoardId();
    store.addTask({ title: 'T' });
    await store.flush();

    expect(store.deleteBoard(second).ok).toBe(true);
    await store.flush();

    expect(store.getActiveBoardId()).toBe(first);
    expect(store.getBoards().map((board) => board.id)).toEqual([first]);
    expect(repository.commits.at(-1)?.deleteBoardIds).toEqual([second]);
    expect(repository.commits.at(-1)?.expectedRevs[second]).toBeDefined();
    const events = await store.loadEvents(second);
    expect(events).toEqual({ ok: true, value: [] });
    expect(store.canUndo()).toBe(false);
  });

  it('deleteBoard refuses the last live board', () => {
    const { store } = createTestStore();
    expect(store.deleteBoard(store.getActiveBoardId()).ok).toBe(false);
  });

  it('create then delete before persistence leaves a consistent queue', async () => {
    const { store, repository } = createTestStore();
    const first = store.getActiveBoardId();
    store.createBoard('Efimero');
    store.deleteBoard(store.getActiveBoardId());
    await store.flush();

    expect(store.getBoards().map((board) => board.id)).toEqual([first]);
    const stored = await repository.load();
    expect(stored.workspace.boards.map((board) => board.id)).toEqual([first]);
    const events = await store.loadEvents();
    expect(events.ok && events.value.some((event) => event.type === 'board.created')).toBe(false);
  });

  it('switchBoard still resets history and exposes selectors with several boards', () => {
    const first = buildBoard([{ title: 'A' }]);
    const second = emptyBoard({ id: 'b2', name: 'Dos', archivedAt: '2026-01-01T00:00:00.000Z' });
    const workspace: Workspace = { boards: [first, second], activeBoardId: first.id };
    const { store } = createTestStore([], { workspace });

    expect(store.getBoards().map((board) => board.id)).toEqual([first.id]);
    expect(store.getArchivedBoards().map((board) => board.id)).toEqual(['b2']);
    expect(store.getActiveBoardId()).toBe(first.id);
  });
});
