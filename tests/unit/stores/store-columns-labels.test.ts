import { describe, expect, it } from 'vitest';
import { LABEL_COLORS } from '../../../src/domain/index.ts';
import { createTestStore, titlesIn } from '../../support/store.ts';

describe('column management', () => {
  it('addColumn appends a column and is undoable', async () => {
    const { store, repository } = createTestStore();
    expect(store.addColumn('QA').ok).toBe(true);
    await store.flush();

    expect(store.getColumns().map((column) => column.title).at(-1)).toBe('QA');
    expect(repository.commits.at(-1)?.events.map((event) => event.type)).toEqual(['column.added']);
    expect(store.undo().ok).toBe(true);
    expect(store.getColumns()).toHaveLength(4);
    expect(store.addColumn('  ').ok).toBe(false);
  });

  it('renameColumn and moveColumn change the board', () => {
    const { store } = createTestStore();
    expect(store.renameColumn('todo', 'Backlog').ok).toBe(true);
    expect(store.moveColumn('done', 0).ok).toBe(true);

    expect(store.getColumns().map((column) => column.title)).toEqual([
      'Completado',
      'Backlog',
      'En progreso',
      'En revisión',
    ]);
    expect(store.moveColumn('done', 99).ok).toBe(false);
    expect(store.renameColumn('nope', 'x').ok).toBe(false);
    store.undo();
    expect(store.getColumns()[0]?.id).toBe('todo');
  });

  it('setColumnWipLimit and setDoneColumn update the column flags', () => {
    const { store } = createTestStore();
    expect(store.setColumnWipLimit('todo', 5).ok).toBe(true);
    expect(store.getColumns()[0]?.wipLimit).toBe(5);
    expect(store.setColumnWipLimit('todo', null).ok).toBe(true);
    expect(store.getColumns()[0]?.wipLimit).toBeNull();
    expect(store.setColumnWipLimit('todo', 0).ok).toBe(false);

    expect(store.setDoneColumn('in_review').ok).toBe(true);
    expect(store.getColumns().filter((column) => column.isDone).map((column) => column.id)).toEqual([
      'in_review',
    ]);
  });

  it('removeColumn needs a destination when it has tasks', () => {
    const { store } = createTestStore([{ title: 'A' }]);
    expect(store.removeColumn('todo').ok).toBe(false);
    expect(store.removeColumn('todo', 'in_progress').ok).toBe(true);

    expect(store.getColumns().map((column) => column.id)).not.toContain('todo');
    expect(titlesIn(store, 'in_progress')).toEqual(['A']);
    store.undo();
    expect(titlesIn(store, 'todo')).toEqual(['A']);
    expect(store.removeColumn('done').ok).toBe(false);
  });
});

describe('label management', () => {
  it('exposes the label palette', () => {
    const { store } = createTestStore();
    expect(store.getLabelColors()).toEqual(LABEL_COLORS);
  });

  it('addLabel, updateLabel and removeLabel (cascade) are undoable', () => {
    const { store } = createTestStore([{ title: 'A', tags: ['Bug'] }]);
    expect(store.addLabel('Docs', 'green').ok).toBe(true);
    expect(store.getLabels().map((label) => label.name)).toEqual(['Bug', 'Docs']);
    expect(store.addLabel('docs', 'red').ok).toBe(false);
    expect(store.addLabel('X', 'pink' as never).ok).toBe(false);

    const bug = store.getLabels()[0];
    if (!bug) throw new Error('missing label');
    expect(store.updateLabel(bug.id, { name: 'Defecto', color: 'red' }).ok).toBe(true);
    expect(store.getLabels()[0]).toMatchObject({ name: 'Defecto', color: 'red' });
    expect(store.updateLabel('nope', { name: 'x' }).ok).toBe(false);

    expect(store.removeLabel(bug.id).ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]?.labelIds).toEqual([]);
    store.undo();
    expect(store.getColumnTasks('todo')[0]?.labelIds).toEqual([bug.id]);
  });
});
