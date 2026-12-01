import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTemplateManager } from '../../../../src/components/management/TemplateManager.ts';
import { createTaskModal } from '../../../../src/components/task/TaskModal.ts';
import { createTestStore } from '../../../support/store.ts';

function mount() {
  const created = createTestStore([{ title: 'Alpha', tags: ['Bug'] }]);
  const show = vi.fn();
  const manager = createTemplateManager({ store: created.store, toast: { show } });
  document.body.replaceChildren(manager.element);
  return { ...created, manager, show };
}

function q<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

function type(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('TemplateManager', () => {
  it('shows an empty state', () => {
    const { manager } = mount();
    manager.open();
    expect(manager.element.open).toBe(true);
    expect(manager.element.textContent).toContain('No hay plantillas');
  });

  it('validates the form and creates a template with labels and subtasks', () => {
    const { manager, store } = mount();
    manager.open();
    q(manager.element, '[data-action="save-template"]').click();
    expect(q(manager.element, '[data-role="form-error"]').hidden).toBe(false);
    expect(store.getTemplates()).toHaveLength(0);

    type(q<HTMLInputElement>(manager.element, '[data-role="name-input"]'), 'Bug');
    type(q<HTMLInputElement>(manager.element, '[data-role="title-input"]'), 'Arreglar bug');
    type(q<HTMLTextAreaElement>(manager.element, '[data-role="subtasks-input"]'), 'Reproducir\n\nCorregir');
    const checkbox = q<HTMLInputElement>(manager.element, '[data-role="label-option"] input');
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    q(manager.element, '[data-action="save-template"]').click();

    const [template] = store.getTemplates();
    expect(template?.name).toBe('Bug');
    expect(template?.subtasks).toEqual(['Reproducir', 'Corregir']);
    expect(template?.labelIds).toHaveLength(1);
    expect(manager.element.querySelectorAll('[data-role="template-item"]')).toHaveLength(1);
  });

  it('edits and deletes a template', () => {
    const { manager, store } = mount();
    store.addTemplate({ name: 'N', title: 'T' });
    manager.open();
    q(manager.element, '[data-action="edit-template"]').click();
    type(q<HTMLInputElement>(manager.element, '[data-role="name-input"]'), 'Nuevo');
    q(manager.element, '[data-action="save-template"]').click();
    expect(store.getTemplates()[0]?.name).toBe('Nuevo');

    q(manager.element, '[data-action="delete-template"]').click();
    q(manager.element, '[data-action="confirm"]').click();
    expect(store.getTemplates()).toHaveLength(0);
  });

  it('creates a task from a template in the chosen column', () => {
    const { manager, store, show } = mount();
    store.addTemplate({ name: 'N', title: 'Desde plantilla', subtasks: ['a'] });
    manager.open();
    const select = q<HTMLSelectElement>(manager.element, '[data-role="target-column"]');
    select.value = 'in_progress';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    q(manager.element, '[data-action="use-template"]').click();
    expect(store.getColumnTasks('in_progress').map((task) => task.title)).toContain('Desde plantilla');
    expect(show).toHaveBeenCalledWith(expect.stringContaining('creada'), 'success');
    expect(manager.element.open).toBe(false);
  });
});

describe('TaskModal "Desde plantilla"', () => {
  it('prefills the create form from a template', () => {
    const created = createTestStore([{ title: 'Alpha', tags: ['Bug'] }]);
    const labelId = created.store.getLabels()[0]?.id;
    created.store.addTemplate({
      name: 'Plantilla',
      title: 'Titulo plantilla',
      description: 'Desc',
      priority: 'high',
      labelIds: labelId ? [labelId] : [],
      subtasks: ['Uno', 'Dos'],
    });
    const modal = createTaskModal({ store: created.store });
    document.body.replaceChildren(modal.element);
    modal.openCreate();
    const select = q<HTMLSelectElement>(modal.element, '#task-template-input');
    const option = Array.from(select.options).find((item) => item.textContent === 'Plantilla');
    select.value = option?.value ?? '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(q<HTMLInputElement>(modal.element, '#task-title-input').value).toBe('Titulo plantilla');
    expect(q<HTMLTextAreaElement>(modal.element, '#task-desc-input').value).toBe('Desc');
    expect(q<HTMLSelectElement>(modal.element, '#task-priority-input').value).toBe('high');
    expect(modal.element.querySelectorAll('[data-role="subtasks"] li')).toHaveLength(2);
    expect(modal.element.querySelector('[data-role="chips"]')?.textContent).toContain('Bug');
  });

  it('hides the selector when the board has no templates or in edit mode', () => {
    const created = createTestStore([{ title: 'Alpha' }]);
    const modal = createTaskModal({ store: created.store });
    document.body.replaceChildren(modal.element);
    modal.openCreate();
    expect(q(modal.element, '[data-role="template-field"]').hidden).toBe(true);
  });
});
