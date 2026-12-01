import { describe, expect, it } from 'vitest';
import { createTestStore, titlesIn } from '../../support/store.ts';

function setup() {
  const test = createTestStore([
    { title: 'A', priority: 'low', tags: ['ui'] },
    { title: 'B', priority: 'low' },
    { title: 'C', priority: 'high', columnId: 'in_progress' },
    { title: 'D', priority: 'medium', columnId: 'done' },
  ]);
  const ids = Object.fromEntries(
    test.store
      .getBoard()
      .tasks.map((task) => [task.title, task.id]),
  ) as Record<string, string>;
  return { ...test, ids };
}

describe('bulk operations', () => {
  it('moveTasks appends in the given order as one undo step and one commit', async () => {
    const { store, repository, ids } = setup();
    await store.flush();
    const commitsBefore = repository.commits.length;
    expect(store.moveTasks([ids['B'] ?? '', ids['A'] ?? '', ids['C'] ?? ''], 'done').ok).toBe(true);
    expect(titlesIn(store, 'done')).toEqual(['D', 'B', 'A', 'C']);
    expect(titlesIn(store, 'todo')).toEqual([]);
    await store.flush();
    expect(repository.commits.length).toBe(commitsBefore + 1);
    const types = (repository.commits.at(-1)?.events ?? []).map((e) => e.type);
    expect(types.length).toBeGreaterThanOrEqual(3);
    expect(store.undo().ok).toBe(true);
    expect(titlesIn(store, 'todo')).toEqual(['A', 'B']);
    expect(titlesIn(store, 'in_progress')).toEqual(['C']);
    expect(store.canUndo()).toBe(false);
  });

  it('is all-or-nothing and names the failing card', () => {
    const { store, ids } = setup();
    store.archiveTask(ids['B'] ?? '');
    const before = store.getBoard();
    const result = store.moveTasks([ids['A'] ?? '', ids['B'] ?? ''], 'done');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('"B"');
    expect(store.getBoard()).toBe(before);

    const missing = store.archiveTasks([ids['A'] ?? '', 'ghost']);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.message).toContain('ghost');
    expect(store.getBoard()).toBe(before);
    expect(store.moveTasks([ids['A'] ?? ''], 'nope').ok).toBe(false);
  });

  it('setLabelOnTasks adds and removes a label idempotently', () => {
    const { store, ids } = setup();
    const label = store.getLabels()[0];
    if (!label) throw new Error('missing label');
    expect(store.setLabelOnTasks([ids['A'] ?? '', ids['B'] ?? ''], label.id, true).ok).toBe(true);
    const labelsOf = (title: string) => store.getBoard().tasks.find((t) => t.title === title)?.labelIds;
    expect(labelsOf('A')).toEqual([label.id]);
    expect(labelsOf('B')).toEqual([label.id]);
    expect(store.setLabelOnTasks([ids['A'] ?? '', ids['B'] ?? ''], label.id, false).ok).toBe(true);
    expect(labelsOf('A')).toEqual([]);
    expect(store.setLabelOnTasks([ids['A'] ?? ''], 'ghost-label', true).ok).toBe(false);
    store.undo();
    store.undo();
    expect(labelsOf('A')).toEqual([label.id]);
    expect(labelsOf('B')).toEqual([]);
  });

  it('does not create an undo step when nothing changes', () => {
    const { store, ids } = setup();
    expect(store.setPriorityOnTasks([ids['A'] ?? '', ids['B'] ?? ''], 'low').ok).toBe(true);
    expect(store.archiveTasks([]).ok).toBe(true);
    expect(store.canUndo()).toBe(false);
  });

  it('archiveTasks, setPriorityOnTasks and deleteTasks work in one step each', () => {
    const { store, ids } = setup();
    expect(store.setPriorityOnTasks([ids['A'] ?? '', ids['C'] ?? ''], 'medium').ok).toBe(true);
    expect(store.getBoard().tasks.filter((t) => t.priority === 'medium')).toHaveLength(3);
    expect(store.setPriorityOnTasks([ids['A'] ?? ''], 'bogus' as 'low').ok).toBe(false);

    expect(store.archiveTasks([ids['A'] ?? '', ids['B'] ?? '']).ok).toBe(true);
    expect(titlesIn(store, 'todo')).toEqual([]);
    expect(store.getArchivedTasks()).toHaveLength(2);
    store.undo();
    expect(titlesIn(store, 'todo')).toEqual(['A', 'B']);

    expect(store.deleteTasks([ids['A'] ?? '', ids['D'] ?? '']).ok).toBe(true);
    expect(store.getBoard().tasks.map((t) => t.title).sort()).toEqual(['B', 'C']);
    store.undo();
    expect(store.getBoard().tasks).toHaveLength(4);
  });
});

describe('selection', () => {
  it('toggles, selects ranges in visible order, and clears', () => {
    const { store, ids } = setup();
    expect(store.getSelection()).toEqual([]);
    store.toggleSelected(ids['B'] ?? '');
    expect(store.getSelection()).toEqual([ids['B']]);
    store.toggleSelected(ids['B'] ?? '');
    expect(store.getSelection()).toEqual([]);

    store.selectRange(ids['A'] ?? '', ids['C'] ?? '');
    expect(store.getSelection()).toEqual([ids['A'], ids['B'], ids['C']]);
    store.clearSelection();
    store.selectRange(ids['C'] ?? '', ids['A'] ?? '');
    expect(store.getSelection()).toEqual([ids['A'], ids['B'], ids['C']]);
    store.selectAllVisible();
    expect(store.getSelection()).toHaveLength(4);
    store.clearSelection();
    expect(store.getSelection()).toEqual([]);
    store.toggleSelected('ghost');
    expect(store.getSelection()).toEqual([]);
  });

  it('range follows the sort of the list view', () => {
    const { store, ids } = setup();
    store.setActiveView('list');
    store.setSort({ key: 'title', direction: 'desc' });
    store.selectRange(ids['D'] ?? '', ids['B'] ?? '');
    expect(store.getSelection()).toEqual([ids['D'], ids['C'], ids['B']]);
  });

  it('clears the selection when entering the metrics view', () => {
    const { store, ids } = setup();
    store.toggleSelected(ids['A'] ?? '');
    expect(store.getSelection()).toHaveLength(1);
    store.setActiveView('metrics');
    expect(store.getActiveView()).toBe('metrics');
    expect(store.getSelection()).toEqual([]);
  });

  it('prunes ids that become hidden, archived or deleted', () => {
    const { store, ids } = setup();
    store.selectAllVisible();
    store.setFilters({ priority: 'high' });
    expect(store.getSelection()).toEqual([ids['C']]);
    store.clearFilters();
    store.selectAllVisible();
    store.archiveTask(ids['A'] ?? '');
    store.deleteTask(ids['B'] ?? '');
    expect(store.getSelection()).toEqual([ids['C'], ids['D']]);
    expect(store.getState().selection).toEqual([ids['C'], ids['D']]);
  });

  it('is cleared on board switch and not an undo step', () => {
    const { store, ids } = setup();
    const first = store.getActiveBoardId();
    store.selectAllVisible();
    expect(store.canUndo()).toBe(false);
    store.createBoard('Otro');
    expect(store.getSelection()).toEqual([]);
    store.switchBoard(first);
    expect(store.getSelection()).toEqual([]);
    store.toggleSelected(ids['A'] ?? '');
    store.resetDemo();
    expect(store.getSelection()).toEqual([]);
  });
});
