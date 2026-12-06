import type { BoardStore } from '../../stores/index.ts';
import { PRIORITIES, PRIORITY_LABELS } from '../../domain/index.ts';
import type { Priority } from '../../domain/index.ts';
import { html, on, render, renderFragment } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import type { ToastHandle } from '../ui/Toast.ts';
import type { ConfirmOptions } from '../task/TaskModal.ts';

export interface BulkBarProps {
  store: BoardStore;
  toast: Pick<ToastHandle, 'show'>;
  announce: (message: string) => void;
  confirm: (options: ConfirmOptions) => void;
}

export interface BulkBar {
  element: HTMLElement;
  /** Stops listening to the store; call once when the owner is torn down. */
  dispose: () => void;
}

/** Class toggled on `document.body` while the bar is visible (reserves bottom space). */
const BULK_BAR_BODY_CLASS = 'has-bulk-bar';

const cards = (n: number): string => `${n} ${n === 1 ? 'tarjeta' : 'tarjetas'}`;
const participle = (n: number, word: string): string => (n === 1 ? `${word}a` : `${word}as`);

function optionsMarkup(options: readonly { readonly value: string; readonly label: string }[]): Template {
  return html`${options.map(({ value, label }) => html`<option value="${value}">${label}</option>`)}`;
}

/**
 * Sticky bottom bar with bulk actions on the current selection. Built once; on store changes only
 * the count and (when the columns/labels changed) the select options are updated.
 */
