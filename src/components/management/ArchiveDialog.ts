import type { BoardStore } from '../../stores/index.ts';
import type { Task } from '../../domain/index.ts';
import { html, on, render, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { cancelClosing, closeDialog, closeOnEscape, showDialog } from '../../lib/utils/dialog.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { watchScrollEdges } from '../../lib/utils/scroll-edges.ts';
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

function archivedItemTemplate(task: Task, columnTitle: string | undefined): Template {
  return html`
    <li class="archive-item" data-role="archived-item" data-task-id="${task.id}">
      <div class="archive-info">
        <strong class="archive-title">${task.title}</strong>
        <span class="archive-meta">Archivada el ${formatDate(task.archivedAt)} · ${columnTitle ?? 'columna eliminada'}</span>
      </div>
      <div class="detail-actions">
        <button
          type="button"
          class="btn btn-sm"
          data-action="restore"
          aria-label="Restaurar tarjeta: ${task.title}"
        >Restaurar</button>
        <span data-slot="delete"></span>
      </div>
    </li>
  `;
}

export function createArchiveDialog({ store, toast }: ArchiveDialogProps): ArchiveDialogHandle {
  const dialog = render<HTMLDialogElement>(html`
    <dialog class="dialog archive-dialog" aria-labelledby="archive-dialog-title">
      <div class="dialog-form">
        <div class="dialog-header">
          <h2 id="archive-dialog-title">Tarjetas archivadas</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close" aria-label="Cerrar">×</button>
        </div>
        <div class="dialog-body">
          <ul class="archive-list"></ul>
          <p class="detail-empty">No hay tarjetas archivadas.</p>
        </div>
      </div>
    </dialog>
  `);
  const list = requireElement<HTMLElement>(dialog, '.archive-list');
  const empty = requireElement<HTMLElement>(dialog, '.detail-empty');
  const closeButton = requireElement<HTMLElement>(dialog, '.dialog-header [data-action="close"]');

  watchScrollEdges(requireElement<HTMLElement>(dialog, '.dialog-body'));
  let unsubscribe: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;

  const close = (): void => closeDialog(dialog);

  const deleteTask = (task: Task): void => {
    const result = store.deleteTask(task.id);
    if (!result.ok) return void toast.show(result.error.message, 'error');
    toast.show('Tarjeta eliminada', 'info');
  };

  const restoreTask = (taskId: string): void => {
    const result = store.restoreTask(taskId);
    if (!result.ok) return void toast.show(result.error.message, 'error');
    toast.show('Tarjeta restaurada', 'success');
  };

  const renderRow = (task: Task): HTMLElement => {
    const column = store.getColumns().find((candidate) => candidate.id === task.columnId);
    const item = render(archivedItemTemplate(task, column?.title));
    requireElement(item, '[data-slot="delete"]').replaceWith(
      createConfirmButton({
        label: 'Eliminar definitivamente',
        ariaLabel: `Eliminar definitivamente: ${task.title}`,
        action: 'delete',
        confirmLabel: 'Sí, eliminar',
        onConfirm: () => deleteTask(task),
      }),
    );
    return item;
  };

  const renderList = (): void => {
    const tasks = store.getArchivedTasks();
    list.replaceChildren(...tasks.map(renderRow));
    list.hidden = tasks.length === 0;
    empty.hidden = tasks.length > 0;
  };

  on(dialog, {
    close: () => close(),
    restore: (button) => {
      const taskId = button.closest<HTMLElement>('[data-task-id]')?.dataset.taskId;
      if (taskId !== undefined) restoreTask(taskId);
    },
  });
  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  closeOnEscape(dialog);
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
      if (dialog.open && !cancelClosing(dialog)) return;
      restoreFocus ??= rememberFocus();
      renderList();
      unsubscribe?.();
      unsubscribe = store.subscribe(renderList);
      showDialog(dialog);
      closeButton.focus();
    },
  };
}
