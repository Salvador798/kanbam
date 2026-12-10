import type { BoardStore } from '../../stores/index.ts';
import { BOARD_NAME_MAX_LENGTH } from '../../domain/index.ts';
import { html, on, render } from '../../lib/html.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';
import { createManagerDialog } from '../ui/manager-dialog.ts';

export interface NewBoardDialogProps {
  store: BoardStore;
  /** Called after the board was created (it is the active one by then). */
  onCreated: (boardId: string) => void;
}

export interface NewBoardDialogHandle {
  element: HTMLDialogElement;
  open: () => void;
  close: () => void;
}

/** Modal with one name field; validation and limits are the board store's. */
export function createNewBoardDialog({ store, onCreated }: NewBoardDialogProps): NewBoardDialogHandle {
  const shell = createManagerDialog('new-board-dialog', 'Nuevo tablero', 'new-board-dialog-error');
  const form = render<HTMLFormElement>(html`
    <form data-action="create-board" novalidate>
      <div class="field">
        <label for="new-board-dialog-name">Nombre del tablero</label>
        <input
          type="text"
          class="input"
          id="new-board-dialog-name"
          data-action="clear-error"
          maxlength="${BOARD_NAME_MAX_LENGTH}"
          autocomplete="off"
          required
        />
        <span class="field-error" id="new-board-dialog-name-error" role="alert" hidden></span>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-action="cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary">Crear tablero</button>
      </div>
    </form>
  `);
  shell.body.append(form);
  // `on` delegates from a container: the form itself cannot be the root of its own action
  const root = shell.body;
  const input = requireElement<HTMLInputElement>(form, '#new-board-dialog-name');
  const error = requireElement<HTMLElement>(form, '#new-board-dialog-name-error');

  on(root, { cancel: () => shell.close() });
  on(
    root,
    {
      'create-board': (_form, event) => {
        event.preventDefault();
        const result = store.createBoard(input.value);
        if (!result.ok) {
          setFieldError(input, error, result.error.message);
          input.focus();
          return;
        }
        shell.close();
        onCreated(store.getActiveBoardId());
      },
    },
    'submit',
  );
  on(root, { 'clear-error': () => setFieldError(input, error, null) }, 'input');

  return {
    element: shell.element,
    open: () =>
      shell.open(() => {
        input.value = '';
        setFieldError(input, error, null);
      }),
    close: shell.close,
  };
}
