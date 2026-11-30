import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createBoardStore } from '../../../src/application/index.ts';
import type { BoardStore } from '../../../src/application/index.ts';
import {
  BOARD_STORAGE_KEY,
  createLocalStorageThemeRepository,
  createMemoryWorkspaceRepository,
  createSeedWorkspace,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
  labelColorForName,
} from '../../../src/infrastructure/index.ts';
import type { MemoryWorkspaceRepository, StorageAdapter } from '../../../src/infrastructure/index.ts';
import { NOW, counterIds } from './support.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageAdapter & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

async function setup(
  storage: StorageAdapter = createMemoryStorage(),
  themeStorage: StorageAdapter = storage,
): Promise<{ store: BoardStore; repository: MemoryWorkspaceRepository }> {
  const newId = counterIds('app');
  const repository = createMemoryWorkspaceRepository({ clock: () => NOW, newId, storage });
  const loaded = await repository.load();
  const store = createBoardStore({
    workspace: loaded.workspace,
    startupWarning: loaded.warning,
    persistence: repository,
    themes: createLocalStorageThemeRepository(themeStorage),
    serializer: { serialize: exportWorkspaceToJson, deserialize: importWorkspaceFromJson },
    createDemo: createSeedWorkspace,
    labelColor: labelColorForName,
    clock: () => NOW,
    newId,
  });
  return { store, repository };
}

function firstTodo(store: BoardStore): { id: string } {
  const columnId = store.getColumns()[0]?.id ?? '';
  const task = store.getColumnTasks(columnId)[0];
  if (!task) throw new Error('missing task');
  return task;
}

