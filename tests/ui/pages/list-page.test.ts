import { beforeEach, describe, expect, it } from 'vitest';
import { ListPage } from '../../../src/pages/ListPage.ts';
import { createTestStore } from '../../support/store.ts';
import type { SeedInput } from '../../support/store.ts';

const SEED: readonly SeedInput[] = [
  { title: 'Alfa', priority: 'low', dueDate: '2026-03-01', tags: ['Bug'] },
  { title: 'Beta', priority: 'high', dueDate: '2026-03-20' },
  { title: 'Gamma', priority: 'medium', columnId: 'in_progress' },
];

function mount(inputs: readonly SeedInput[] = SEED) {
  const created = createTestStore(inputs);
  const render = (): HTMLElement => {
    const root = ListPage({ store: created.store });
    document.body.replaceChildren(root);
    return root;
  };
  return { ...created, render };
}

const titles = (root: HTMLElement): (string | null)[] =>
  Array.from(root.querySelectorAll('tbody [data-action="open-detail"]')).map((node) => node.textContent);

beforeEach(() => document.body.replaceChildren());

describe('ListPage', () => {
  it('names every column once in the column group, and every cell by its column', () => {
    const { render } = mount();
    const root = render();
    const cols = Array.from(root.querySelectorAll('colgroup col'), (col) => col.getAttribute('data-col'));
    expect(cols).toEqual(['select', 'title', 'column', 'priority', 'labels', 'due', 'subtasks', 'updated']);
    for (const row of [root.querySelector('thead tr'), ...root.querySelectorAll('tbody tr')]) {
      expect(Array.from(row?.children ?? [], (cell) => cell.getAttribute('data-col'))).toEqual(cols);
    }
  });

  it('shows at most two label chips and counts the rest in a "+N" chip', () => {
    const { render } = mount([{ title: 'Alfa', tags: ['Bug', 'UI', 'Docs', 'Infra'] }]);
    const chips = Array.from(render().querySelectorAll('tbody .chip-list .label-chip'), (chip) => chip.textContent?.trim());
    expect(chips).toHaveLength(3);
    expect(chips[2]).toBe('+2');
  });

  it('renders an accessible table with caption, headers and one row per visible card', () => {
    const { render } = mount();
    const root = render();

    expect(root.hasAttribute('data-shortcut-collection')).toBe(true);
    expect(root.querySelector('caption')?.textContent).toContain('Lista de tarjetas');
    const headers = Array.from(root.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
    expect(headers).toEqual(expect.arrayContaining(['Título', 'Columna', 'Prioridad', 'Etiquetas', 'Fecha límite', 'Subtareas', 'Actualizada']));
    expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    const row = root.querySelector<HTMLElement>('tbody tr');
    expect(row?.dataset.taskId).toBeTruthy();
  });

  it('shows due status as text and labels as chips', () => {
    const { render } = mount();
    const root = render();
    const alfa = Array.from(root.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes('Alfa'));
    expect(alfa?.textContent).toContain('Vencida');
    expect(alfa?.querySelector('.label-chip')?.textContent).toBe('Bug');
  });

  it('marks sortable headers with aria-sort and sorts priority descending first', () => {
    const { store, render } = mount();
    let root = render();
    const priorityTh = () => root.querySelector<HTMLElement>('th[data-sort-key="priority"]');
    expect(priorityTh()?.getAttribute('aria-sort')).toBe('none');

    priorityTh()?.querySelector<HTMLButtonElement>('button')?.click();
    expect(store.getSort()).toEqual({ key: 'priority', direction: 'desc' });
    root = render();
    expect(priorityTh()?.getAttribute('aria-sort')).toBe('descending');
    expect(titles(root)).toEqual(['Beta', 'Gamma', 'Alfa']);

    priorityTh()?.querySelector<HTMLButtonElement>('button')?.click();
    root = render();
    expect(priorityTh()?.getAttribute('aria-sort')).toBe('ascending');
    expect(titles(root)).toEqual(['Alfa', 'Gamma', 'Beta']);
  });

  it('selects rows with checkboxes and reflects the selection', () => {
    const { store, render } = mount();
    let root = render();
    const boxes = () => Array.from(root.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'));
    expect(boxes()[0]?.getAttribute('aria-label')).toBe('Seleccionar tarjeta: Alfa');

    boxes()[0]?.click();
    expect(store.getSelection()).toHaveLength(1);
    root = render();
    expect(boxes()[0]?.checked).toBe(true);
    expect(root.querySelector('tbody tr')?.getAttribute('aria-selected')).toBe('true');
  });

  it('header checkbox is indeterminate with a partial selection and selects/clears all', () => {
    const { store, render } = mount();
    let root = render();
    const header = () => root.querySelector<HTMLInputElement>('thead input[type="checkbox"]');
    expect(header()?.indeterminate).toBe(false);

    root.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')?.click();
    root = render();
    expect(header()?.indeterminate).toBe(true);
    expect(header()?.checked).toBe(false);

    header()?.click();
    expect(store.getSelection()).toHaveLength(3);
    root = render();
    expect(header()?.checked).toBe(true);
    expect(header()?.indeterminate).toBe(false);

    header()?.click();
    expect(store.getSelection()).toHaveLength(0);
  });

  it('shift+click selects the range from the last selected row', () => {
    const { store, render } = mount();
    const root = render();
    const boxes = Array.from(root.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'));
    boxes[0]?.click();
    boxes[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    expect(store.getSelection()).toHaveLength(3);
  });

  it('shows an empty state', () => {
    const { render } = mount([]);
    const root = render();
    expect(root.querySelector('table')).toBeNull();
    expect(root.textContent).toContain('Aún no hay tarjetas');
  });

  it('shows a filter-specific empty state', () => {
    const { store, render } = mount();
    store.setFilters({ search: 'zzz' });
    const root = render();
    expect(root.textContent).toContain('Ninguna tarjeta coincide');
  });
});
