import type { BoardStore } from '../../stores/index.ts';
import type { Task } from '../../domain/index.ts';
import { el } from '../../lib/utils/dom.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastOptions, ToastType } from '../ui/Toast.ts';

export interface ArchiveDialogProps {
  readonly store: BoardStore;
  readonly toast: { show(message: string, type?: ToastType, options?: ToastOptions): void };
}

export interface ArchiveDialogHandle {
  readonly element: HTMLDialogElement;
  open(): void;
}

function formatDate(iso: string | null): string {
  if (iso === null) return 'fecha desconocida';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'fecha desconocida';
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function createArchiveDialog({ store, toast }: ArchiveDialogProps): ArchiveDialogHandle {
  const dialog = el('dialog', { className: 'dialog archive-dialog', attrs: { 'aria-labelledby': 'archive-dialog-title' } });
  const list = el('ul', { className: 'archive-list' });
  const empty = el('p', { className: 'detail-empty', text: 'No hay tarjetas archivadas.' });
  const closeButton = el('button', {
    className: 'btn btn-ghost btn-sm',
    text: '×',
    attrs: { type: 'button', 'aria-label': 'Cerrar' },
  });
  closeButton.dataset.action = 'close';
  dialog.append(
    el(
      'div',
      { className: 'dialog-form' },
      el(
        'div',
        { className: 'dialog-header' },
        el('h2', { text: 'Tarjetas archivadas', attrs: { id: 'archive-dialog-title' } }),
        closeButton,
      ),
      el('div', { className: 'dialog-body' }, list, empty),
    ),
  );

  let unsubscribe: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;

  const close = (): void => {
    if (dialog.open) dialog.close();
  };
  closeButton.addEventListener('click', close);

  const row = (task: Task): HTMLElement => {
    const column = store.getColumns().find((candidate) => candidate.id === task.columnId);
    const restore = el('button', {
      className: 'btn btn-sm',
      text: 'Restaurar',
      attrs: { type: 'button', 'aria-label': `Restaurar tarjeta: ${task.title}` },
    });
    restore.dataset.action = 'restore';
    restore.addEventListener('click', () => {
      const result = store.restoreTask(task.id);
      if (!result.ok) return void toast.show(result.error.message, 'error');
      toast.show('Tarjeta restaurada', 'success');
    });
    const remove = createConfirmButton({
      label: 'Eliminar definitivamente',
      ariaLabel: `Eliminar definitivamente: ${task.title}`,
      action: 'delete',
      confirmLabel: 'Sí, eliminar',
      onConfirm: () => {
        const result = store.deleteTask(task.id);
        if (!result.ok) return void toast.show(result.error.message, 'error');
        toast.show('Tarjeta eliminada', 'info');
      },
    });
    const item = el(
      'li',
      { className: 'archive-item' },
      el(
        'div',
        { className: 'archive-info' },
        el('strong', { className: 'archive-title', text: task.title }),
        el('span', {
          className: 'archive-meta',
          text: `Archivada el ${formatDate(task.archivedAt)} · ${column?.title ?? 'columna eliminada'}`,
        }),
      ),
      el('div', { className: 'detail-actions' }, restore, remove),
    );
    item.dataset.role = 'archived-item';
    return item;
  };

  const render = (): void => {
    const tasks = store.getArchivedTasks();
    list.replaceChildren(...tasks.map(row));
    list.hidden = tasks.length === 0;
    empty.hidden = tasks.length > 0;
  };

  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  let pressedOnBackdrop = false;
  dialog.addEventListener('mousedown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOnBackdrop) close();
    pressedOnBackdrop = false;
  });

  return {
    element: dialog,
    open: () => {
      if (dialog.open) return;
      restoreFocus = rememberFocus();
      render();
      unsubscribe = store.subscribe(render);
      dialog.showModal();
      closeButton.focus();
    },
  };
}