describe('board store', () => {
  it('seeds the board on first load and persists it', async () => {
    const { store, repository } = await setup();

    expect(store.getBoard().tasks.length).toBeGreaterThan(0);
    expect(repository.snapshot().workspace.boards[0]?.tasks.length).toBe(store.getBoard().tasks.length);
    expect(store.getStartupWarning()).toBeUndefined();
  });

  it('migrates a stored v2 board into the workspace on first load', async () => {
    const raw = readFileSync(new URL('../../fixtures/v2/persisted-tagged.json', import.meta.url), 'utf8');
    const { store } = await setup(createMemoryStorage({ [BOARD_STORAGE_KEY]: raw }));

    expect(store.getBoard().columns.map((column) => column.id)).toContain('todo');
    expect(store.getLabels().length).toBeGreaterThan(0);
    expect(store.getBoard().tasks.some((task) => task.labelIds.length > 0)).toBe(true);
  });

  it('exposes a startup warning when stored data is corrupt', async () => {
    const { store } = await setup(createMemoryStorage({ [BOARD_STORAGE_KEY]: '{not json' }));

    expect(store.getStartupWarning()).toBeTypeOf('string');
    expect(store.getBoard().tasks.length).toBeGreaterThan(0);
  });

  it('adds a task through the domain, persists it and notifies subscribers', async () => {
    const { store, repository } = await setup();
    const listener = vi.fn();
    store.subscribe(listener);
    const doneId = store.getColumns().find((column) => column.isDone)?.id ?? '';
    const labelIds = store.resolveLabelNames(['UI']);

    const result = store.addTask({
      title: '  Nueva tarea  ',
      labelIds: labelIds.ok ? labelIds.value : [],
      columnId: doneId,
    });

    expect(result.ok).toBe(true);
    expect(listener).toHaveBeenCalled();
    const added = store.getColumnTasks(doneId).find((task) => task.title === 'Nueva tarea');
    expect(added?.labelIds).toHaveLength(1);
    await store.flush();
    expect(JSON.stringify(repository.snapshot().workspace)).toContain('Nueva tarea');
  });

  it('surfaces a domain error without throwing, mutating or persisting', async () => {
    const { store, repository } = await setup();
    await store.flush();
    const before = store.getBoard();
    const commitsBefore = repository.commits.length;
    const listener = vi.fn();
    store.subscribe(listener);

    const result = store.addTask({ title: '   ' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBeTruthy();
    expect(store.getBoard()).toBe(before);
    await store.flush();
    expect(repository.commits.length).toBe(commitsBefore);
    expect(listener).not.toHaveBeenCalled();
  });

  it('reports a missing task on update, delete and move', async () => {
    const { store } = await setup();

    expect(store.updateTask('nope', { title: 'x' }).ok).toBe(false);
    expect(store.deleteTask('nope').ok).toBe(false);
    expect(store.moveTask('nope', 'done').ok).toBe(false);
  });

  it('updates, moves and deletes tasks', async () => {
    const { store } = await setup();
    const task = firstTodo(store);
    const doneId = store.getColumns().find((column) => column.isDone)?.id ?? '';

    expect(store.updateTask(task.id, { title: 'Renombrada' }).ok).toBe(true);
    expect(store.moveTask(task.id, doneId, 0).ok).toBe(true);
    expect(store.getColumnTasks(doneId)[0]?.title).toBe('Renombrada');
    expect(store.deleteTask(task.id).ok).toBe(true);
    expect(store.getBoard().tasks.some((t) => t.id === task.id)).toBe(false);
  });

  it('keeps the in-memory change and reports the failure out of band when persisting fails', async () => {
    const { store, repository } = await setup();
    await store.flush();
    const errors: string[] = [];
    store.onPersistError((error) => errors.push(error.message));
    repository.failNext({ code: 'WRITE_FAILED', message: 'boom' });

    const result = store.addTask({ title: 'Sin guardar' });
    await store.flush();

    expect(result.ok).toBe(true);
    expect(store.getBoard().tasks.some((task) => task.title === 'Sin guardar')).toBe(true);
    expect(errors).toEqual(['boom']);
    expect(store.getState().persistence).toBe('error');
  });

  it('filters by search text, priority and label combined', async () => {
    const { store } = await setup();
    const todoId = store.getColumns()[0]?.id ?? '';
    const labels = store.resolveLabelNames(['Bug']);
    const labelIds = labels.ok ? labels.value : [];
    store.addTask({ title: 'Alpha uno', priority: 'high', labelIds, columnId: todoId });
    store.addTask({ title: 'Alpha dos', priority: 'low', labelIds, columnId: todoId });

    store.setFilters({ search: 'alpha', priority: 'high', labelId: labelIds[0] ?? '' });

    expect(store.hasActiveFilters()).toBe(true);
    expect(store.getVisibleColumnTasks(todoId).map((task) => task.title)).toEqual(['Alpha uno']);
    expect(store.getColumnTasks(todoId).length).toBeGreaterThan(1);

    store.clearFilters();
    expect(store.hasActiveFilters()).toBe(false);
  });

  it('toggles and persists the theme', async () => {
    const storage = createMemoryStorage();
    const { store } = await setup(storage);
    expect(store.getTheme()).toBe('light');

    store.toggleTheme();

    expect(store.getTheme()).toBe('dark');
    expect((await setup(storage)).store.getTheme()).toBe('dark');
  });

  it('exports and re-imports a workspace, and rejects invalid JSON with a message', async () => {
    const { store } = await setup();
    store.addTask({ title: 'Para exportar' });
    const exported = await store.exportJson();
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const { store: other } = await setup();
    expect(other.importJson(exported.value).ok).toBe(true);
    expect(other.getBoard().tasks.some((task) => task.title === 'Para exportar')).toBe(true);

    const bad = other.importJson('no es json');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.message).toBeTruthy();
  });

  it('restores the demo board and clears filters', async () => {
    const { store } = await setup();
    store.addTask({ title: 'Temporal' });
    store.setFilters({ search: 'x' });

    expect(store.resetDemo().ok).toBe(true);

    expect(store.getBoard().tasks.some((task) => task.title === 'Temporal')).toBe(false);
    expect(store.hasActiveFilters()).toBe(false);
  });
});
