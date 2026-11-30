import { describe, expect, it } from 'vitest';
import {
  addLabel,
  addTemplate,
  createTaskFromTemplate,
  removeLabel,
  removeTemplate,
  updateLabel,
  updateTemplate,
} from '../../../src/domain/index.ts';
import { ctx, emptyBoard, unwrapErr, unwrapOk, withTask } from './helpers.ts';

function withLabel(name = 'UI') {
  const board = unwrapOk(addLabel(emptyBoard(), { name, color: 'blue' }, ctx('2026-01-01T00:00:00.000Z', 'l')));
  return { board, labelId: board.labels[0]?.id ?? '' };
}

describe('labels', () => {
  it('adds a trimmed label with a ctx id', () => {
    const { board } = withLabel('  UI  ');
    expect(board.labels).toEqual([{ id: 'l-1', name: 'UI', color: 'blue' }]);
    expect(board.rev).toBe(1);
  });

  it('rejects empty, overlong, duplicate (case-insensitive) names and bad colors', () => {
    const { board } = withLabel();
    expect(unwrapErr(addLabel(board, { name: ' ', color: 'red' }, ctx())).code).toBe('EMPTY_LABEL_NAME');
    expect(unwrapErr(addLabel(board, { name: 'x'.repeat(33), color: 'red' }, ctx())).code).toBe('LABEL_NAME_TOO_LONG');
    expect(unwrapErr(addLabel(board, { name: 'ui', color: 'red' }, ctx())).code).toBe('DUPLICATE_LABEL_NAME');
    expect(unwrapErr(addLabel(board, { name: 'Otra', color: 'pink' as never }, ctx())).code).toBe('INVALID_LABEL_COLOR');
  });

  it('renames and recolors one record, keeping task references', () => {
    const { board, labelId } = withLabel();
    const tasked = withTask(board, { title: 'T', labelIds: [labelId] }).board;
    const updated = unwrapOk(updateLabel(tasked, labelId, { name: 'Interfaz', color: 'teal' }, ctx()));
    expect(updated.labels[0]).toEqual({ id: labelId, name: 'Interfaz', color: 'teal' });
    expect(updated.tasks[0]?.labelIds).toEqual([labelId]);
  });

  it('allows keeping the same name on update but not colliding with another', () => {
    const { board, labelId } = withLabel('UI');
    const two = unwrapOk(addLabel(board, { name: 'Bug', color: 'red' }, ctx()));
    expect(unwrapOk(updateLabel(two, labelId, { name: 'ui' }, ctx())).labels[0]?.name).toBe('ui');
    expect(unwrapErr(updateLabel(two, labelId, { name: 'BUG' }, ctx())).code).toBe('DUPLICATE_LABEL_NAME');
    expect(unwrapErr(updateLabel(two, 'ghost', { name: 'x' }, ctx())).code).toBe('LABEL_NOT_FOUND');
  });

  it('removeLabel cascades to tasks (archived too) and templates', () => {
    const { board, labelId } = withLabel();
    let next = withTask(board, { title: 'T', labelIds: [labelId] }).board;
    next = unwrapOk(addTemplate(next, { name: 'Bug', title: 'Plantilla', labelIds: [labelId] }, ctx()));
    next = {
      ...next,
      tasks: next.tasks.map((t) => ({ ...t, archivedAt: '2026-01-01T00:00:00.000Z' })),
    };
    const removed = unwrapOk(removeLabel(next, labelId, ctx()));
    expect(removed.labels).toEqual([]);
    expect(removed.tasks[0]?.labelIds).toEqual([]);
    expect(removed.templates[0]?.labelIds).toEqual([]);
    expect(unwrapErr(removeLabel(removed, labelId, ctx())).code).toBe('LABEL_NOT_FOUND');
  });
});

describe('templates', () => {
  it('adds, updates and removes templates', () => {
    const { board, labelId } = withLabel();
    const added = unwrapOk(
      addTemplate(board, { name: ' Bug ', title: ' Corregir ', priority: 'high', labelIds: [labelId], subtasks: ['Reproducir'] }, ctx('2026-01-01T00:00:00.000Z', 't')),
    );
    expect(added.templates[0]).toEqual({
      id: 't-1',
      name: 'Bug',
      title: 'Corregir',
      description: '',
      priority: 'high',
      labelIds: [labelId],
      subtasks: ['Reproducir'],
    });
    const updated = unwrapOk(updateTemplate(added, 't-1', { name: 'Defecto', subtasks: [] }, ctx()));
    expect(updated.templates[0]).toMatchObject({ name: 'Defecto', title: 'Corregir', subtasks: [] });
    expect(unwrapOk(removeTemplate(updated, 't-1', ctx())).templates).toEqual([]);
    expect(unwrapErr(removeTemplate(updated, 'ghost', ctx())).code).toBe('TEMPLATE_NOT_FOUND');
    expect(unwrapErr(updateTemplate(updated, 'ghost', {}, ctx())).code).toBe('TEMPLATE_NOT_FOUND');
  });

  it('rejects invalid template fields', () => {
    const { board } = withLabel();
    expect(unwrapErr(addTemplate(board, { name: '', title: 'x' }, ctx())).code).toBe('EMPTY_TEMPLATE_NAME');
    expect(unwrapErr(addTemplate(board, { name: 'x'.repeat(61), title: 'x' }, ctx())).code).toBe('TEMPLATE_NAME_TOO_LONG');
    expect(unwrapErr(addTemplate(board, { name: 'n', title: ' ' }, ctx())).code).toBe('EMPTY_TITLE');
    expect(unwrapErr(addTemplate(board, { name: 'n', title: 't', labelIds: ['ghost'] }, ctx())).code).toBe('LABEL_NOT_FOUND');
    expect(unwrapErr(addTemplate(board, { name: 'n', title: 't', subtasks: [' '] }, ctx())).code).toBe('EMPTY_SUBTASK_TITLE');
  });

  it('createTaskFromTemplate copies template fields into a new task', () => {
    const { board, labelId } = withLabel();
    const withTpl = unwrapOk(
      addTemplate(board, { name: 'Bug', title: 'Corregir', description: 'Pasos', priority: 'high', labelIds: [labelId], subtasks: ['Uno', 'Dos'] }, ctx()),
    );
    const templateId = withTpl.templates[0]?.id ?? '';
    const created = unwrapOk(createTaskFromTemplate(withTpl, templateId, ctx(), { columnId: 'in_progress' }));
    const task = created.tasks[0];
    expect(task).toMatchObject({ title: 'Corregir', description: 'Pasos', priority: 'high', columnId: 'in_progress', labelIds: [labelId] });
    expect(task?.subtasks.map((s) => [s.title, s.completed])).toEqual([['Uno', false], ['Dos', false]]);
    expect(created.rev).toBe(withTpl.rev + 1);
    expect(unwrapErr(createTaskFromTemplate(withTpl, 'ghost', ctx())).code).toBe('TEMPLATE_NOT_FOUND');
    expect(unwrapErr(createTaskFromTemplate(withTpl, templateId, ctx(), { columnId: 'ghost' })).code).toBe('INVALID_COLUMN');
  });
});
