import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTaskDetail } from '../../../../src/components/task/TaskDetail.ts';
import { createTestStore } from '../../../support/store.ts';

interface Mounted extends ReturnType<typeof createTestStore> {
  readonly detail: ReturnType<typeof createTaskDetail>;
  readonly show: ReturnType<typeof vi.fn>;
  readonly announce: ReturnType<typeof vi.fn>;
  readonly taskId: string;
}

function mount(seed: Parameters<typeof createTestStore>[0] = [{ title: 'Alpha', description: 'Hola **mundo**', tags: ['Bug'] }]): Mounted {
  const created = createTestStore(seed);
  const show = vi.fn();
  const announce = vi.fn();
  const detail = createTaskDetail({ store: created.store, toast: { show }, announce });
  document.body.replaceChildren(detail.element);
  const task = created.store.getColumnTasks('todo')[0];
  if (!task) throw new Error('missing task');
  return { ...created, detail, show, announce, taskId: task.id };
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

function click(root: ParentNode, selector: string): void {
  q(root, selector).click();
}

function type(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('TaskDetail', () => {
  it('is a dialog that renders the task summary', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    expect(detail.element).toBeInstanceOf(HTMLDialogElement);
    expect(detail.element.open).toBe(true);
    expect(q(detail.element, 'h2').textContent).toBe('Alpha');
    const text = detail.element.textContent ?? '';
    expect(text).toContain('Por hacer');
    expect(text).toContain('Bug');
  });

  it('shows the full title, description, blocked reason, priority accent and due date', () => {
    const longTitle = 'Un titulo muy largo '.repeat(5).trim();
    const longDesc = 'Descripcion completa sin recortar. '.repeat(30).trim();
    const longReason = 'Esperando respuesta del proveedor. '.repeat(3).trim();
    const { detail, taskId, store } = mount([{ title: longTitle, description: longDesc, priority: 'high', dueDate: '2026-03-01' }]);
    store.blockTask(taskId, longReason);
    detail.open(taskId);
    expect(q(detail.element, 'h2').textContent).toBe(longTitle);
    expect(q(detail.element, '[data-role="description-view"]').textContent).toContain(longDesc);
    expect(q(detail.element, '.detail-blocked').textContent).toContain(longReason);
    expect(q(detail.element, '.detail-header').dataset.priority).toBe('high');
    expect(q(detail.element, '.detail-due').textContent).not.toBe('');
  });

  it('renders inline actions as real buttons with a visible affordance', () => {
    const { detail, taskId, store } = mount();
    store.addComment(taskId, 'hola');
    detail.open(taskId);
    for (const selector of ['[data-action="start-block"]', '[data-action="edit-description"]', '[data-action="edit-comment"]', '[data-action="add-comment"]', '[data-action="add-subtask"]']) {
      expect(q(detail.element, selector).className).toContain('btn-outline');
    }
  });

  it('offers Editar, Archivar and Eliminar in the footer and closes before delegating', () => {
    const created = createTestStore([{ title: 'Alpha' }]);
    const onEditTask = vi.fn();
    const onDeleteTask = vi.fn();
    const detail = createTaskDetail({ store: created.store, toast: { show: vi.fn() }, announce: vi.fn(), onEditTask, onDeleteTask });
    document.body.replaceChildren(detail.element);
    const task = created.store.getColumnTasks('todo')[0];
    if (!task) throw new Error('missing task');
    detail.open(task.id);
    const footer = q(detail.element, '.detail-footer');
    expect(footer.querySelectorAll('button')).toHaveLength(3);
    click(footer, '[data-action="delete-task"]');
    expect(detail.element.open).toBe(false);
    expect(onDeleteTask).toHaveBeenCalledWith(expect.objectContaining({ id: task.id }));
    detail.open(task.id);
    click(detail.element, '[data-action="edit-task"]');
    expect(onEditTask).toHaveBeenCalledTimes(1);
  });

  it('renders the description as safe Markdown', () => {
    const { detail, taskId, store } = mount();
    store.updateTask(taskId, { description: '**fuerte** <img src=x onerror="alert(1)"> [x](javascript:alert(1))' });
    detail.open(taskId);
    const view = q(detail.element, '[data-role="description-view"]');
    expect(view.querySelector('strong')?.textContent).toBe('fuerte');
    expect(detail.element.querySelector('img')).toBeNull();
    expect(view.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('toggles the description editor and saves', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    click(detail.element, '[data-action="edit-description"]');
    const area = q<HTMLTextAreaElement>(detail.element, '[data-role="description-input"]');
    type(area, 'Nueva *desc*');
    click(detail.element, '[data-action="save-description"]');
    expect(store.getColumnTasks('todo')[0]?.description).toBe('Nueva *desc*');
    expect(detail.element.querySelector('[data-role="description-input"]')).toBeNull();
    expect(q(detail.element, '[data-role="description-view"] em').textContent).toBe('desc');
  });

  it('cancelling the description editor keeps the old text', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    click(detail.element, '[data-action="edit-description"]');
    type(q<HTMLTextAreaElement>(detail.element, '[data-role="description-input"]'), 'otro');
    click(detail.element, '[data-action="cancel-description"]');
    expect(store.getColumnTasks('todo')[0]?.description).toBe('Hola **mundo**');
  });

  it('shows only "Marcar como bloqueada" on open, with no field and no error', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    expect(q(detail.element, '[data-action="start-block"]').textContent).toBe('Marcar como bloqueada');
    expect(detail.element.querySelector('[data-role="block-reason"]')).toBeNull();
    expect(detail.element.querySelector('[data-action="block"]')).toBeNull();
    expect(detail.element.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('reveals the reason field on demand, focuses it, and cancel hides it again', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    click(detail.element, '[data-action="start-block"]');
    const input = q<HTMLInputElement>(detail.element, '[data-role="block-reason"]');
    expect(document.activeElement).toBe(input);
    expect(q(detail.element, '[data-role="block-error"]').hidden).toBe(true);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    click(detail.element, '[data-action="cancel-block"]');
    expect(detail.element.querySelector('[data-role="block-reason"]')).toBeNull();
    expect(detail.element.querySelector('[data-action="start-block"]')).not.toBeNull();
  });

  it('requires a reason to block, then blocks and unblocks', () => {
    const { detail, taskId, store, announce } = mount();
    detail.open(taskId);
    click(detail.element, '[data-action="start-block"]');
    click(detail.element, '[data-action="block"]');
    expect(store.getColumnTasks('todo')[0]?.blocked).toBeNull();
    const error = q(detail.element, '[data-role="block-error"]');
    expect(error.hidden).toBe(false);
    expect(q(detail.element, '[data-role="block-reason"]').getAttribute('aria-describedby')).toBe(error.id);

    type(q<HTMLInputElement>(detail.element, '[data-role="block-reason"]'), 'Falta API');
    click(detail.element, '[data-action="block"]');
    expect(store.getColumnTasks('todo')[0]?.blocked?.reason).toBe('Falta API');
    expect(announce).toHaveBeenCalledWith(expect.stringContaining('bloqueada'));
    expect(detail.element.textContent).toContain('Falta API');

    click(detail.element, '[data-action="unblock"]');
    expect(store.getColumnTasks('todo')[0]?.blocked).toBeNull();
  });

  it('adds, edits and deletes comments, rendering bodies as Markdown', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);

    click(detail.element, '[data-action="add-comment"]');
    expect(store.getColumnTasks('todo')[0]?.comments).toHaveLength(0);
    expect(q(detail.element, '[data-role="comment-error"]').hidden).toBe(false);

    type(q<HTMLTextAreaElement>(detail.element, '[data-role="comment-input"]'), 'Hecho **ya** <b>x</b>');
    click(detail.element, '[data-action="add-comment"]');
    expect(store.getColumnTasks('todo')[0]?.comments).toHaveLength(1);
    const item = q(detail.element, '[data-role="comment"]');
    expect(item.querySelector('strong')?.textContent).toBe('ya');
    expect(item.querySelector('b')).toBeNull();
    expect(q<HTMLTextAreaElement>(detail.element, '[data-role="comment-input"]').value).toBe('');

    click(detail.element, '[data-action="edit-comment"]');
    type(q<HTMLTextAreaElement>(detail.element, '[data-role="comment-edit-input"]'), 'Editado');
    click(detail.element, '[data-action="save-comment"]');
    expect(store.getColumnTasks('todo')[0]?.comments[0]?.body).toBe('Editado');

    click(detail.element, '[data-action="delete-comment"]');
    expect(store.getColumnTasks('todo')[0]?.comments).toHaveLength(1);
    click(detail.element, '[data-action="confirm"]');
    expect(store.getColumnTasks('todo')[0]?.comments).toHaveLength(0);
  });

  it('archives with an undo toast and closes', () => {
    const { detail, taskId, store, show } = mount();
    detail.open(taskId);
    click(detail.element, '[data-action="archive"]');
    expect(store.getArchivedTasks().map((task) => task.id)).toEqual([taskId]);
    expect(detail.element.open).toBe(false);
    expect(show).toHaveBeenCalledWith(
      'Tarjeta archivada',
      'info',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
    const options = show.mock.calls[0]?.[2] as { onAction: () => void };
    options.onAction();
    expect(store.getArchivedTasks()).toHaveLength(0);
  });

  it('saves start date, due date and estimate', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    type(q<HTMLInputElement>(detail.element, '[data-role="start-input"]'), '2026-03-01');
    type(q<HTMLInputElement>(detail.element, '[data-role="due-input"]'), '2026-03-20');
    type(q<HTMLInputElement>(detail.element, '[data-role="estimate-input"]'), '5');
    click(detail.element, '[data-action="save-plan"]');
    const task = store.getColumnTasks('todo')[0];
    expect(task?.startDate).toBe('2026-03-01');
    expect(task?.dueDate).toBe('2026-03-20');
    expect(task?.estimate).toBe(5);
  });

  it('shows a plan error for an invalid estimate', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    type(q<HTMLInputElement>(detail.element, '[data-role="estimate-input"]'), '-3');
    click(detail.element, '[data-action="save-plan"]');
    expect(q(detail.element, '[data-role="plan-error"]').hidden).toBe(false);
    expect(store.getColumnTasks('todo')[0]?.estimate).toBeNull();
  });

  it('re-renders on store changes while open and lists grouped activity', async () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    store.addComment(taskId, 'externo');
    expect(detail.element.textContent).toContain('externo');
    await vi.waitFor(() => {
      const text = q(detail.element, '[data-role="activity"]').textContent ?? '';
      expect(text).toContain('Hoy');
      expect(text).toContain('Comentario añadido');
    });
  });

  it('closes itself when the task disappears and stops listening', () => {
    const { detail, taskId, store } = mount();
    detail.open(taskId);
    store.deleteTask(taskId);
    expect(detail.element.open).toBe(false);
  });

  it('restores focus to the opener on close', () => {
    const { detail, taskId } = mount();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    detail.open(taskId);
    click(detail.element, '[data-action="close"]');
    expect(document.activeElement).toBe(opener);
  });

  it('calls onEditTask from "Editar tarjeta"', () => {
    const created = createTestStore([{ title: 'Alpha' }]);
    const onEditTask = vi.fn();
    const detail = createTaskDetail({ store: created.store, toast: { show: vi.fn() }, announce: vi.fn(), onEditTask });
    document.body.replaceChildren(detail.element);
    const task = created.store.getColumnTasks('todo')[0];
    if (!task) throw new Error('missing');
    detail.open(task.id);
    click(detail.element, '[data-action="edit-task"]');
    expect(onEditTask).toHaveBeenCalledWith(expect.objectContaining({ id: task.id }));
  });
});