export function createBulkBar({ store, toast, announce, confirm }: BulkBarProps): BulkBar {
  const root = render(html`
    <section class="bulk-bar" role="region" aria-label="Acciones de selección" hidden>
      <p class="bulk-count"></p>
      <div class="bulk-actions">
        <div class="bulk-group">
          <select class="bulk-select" aria-label="Mover a columna" data-role="move-column"></select>
          <button type="button" class="btn btn-sm" data-action="move">Aplicar</button>
        </div>
        <div class="bulk-group">
          <select class="bulk-select" aria-label="Etiqueta" data-role="label"></select>
          <button type="button" class="btn btn-sm" data-action="add-label">Añadir</button>
          <button type="button" class="btn btn-sm" data-action="remove-label">Quitar</button>
        </div>
        <div class="bulk-group">
          <select class="bulk-select" aria-label="Prioridad" data-role="priority">
            ${optionsMarkup(PRIORITIES.map((priority) => ({ value: priority, label: PRIORITY_LABELS[priority] })))}
          </select>
          <button type="button" class="btn btn-sm" data-action="set-priority">Fijar</button>
        </div>
        <div class="bulk-group">
          <button type="button" class="btn btn-sm" data-action="archive">Archivar</button>
          <button type="button" class="btn btn-sm btn-danger" data-action="delete">Eliminar</button>
          <button type="button" class="btn btn-sm btn-ghost" data-action="clear">Limpiar selección</button>
        </div>
      </div>
    </section>
  `);

  const count = requireElement<HTMLElement>(root, '.bulk-count');
  const moveSelect = requireElement<HTMLSelectElement>(root, '[data-role="move-column"]');
  const labelSelect = requireElement<HTMLSelectElement>(root, '[data-role="label"]');
  const prioritySelect = requireElement<HTMLSelectElement>(root, '[data-role="priority"]');
  prioritySelect.value = 'medium';
  const labelControls = [
    labelSelect,
    requireElement<HTMLButtonElement>(root, '[data-action="add-label"]'),
    requireElement<HTMLButtonElement>(root, '[data-action="remove-label"]'),
  ];

  const report = (result: ReturnType<BoardStore['archiveTasks']>, message: string, type: 'success' | 'info' = 'success') => {
    if (!result.ok) {
      toast.show(result.error.message, 'error');
      return;
    }
    toast.show(message, type, {
      actionLabel: 'Deshacer',
      onAction: () => {
        const undone = store.undo();
        toast.show(undone.ok ? 'Cambio deshecho.' : undone.error.message, undone.ok ? 'info' : 'error');
      },
    });
  };

  const moveSelected = (): void => {
    const ids = store.getSelection();
    const column = store.getColumns().find((c) => c.id === moveSelect.value);
    if (ids.length === 0 || !column) return;
    report(store.moveTasks(ids, column.id), `${cards(ids.length)} ${participle(ids.length, 'movid')} a ${column.title}`);
  };

  const applyLabel = (add: boolean): void => {
    const ids = store.getSelection();
    const label = store.getLabels().find((l) => l.id === labelSelect.value);
    if (ids.length === 0 || !label) return;
    const message = add
      ? `Etiqueta «${label.name}» ${participle(ids.length, 'añadid')} a ${cards(ids.length)}`
      : `Etiqueta «${label.name}» ${participle(ids.length, 'quitad')} de ${cards(ids.length)}`;
    report(store.setLabelOnTasks(ids, label.id, add), message);
  };

  const setPriority = (): void => {
    const ids = store.getSelection();
    const priority = PRIORITIES.find((p): p is Priority => p === prioritySelect.value);
    if (ids.length === 0 || priority === undefined) return;
    report(store.setPriorityOnTasks(ids, priority), `Prioridad ${PRIORITY_LABELS[priority]} en ${cards(ids.length)}`);
  };

  const archiveSelected = (): void => {
    const ids = store.getSelection();
    if (ids.length === 0) return;
    report(store.archiveTasks(ids), `${cards(ids.length)} ${participle(ids.length, 'archivad')}`);
  };

  const deleteSelected = (): void => {
    const ids = store.getSelection();
    if (ids.length === 0) return;
    confirm({
      title: 'Eliminar tarjetas',
      message: `Se eliminarán ${cards(ids.length)}. Esta acción se puede deshacer.`,
      confirmText: 'Eliminar',
      tone: 'danger',
      onConfirm: () => {
        const current = store.getSelection();
        report(store.deleteTasks(current), `${cards(current.length)} ${participle(current.length, 'eliminad')}`, 'info');
      },
    });
  };

  on(root, {
    move: moveSelected,
    'add-label': () => applyLabel(true),
    'remove-label': () => applyLabel(false),
    'set-priority': setPriority,
    archive: archiveSelected,
    delete: deleteSelected,
    clear: () => store.clearSelection(),
  });

  let optionsKey = '';
  const syncOptions = () => {
    const columns = store.getColumns();
    const labels = store.getLabels();
    const key = JSON.stringify([columns.map((c) => [c.id, c.title]), labels.map((l) => [l.id, l.name])]);
    if (key === optionsKey) return;
    optionsKey = key;
    const prevColumn = moveSelect.value;
    const prevLabel = labelSelect.value;
    moveSelect.replaceChildren(renderFragment(optionsMarkup(columns.map((c) => ({ value: c.id, label: c.title })))));
    labelSelect.replaceChildren(renderFragment(optionsMarkup(labels.map((l) => ({ value: l.id, label: l.name })))));
    if (columns.some((c) => c.id === prevColumn)) moveSelect.value = prevColumn;
    if (labels.some((l) => l.id === prevLabel)) labelSelect.value = prevLabel;
    for (const control of labelControls) control.disabled = labels.length === 0;
  };

  let lastCount = 0;
  const sync = () => {
    const total = store.getSelection().length;
    if (total > 0) syncOptions();
    if (total === lastCount) return;
    lastCount = total;
    const visible = total > 0;
    root.hidden = !visible;
    document.body.classList.toggle(BULK_BAR_BODY_CLASS, visible);
    if (visible) {
      const text = `${total} ${total === 1 ? 'seleccionada' : 'seleccionadas'}`;
      count.textContent = text;
      announce(text);
    }
  };

  const unsubscribe = store.subscribe(sync);
  sync();
  return {
    element: root,
    dispose() {
      unsubscribe();
      document.body.classList.remove(BULK_BAR_BODY_CLASS);
    },
  };
}
