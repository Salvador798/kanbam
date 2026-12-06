import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Board } from '../../domain/index.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';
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
  /** Stops listening to the store; call once when the owner is torn down. */
  dispose: () => void;
}

function actionButton(board: Board, action: string, label: string, danger = false): Template {
  return html`
    <button
      type="button"
      class="${danger ? 'btn btn-ghost btn-sm btn-danger-text' : 'btn btn-ghost btn-sm'}"
      data-action="${action}"
      data-focus-key="${board.id}:${action}"
      aria-label="${label} tablero ${board.name}"
    >${label}</button>
  `;
}

function renameFormTemplate(board: Board): Template {
  return html`
    <form class="inline-form" data-role="rename-form" data-action="save-rename" novalidate>
      <input
        type="text"
        class="input"
        id="rename-board-input"
        data-role="rename-input"
        data-focus-key="${board.id}:rename-input"
        aria-label="Nuevo nombre para ${board.name}"
        autocomplete="off"
      />
      <button type="submit" class="btn btn-sm btn-primary">Guardar</button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-rename">Cancelar</button>
      <span class="field-error" id="rename-board-error" data-role="rename-error" role="alert" hidden></span>
    </form>
  `;
}

function boardActionsTemplate(board: Board, archived: boolean): Template {
  return html`
    <div class="manager-actions">
      ${archived
        ? actionButton(board, 'restore', 'Restaurar')
        : [
            actionButton(board, 'rename', 'Renombrar'),
            actionButton(board, 'duplicate', 'Duplicar'),
            actionButton(board, 'archive', 'Archivar'),
          ]}
      ${actionButton(board, 'delete', 'Eliminar', true)}
    </div>
  `;
}

function boardRowTemplate(board: Board, archived: boolean, isActive: boolean): Template {
  return html`
    <li class="manager-row" data-board-id="${board.id}">
      <span class="manager-name">${board.name}${isActive && html`<span class="manager-badge">Activo</span>`}</span>
      ${boardActionsTemplate(board, archived)}
    </li>
  `;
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

  const stopRenaming = (): void => {
    renamingId = null;
    renameError = null;
  };

  const renderRow = (board: Board, archived: boolean): HTMLElement => {
    const isActive = board.id === store.getActiveBoardId();
    if (renamingId !== board.id) {
      const row = render(boardRowTemplate(board, archived, isActive));
      if (isActive) row.dataset.active = 'true';
      return row;
    }
    const row = render(html`<li class="manager-row" data-board-id="${board.id}">${renameFormTemplate(board)}</li>`);
    if (isActive) row.dataset.active = 'true';
    const input = requireElement<HTMLInputElement>(row, '[data-role="rename-input"]');
    input.value = board.name;
    if (renameError !== null) {
      setFieldError(input, requireElement<HTMLElement>(row, '[data-role="rename-error"]'), renameError);
    }
    return row;
  };

  const renderBody = (): void => {
    const restoreFocus = shell.captureFocus();
    const archived = store.getArchivedBoards();
    const fragment = renderFragment(html`
      <ul class="manager-list" aria-label="Tableros"></ul>
      ${archived.length > 0 &&
      html`
        <h3 class="manager-subtitle">Archivados</h3>
        <ul class="manager-list" aria-label="Tableros archivados"></ul>
      `}
    `);
    const [activeList, archivedList] = fragment.querySelectorAll('ul');
    activeList?.append(...store.getBoards().map((board) => renderRow(board, false)));
    archivedList?.append(...archived.map((board) => renderRow(board, true)));
    shell.body.replaceChildren(fragment);
    restoreFocus();
  };

  const boardIdOf = (element: HTMLElement): string =>
    element.closest<HTMLElement>('[data-board-id]')?.dataset.boardId ?? '';

  const boardOf = (element: HTMLElement): Board | undefined => {
    const id = boardIdOf(element);
    return [...store.getBoards(), ...store.getArchivedBoards()].find((board) => board.id === id);
  };

  const submitRename = (form: HTMLElement, event: Event): void => {
    event.preventDefault();
    const input = requireElement<HTMLInputElement>(form, '[data-role="rename-input"]');
    const result = store.renameBoard(boardIdOf(form), input.value);
    if (result.ok) {
      stopRenaming();
      onNotify('Tablero renombrado.', 'success');
      renderBody();
      return;
    }
    renameError = result.error.message;
    setFieldError(input, requireElement<HTMLElement>(form, '[data-role="rename-error"]'), renameError);
    input.focus();
  };

  on(shell.body, {
    rename: (button) => {
      renamingId = boardIdOf(button);
      renameError = null;
      renderBody();
      shell.element.querySelector<HTMLInputElement>('[data-role="rename-input"]')?.focus();
    },
    'cancel-rename': () => {
      stopRenaming();
      renderBody();
    },
    duplicate: (button) => void run(store.duplicateBoard(boardIdOf(button)), 'Tablero duplicado.'),
    archive: (button) => void run(store.archiveBoard(boardIdOf(button)), 'Tablero archivado.'),
    restore: (button) => void run(store.restoreBoard(boardIdOf(button)), 'Tablero restaurado.'),
    delete: (button) => {
      const board = boardOf(button);
      if (board === undefined) return;
      shell.setError(null);
      confirm({
        title: 'Eliminar tablero',
        message: `Se eliminará el tablero "${board.name}" con todas sus tarjetas y su historial. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar',
        onConfirm: () => void run(store.deleteBoard(board.id), 'Tablero eliminado.'),
      });
    },
  });
  on(shell.body, { 'save-rename': submitRename }, 'submit');

  const unsubscribe = store.subscribe(() => {
    if (shell.isOpen()) renderBody();
  });

  return {
    element: shell.element,
    open: () => shell.open(renderBody),
    close: shell.close,
    dispose: unsubscribe,
  };
}
