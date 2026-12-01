import { describe, expect, it } from 'vitest';
import { createManualPersistence, createTestStore } from '../../support/store.ts';

describe('templates', () => {
  it('adds, updates, lists and removes templates (undoable)', () => {
    const { store } = createTestStore();
    expect(store.addTemplate({ name: 'Bug', title: 'Arreglar', subtasks: ['Repro'] }).ok).toBe(true);
    const template = store.getTemplates()[0];
    if (!template) throw new Error('missing template');
    expect(template).toMatchObject({ name: 'Bug', title: 'Arreglar', subtasks: ['Repro'] });

    expect(store.updateTemplate(template.id, { priority: 'high' }).ok).toBe(true);
    expect(store.getTemplates()[0]?.priority).toBe('high');
    expect(store.updateTemplate('nope', {}).ok).toBe(false);
    expect(store.addTemplate({ name: '', title: 'x' }).ok).toBe(false);

    expect(store.removeTemplate(template.id).ok).toBe(true);
    expect(store.getTemplates()).toEqual([]);
    store.undo();
    expect(store.getTemplates()).toHaveLength(1);
  });

  it('createTaskFromTemplate creates a task in the given column', () => {
    const { store } = createTestStore();
    store.addTemplate({ name: 'Bug', title: 'Arreglar', priority: 'high', subtasks: ['Repro'] });
    const template = store.getTemplates()[0];
    if (!template) throw new Error('missing template');

    expect(store.createTaskFromTemplate(template.id).ok).toBe(true);
    expect(store.createTaskFromTemplate(template.id, 'done').ok).toBe(true);
    expect(store.getColumnTasks('todo')[0]).toMatchObject({ title: 'Arreglar', priority: 'high' });
    expect(store.getColumnTasks('todo')[0]?.subtasks.map((s) => s.title)).toEqual(['Repro']);
    expect(store.getColumnTasks('done')).toHaveLength(1);
    expect(store.createTaskFromTemplate('nope').ok).toBe(false);
  });
});

describe('loadEvents', () => {
  it('returns persisted events for the board', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    store.addTask({ title: 'B' });
    await store.flush();

    const result = await store.loadEvents();
    expect(result.ok && result.value.map((event) => event.type)).toEqual(['task.created']);
  });

  it('includes queued events that are not persisted yet, without duplicates', async () => {
    let manual: ReturnType<typeof createManualPersistence> | undefined;
    const { store, repository } = createTestStore([{ title: 'A' }], {
      wrap: (repo) => {
        manual = createManualPersistence(repo);
        return manual.persistence;
      },
    });
    store.addTask({ title: 'B' });
    store.addTask({ title: 'C' });

    const pending = await store.loadEvents(store.getActiveBoardId());
    expect(pending.ok && pending.value.map((event) => event.type)).toEqual([
      'task.created',
      'task.created',
    ]);
    expect(repository.commits).toHaveLength(0);

    manual?.pending[0]?.resolve();
    await Promise.resolve();
    const again = await store.loadEvents();
    expect(again.ok && again.value).toHaveLength(2);
  });

  it('getTaskEvents filters by task id', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    const a = store.getColumnTasks('todo')[0];
    if (!a) throw new Error('missing task');
    store.moveTask(a.id, 'done');
    store.addTask({ title: 'B' });

    const result = await store.getTaskEvents(a.id);
    expect(result.ok && result.value.map((event) => event.type)).toEqual(['task.moved']);
  });

  it('returns events of all boards when no board is given', async () => {
    const { store } = createTestStore();
    store.addTask({ title: 'A1' });
    store.createBoard('Dos');
    store.addTask({ title: 'B1' });
    await store.flush();

    const all = await store.loadEvents();
    expect(all.ok && all.value.map((event) => event.type).sort()).toEqual([
      'board.created',
      'task.created',
      'task.created',
    ]);
  });
});
