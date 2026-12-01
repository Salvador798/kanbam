import type { BoardStore } from '../../stores/index.ts';
import { PRIORITIES, PRIORITY_LABELS } from '../../domain/index.ts';
import type { Priority } from '../../domain/index.ts';
import { appendOptions, el } from '../../lib/utils/dom.ts';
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
}

/** Class toggled on `document.body` while the bar is visible (reserves bottom space). */
export const BULK_BAR_BODY_CLASS = 'has-bulk-bar';

const cards = (n: number): string => `${n} ${n === 1 ? 'tarjeta' : 'tarjetas'}`;
const participle = (n: number, word: string): string => (n === 1 ? `${word}a` : `${word}as`);

function labelledSelect(label: string): HTMLSelectElement {
  return el('select', { className: 'bulk-select', attrs: { 'aria-label': label } });
}

function actionButton(text: string, extra = ''): HTMLButtonElement {
  return el('button', {
    className: `btn btn-sm ${extra}`.trim(),
    text,
    attrs: { type: 'button' },
  });
}

/**
 * Sticky bottom bar with bulk actions on the current selection. Built once; on store changes only
 * the count and (when the columns/labels changed) the select options are updated.
 */
export function createBulkBar({ store, toast, announce, confirm }: BulkBarProps): BulkBar {
  const root = el('section', {
    className: 'bulk-bar',
    attrs: { role: 'region', 'aria-label': 'Acciones de selección' },
  });
  root.hidden = true;

  const count = el('p', { className: 'bulk-count' });
  const moveSelect = labelledSelect('Mover a columna');
  const moveButton = actionButton('Aplicar');
  const labelSelect = labelledSelect('Etiqueta');
  const addLabelButton = actionButton('Añadir');
  const removeLabelButton = actionButton('Quitar');
  const prioritySelect = labelledSelect('Prioridad');
  appendOptions(
    prioritySelect,
    PRIORITIES.map((priority) => ({ value: priority, label: PRIORITY_LABELS[priority] })),
  );
  prioritySelect.value = 'medium';
  const priorityButton = actionButton('Fijar');
  const archiveButton = actionButton('Archivar');
  const deleteButton = actionButton('Eliminar', 'btn-danger');
  const clearButton = actionButton('Limpiar selección', 'btn-ghost');

  const group = (...children: HTMLElement[]) => el('div', { className: 'bulk-group' }, ...children);
  root.append(
    count,
    el(
      'div',
      { className: 'bulk-actions' },
      group(moveSelect, moveButton),
      group(labelSelect, addLabelButton, removeLabelButton),
      group(prioritySelect, priorityButton),
      group(archiveButton, deleteButton, clearButton),
    ),
  );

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

  moveButton.addEventListener('click', () => {
    const ids = store.getSelection();
    const column = store.getColumns().find((c) => c.id === moveSelect.value);
    if (ids.length === 0 || !column) return;
    report(store.moveTasks(ids, column.id), `${cards(ids.length)} ${participle(ids.length, 'movid')} a ${column.title}`);
  });

  const applyLabel = (on: boolean) => {
    const ids = store.getSelection();
    const label = store.getLabels().find((l) => l.id === labelSelect.value);
    if (ids.length === 0 || !label) return;
    const message = on
      ? `Etiqueta «${label.name}» ${participle(ids.length, 'añadid')} a ${cards(ids.length)}`
      : `Etiqueta «${label.name}» ${participle(ids.length, 'quitad')} de ${cards(ids.length)}`;
    report(store.setLabelOnTasks(ids, label.id, on), message);
  };
  addLabelButton.addEventListener('click', () => applyLabel(true));
  removeLabelButton.addEventListener('click', () => applyLabel(false));

  priorityButton.addEventListener('click', () => {
    const ids = store.getSelection();
    const priority = PRIORITIES.find((p): p is Priority => p === prioritySelect.value);
    if (ids.length === 0 || priority === undefined) return;
    report(store.setPriorityOnTasks(ids, priority), `Prioridad ${PRIORITY_LABELS[priority]} en ${cards(ids.length)}`);
  });

  archiveButton.addEventListener('click', () => {
    const ids = store.getSelection();
    if (ids.length === 0) return;
    report(store.archiveTasks(ids), `${cards(ids.length)} ${participle(ids.length, 'archivad')}`);
  });

  deleteButton.addEventListener('click', () => {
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
  });

  clearButton.addEventListener('click', () => store.clearSelection());

  let optionsKey = '';
  const syncOptions = () => {
    const columns = store.getColumns();
    const labels = store.getLabels();
    const key = JSON.stringify([columns.map((c) => [c.id, c.title]), labels.map((l) => [l.id, l.name])]);
    if (key === optionsKey) return;
    optionsKey = key;
    const prevColumn = moveSelect.value;
    const prevLabel = labelSelect.value;
    moveSelect.replaceChildren();
    appendOptions(moveSelect, columns.map((c) => ({ value: c.id, label: c.title })));
    labelSelect.replaceChildren();
    appendOptions(labelSelect, labels.map((l) => ({ value: l.id, label: l.name })));
    if (columns.some((c) => c.id === prevColumn)) moveSelect.value = prevColumn;
    if (labels.some((l) => l.id === prevLabel)) labelSelect.value = prevLabel;
    const noLabels = labels.length === 0;
    labelSelect.disabled = noLabels;
    addLabelButton.disabled = noLabels;
    removeLabelButton.disabled = noLabels;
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

  store.subscribe(sync);
  sync();
  return { element: root };
}
