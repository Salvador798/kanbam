import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnEditor } from '../../../../src/components/management/ColumnEditor.ts';
import { installDialogPolyfill } from '../../../support/dialog.ts';
import { createTestStore } from '../../../support/store.ts';

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());

function mount(inputs: Parameters<typeof createTestStore>[0] = []) {
  const { store } = createTestStore(inputs);
  const onNotify = vi.fn();
  const editor = ColumnEditor({ store, onNotify });
  document.body.append(editor.element);
  editor.open();
  return { store, editor, onNotify, root: editor.element };
}

const q = <T extends Element>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};
const titles = (store: ReturnType<typeof mount>['store']) => store.getColumns().map((c) => c.title);
const change = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('ColumnEditor', () => {
  it('lists columns in board order with the done column selected', () => {
    const { root } = mount();
    const rows = Array.from(root.querySelectorAll<HTMLElement>('li[data-column-id]'));
    expect(rows.map((r) => r.dataset.columnId)).toEqual(['todo', 'in_progress', 'in_review', 'done']);
    const radios = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios.filter((r) => r.checked).map((r) => r.value)).toEqual(['done']);
  });

  it('renames a column and shows the validation error inline', () => {
    const { store, root } = mount();
    const input = q<HTMLInputElement>(root, '[data-column-id="todo"] [data-role="column-title"]');
    change(input, 'Pendiente');
    expect(titles(store)[0]).toBe('Pendiente');

    change(q<HTMLInputElement>(root, '[data-column-id="todo"] [data-role="column-title"]'), '');
    const error = q<HTMLElement>(root, '[data-role="column-error"]');
    expect(error.hidden).toBe(false);
    expect(titles(store)[0]).toBe('Pendiente');
  });

  it('sets and clears the WIP limit', () => {
    const { store, root } = mount();
    change(q<HTMLInputElement>(root, '[data-column-id="todo"] [data-role="column-wip"]'), '4');
    expect(store.getColumns()[0]?.wipLimit).toBe(4);
    change(q<HTMLInputElement>(root, '[data-column-id="todo"] [data-role="column-wip"]'), '');
    expect(store.getColumns()[0]?.wipLimit).toBeNull();
  });

  it('moves columns up and down with buttons and disables the edges', () => {
    const { store, root } = mount();
    expect(q<HTMLButtonElement>(root, '[data-column-id="todo"] [data-action="move-up"]').disabled).toBe(true);
    q<HTMLButtonElement>(root, '[data-column-id="todo"] [data-action="move-down"]').click();
    expect(store.getColumns().map((c) => c.id)).toEqual(['in_progress', 'todo', 'in_review', 'done']);
    expect(q<HTMLButtonElement>(root, '[data-column-id="done"] [data-action="move-down"]').disabled).toBe(true);
  });

  it('marks another column as done', () => {
    const { store, root } = mount();
    const radio = q<HTMLInputElement>(root, '[data-column-id="in_review"] input[type="radio"]');
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.getColumns().filter((c) => c.isDone).map((c) => c.id)).toEqual(['in_review']);
  });

  it('adds a column from the form', () => {
    const { store, root } = mount();
    q<HTMLInputElement>(root, '[data-role="new-column-title"]').value = 'QA';
    q<HTMLFormElement>(root, 'form[data-role="new-column-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(titles(store)).toContain('QA');
  });

  it('removes an empty column right away', () => {
    const { store, root } = mount();
    q<HTMLButtonElement>(root, '[data-column-id="in_review"] [data-action="remove"]').click();
    expect(store.getColumns().map((c) => c.id)).not.toContain('in_review');
  });

  it('asks where to move the cards of a non-empty column', () => {
    const { store, root } = mount([{ title: 'A', columnId: 'in_review' }]);
    q<HTMLButtonElement>(root, '[data-column-id="in_review"] [data-action="remove"]').click();
    expect(store.getColumns().map((c) => c.id)).toContain('in_review');

    const select = q<HTMLSelectElement>(root, '[data-role="move-target"]');
    select.value = 'todo';
    q<HTMLButtonElement>(root, '[data-action="confirm-remove"]').click();

    expect(store.getColumns().map((c) => c.id)).not.toContain('in_review');
    expect(store.getColumnTasks('todo').map((t) => t.title)).toEqual(['A']);
  });

  it('disables removing the done column and explains why', () => {
    const { root } = mount();
    const button = q<HTMLButtonElement>(root, '[data-column-id="done"] [data-action="remove"]');
    expect(button.disabled).toBe(true);
    const describedBy = button.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toMatch(/Hecho/);
  });
});
