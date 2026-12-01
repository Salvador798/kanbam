import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Board } from '../../domain/index.ts';
import { el, setFieldError } from '../../lib/utils/dom.ts';
import { createManagerDialog } from '../ui/manager-dialog.ts';
import type { ConfirmModalHandle } from '../task/TaskModal.ts';
import type { ToastType } from '../ui/Toast.ts';

export interface BoardManagerProps {
  store: BoardStore;
  confirm: ConfirmModalHandle['open'];
  onNotify: (message: string, type?: ToastType) => void;
}

export interface BoardManagerHandle {
  element: HTMLDialogElement;
  open: () => void;
  close: () => void;
}

export function BoardManager({ store, confirm, onNotify }: BoardManagerProps): BoardManagerHandle {
  const shell = createManagerDialog('board-manager', 'Administrar tableros', 'manager-error');
  let renamingId: string | null = null;
  let renameError: string | null = null;

  const run = (result: StoreResult, success: string): boolean => {
    if (result.ok) {
      shell.setError(null);
      onNotify(success, 'success');
    } else {
      shell.setError(result.error.message);
    }
    return result.ok;
  };

  const actionButton = (board: Board, action: string, label: string, danger = false) => {
    const button = el('button', {
      className: danger ? 'btn btn-ghost btn-sm btn-danger-text' : 'btn btn-ghost btn-sm',
      text: label,
      attrs: {
        type: 'button',
        'data-action': action,
        'data-focus-key': `${board.id}:${action}`,
        'aria-label': `${label} tablero ${board.name}`,
      },
    });
    return button;
  };

  const renameForm = (board: Board) => {
    const input = el('input', {
      className: 'input',
      attrs: {
        type: 'text',
        'data-role': 'rename-input',
        'data-focus-key': `${board.id}:rename-input`,
        'aria-label': `Nuevo nombre para ${board.name}`,
        id: 'rename-board-input',
        autocomplete: 'off',
      },
    });
    input.value = board.name;
    const error = el('span', {
      className: 'field-error',
      attrs: { id: 'rename-board-error', 'data-role': 'rename-error', role: 'alert', hidden: '' },
    });
    const cancel = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Cancelar',
      attrs: { type: 'button', 'data-action': 'cancel-rename' },
    });
    cancel.addEventListener('click', () => {
      renamingId = null;
      renameError = null;
      render();
    });
    const form = el(
      'form',
      { className: 'inline-form', attrs: { 'data-role': 'rename-form', novalidate: '' } },
      input,
      el('button', { className: 'btn btn-sm btn-primary', text: 'Guardar', attrs: { type: 'submit' } }),
      cancel,
      error,
    );
    if (renameError !== null) setFieldError(input, error, renameError);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const result = store.renameBoard(board.id, input.value);
      if (result.ok) {
        renamingId = null;
        renameError = null;
        onNotify('Tablero renombrado.', 'success');
        render();
        return;
      }
      renameError = result.error.message;
      setFieldError(input, error, renameError);
      input.focus();
    });
    return form;
  };

  const activeRow = (board: Board, archived: boolean) => {
    const isActive = board.id === store.getActiveBoardId();
    const row = el('li', {
      className: 'manager-row',
      attrs: { 'data-board-id': board.id, ...(isActive ? { 'data-active': 'true' } : {}) },
    });
    if (renamingId === board.id) {
      row.append(renameForm(board));
      return row;
    }
    const name = el('span', { className: 'manager-name', text: board.name });
    if (isActive) name.append(el('span', { className: 'manager-badge', text: 'Activo' }));
    const actions = el('div', { className: 'manager-actions' });
    if (archived) {
      const restore = actionButton(board, 'restore', 'Restaurar');
      restore.addEventListener('click', () => void run(store.restoreBoard(board.id), 'Tablero restaurado.'));
      actions.append(restore);
    } else {
      const rename = actionButton(board, 'rename', 'Renombrar');
      rename.addEventListener('click', () => {
        renamingId = board.id;
        renameError = null;
        render();
        shell.element.querySelector<HTMLInputElement>('[data-role="rename-input"]')?.focus();
      });
      const duplicate = actionButton(board, 'duplicate', 'Duplicar');
      duplicate.addEventListener('click', () => void run(store.duplicateBoard(board.id), 'Tablero duplicado.'));
      const archive = actionButton(board, 'archive', 'Archivar');
      archive.addEventListener('click', () => void run(store.archiveBoard(board.id), 'Tablero archivado.'));
      actions.append(rename, duplicate, archive);
    }
    const remove = actionButton(board, 'delete', 'Eliminar', true);
    remove.addEventListener('click', () => {
      shell.setError(null);
      confirm({
        title: 'Eliminar tablero',
        message: `Se eliminará el tablero "${board.name}" con todas sus tarjetas y su historial. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar',
        onConfirm: () => void run(store.deleteBoard(board.id), 'Tablero eliminado.'),
      });
    });
    actions.append(remove);
    row.append(name, actions);
    return row;
  };

  function render(): void {
    const restoreFocus = shell.captureFocus();
    const archived = store.getArchivedBoards();
    const sections: Node[] = [
      el('ul', { className: 'manager-list', attrs: { 'aria-label': 'Tableros' } }, ...store.getBoards().map((b) => activeRow(b, false))),
    ];
    if (archived.length > 0) {
      sections.push(
        el('h3', { className: 'manager-subtitle', text: 'Archivados' }),
        el('ul', { className: 'manager-list', attrs: { 'aria-label': 'Tableros archivados' } }, ...archived.map((b) => activeRow(b, true))),
      );
    }
    shell.body.replaceChildren(...sections);
    restoreFocus();
  }

  store.subscribe(() => {
    if (shell.isOpen()) render();
  });

  return {
    element: shell.element,
    open: () => shell.open(render),
    close: shell.close,
  };
}
