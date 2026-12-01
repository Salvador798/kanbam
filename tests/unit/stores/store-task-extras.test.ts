import { describe, expect, it } from 'vitest';
import { createTestStore } from '../../support/store.ts';

function setup() {
  const test = createTestStore([{ title: 'A' }, { title: 'B' }]);
  const a = test.store.getColumnTasks('todo')[0];
  if (!a) throw new Error('missing task');
  return { ...test, a };
}

describe('task extras', () => {
  it('blockTask and unblockTask are undoable and logged', async () => {
    const { store, repository, a } = setup();
    expect(store.blockTask(a.id, 'Esperando API').ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]?.blocked?.reason).toBe('Esperando API');
    expect(store.getVisibleColumnTasks('todo').map((task) => task.id)).toContain(a.id);

    expect(store.unblockTask(a.id).ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]?.blocked).toBeNull();
    expect(store.unblockTask(a.id).ok).toBe(false);
    expect(store.blockTask(a.id, '').ok).toBe(false);

    store.undo();
    expect(store.getColumnTasks('todo')[0]?.blocked).not.toBeNull();
    await store.flush();
    expect(repository.commits.flatMap((c) => c.events).map((e) => e.type)).toEqual([
      'task.blocked',
      'task.unblocked',
      'task.blocked',
    ]);
  });

  it('archiveTask hides the task from columns and restoreTask returns it', () => {
    const { store, a } = setup();
    expect(store.archiveTask(a.id).ok).toBe(true);

    expect(store.getColumnTasks('todo').map((task) => task.title)).toEqual(['B']);
    expect(store.getVisibleColumnTasks('todo').map((task) => task.title)).toEqual(['B']);
    expect(store.getArchivedTasks().map((task) => task.id)).toEqual([a.id]);
    expect(store.archiveTask(a.id).ok).toBe(false);

    expect(store.restoreTask(a.id).ok).toBe(true);
    expect(store.getArchivedTasks()).toEqual([]);
    expect(store.getColumnTasks('todo').map((task) => task.title)).toEqual(['B', 'A']);
    expect(store.restoreTask(a.id).ok).toBe(false);
    store.undo();
    expect(store.getArchivedTasks()).toHaveLength(1);
  });

  it('comments can be added, edited and deleted', async () => {
    const { store, repository, a } = setup();
    expect(store.addComment(a.id, 'Hola').ok).toBe(true);
    const comment = store.getColumnTasks('todo')[0]?.comments[0];
    if (!comment) throw new Error('missing comment');

    expect(store.editComment(a.id, comment.id, 'Editado').ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]?.comments[0]?.body).toBe('Editado');
    expect(store.deleteComment(a.id, comment.id).ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]?.comments).toEqual([]);
    expect(store.addComment(a.id, '').ok).toBe(false);
    expect(store.editComment(a.id, 'nope', 'x').ok).toBe(false);

    await store.flush();
    expect(repository.commits.flatMap((c) => c.events).map((e) => e.type)).toEqual([
      'task.commented',
      'task.commentEdited',
      'task.commentDeleted',
    ]);
    store.undo();
    expect(store.getColumnTasks('todo')[0]?.comments[0]?.body).toBe('Editado');
  });

  it('updateTask supports startDate and estimate', () => {
    const { store, a } = setup();
    expect(store.updateTask(a.id, { startDate: '2026-03-01', estimate: 5 }).ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]).toMatchObject({ startDate: '2026-03-01', estimate: 5 });
    expect(store.updateTask(a.id, { estimate: 0 }).ok).toBe(false);
  });

  it('filters tasks by blocked state', () => {
    const { store, a } = setup();
    store.blockTask(a.id, 'x');

    store.setFilters({ blocked: 'blocked' });
    expect(store.getVisibleColumnTasks('todo').map((task) => task.title)).toEqual(['A']);
    store.setFilters({ blocked: 'unblocked' });
    expect(store.getVisibleColumnTasks('todo').map((task) => task.title)).toEqual(['B']);
    expect(store.hasActiveFilters()).toBe(true);
    store.clearFilters();
    expect(store.getVisibleColumnTasks('todo')).toHaveLength(2);
  });
});
