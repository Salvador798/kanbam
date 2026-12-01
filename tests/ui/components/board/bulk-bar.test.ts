import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBulkBar } from '../../../../src/components/board/BulkBar.ts';
import type { ConfirmOptions } from '../../../../src/components/task/TaskModal.ts';
import { createTestStore } from '../../../support/store.ts';

function setup(extra: Parameters<typeof createTestStore>[0] = []) {
  const { store } = createTestStore([
    { title: 'A', tags: ['bug'] },
    { title: 'B' },
    { title: 'C' },
    ...extra,
  ]);
  const toast = { show: vi.fn() };
  const announce = vi.fn();
  const confirm = vi.fn<(options: ConfirmOptions) => void>();
  const bar = createBulkBar({ store, toast, announce, confirm });
  document.body.replaceChildren(bar.element);
  const ids = store.getBoard().tasks.map((task) => task.id);
  return { store, toast, announce, confirm, bar, ids };
}

function button(root: HTMLElement, name: string): HTMLButtonElement {
  const found = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === name);
  if (!found) throw new Error(`no button ${name}`);
  return found;
}

function selectValue(root: HTMLElement, label: string, value: string): void {
  const select = root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  if (!select) throw new Error(`no select ${label}`);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  document.body.className = '';
  document.body.replaceChildren();
});

describe('BulkBar', () => {
  it('is a labelled region, hidden when the selection is empty', () => {
    const { bar } = setup();
    expect(bar.element.getAttribute('role')).toBe('region');
    expect(bar.element.getAttribute('aria-label')).toBe('Acciones de selección');
    expect(bar.element.hidden).toBe(true);
    expect(document.body.classList.contains('has-bulk-bar')).toBe(false);
  });

  it('shows the count, toggles the body class and announces count changes', () => {
    const { bar, store, ids, announce } = setup();
    store.toggleSelected(ids[0] ?? '');
    expect(bar.element.hidden).toBe(false);
    expect(bar.element.textContent).toContain('1 seleccionada');
    expect(document.body.classList.contains('has-bulk-bar')).toBe(true);
    store.toggleSelected(ids[1] ?? '');
    expect(bar.element.textContent).toContain('2 seleccionadas');
    expect(announce).toHaveBeenLastCalledWith('2 seleccionadas');
    store.clearSelection();
    expect(bar.element.hidden).toBe(true);
    expect(document.body.classList.contains('has-bulk-bar')).toBe(false);
  });

  it('moves the selection to a column and toasts with an undo action', () => {
    const { bar, store, ids, toast } = setup();
    store.toggleSelected(ids[0] ?? '');
    store.toggleSelected(ids[1] ?? '');
    selectValue(bar.element, 'Mover a columna', 'in_progress');
    button(bar.element, 'Aplicar').click();
    expect(store.getColumnTasks('in_progress')).toHaveLength(2);
    expect(toast.show).toHaveBeenCalledWith(
      '2 tarjetas movidas a En progreso',
      'success',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
    const options = toast.show.mock.calls[0]?.[2] as { onAction: () => void };
    options.onAction();
    expect(store.getColumnTasks('in_progress')).toHaveLength(0);
  });

  it('adds and removes a label', () => {
    const { bar, store, ids, toast } = setup();
    const label = store.getLabels()[0];
    if (!label) throw new Error('no label');
    store.toggleSelected(ids[1] ?? '');
    selectValue(bar.element, 'Etiqueta', label.id);
    button(bar.element, 'Añadir').click();
    expect(store.getBoard().tasks.find((t) => t.id === ids[1])?.labelIds).toContain(label.id);
    expect(toast.show).toHaveBeenLastCalledWith(
      `Etiqueta «${label.name}» añadida a 1 tarjeta`,
      'success',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
    button(bar.element, 'Quitar').click();
    expect(store.getBoard().tasks.find((t) => t.id === ids[1])?.labelIds).not.toContain(label.id);
  });

  it('sets priority', () => {
    const { bar, store, ids, toast } = setup();
    store.toggleSelected(ids[0] ?? '');
    selectValue(bar.element, 'Prioridad', 'high');
    button(bar.element, 'Fijar').click();
    expect(store.getBoard().tasks.find((t) => t.id === ids[0])?.priority).toBe('high');
    expect(toast.show).toHaveBeenLastCalledWith(
      'Prioridad Alta en 1 tarjeta',
      'success',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
  });

  it('archives the selection', () => {
    const { bar, store, ids, toast } = setup();
    store.toggleSelected(ids[0] ?? '');
    store.toggleSelected(ids[2] ?? '');
    button(bar.element, 'Archivar').click();
    expect(store.getBoard().tasks.filter((t) => t.archivedAt !== null && t.archivedAt !== undefined)).toHaveLength(2);
    expect(toast.show).toHaveBeenLastCalledWith(
      '2 tarjetas archivadas',
      'success',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
  });

  it('requires confirmation before deleting', () => {
    const { bar, store, ids, toast, confirm } = setup();
    store.toggleSelected(ids[0] ?? '');
    store.toggleSelected(ids[1] ?? '');
    button(bar.element, 'Eliminar').click();
    expect(store.getBoard().tasks).toHaveLength(3);
    const options = confirm.mock.calls[0]?.[0];
    expect(options?.message).toBe('Se eliminarán 2 tarjetas. Esta acción se puede deshacer.');
    options?.onConfirm();
    expect(store.getBoard().tasks).toHaveLength(1);
    expect(toast.show).toHaveBeenLastCalledWith(
      '2 tarjetas eliminadas',
      'info',
      expect.objectContaining({ actionLabel: 'Deshacer' }),
    );
  });

  it('shows store errors as an error toast', () => {
    const { bar, store, ids, toast } = setup();
    store.toggleSelected(ids[0] ?? '');
    vi.spyOn(store, 'archiveTasks').mockReturnValue({ ok: false, error: { message: 'Falló' } });
    button(bar.element, 'Archivar').click();
    expect(toast.show).toHaveBeenLastCalledWith('Falló', 'error');
  });

  it('clears the selection', () => {
    const { bar, store, ids } = setup();
    store.toggleSelected(ids[0] ?? '');
    button(bar.element, 'Limpiar selección').click();
    expect(store.getSelection()).toHaveLength(0);
  });

  it('does not rebuild the controls when only the count changes', () => {
    const { bar, store, ids } = setup();
    store.toggleSelected(ids[0] ?? '');
    const select = bar.element.querySelector('select');
    store.toggleSelected(ids[1] ?? '');
    expect(bar.element.querySelector('select')).toBe(select);
  });
});
