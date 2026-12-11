import type { BoardStore } from '../../stores/index.ts';
import type { Board } from '../../domain/index.ts';
import { createDisclosure } from '../../lib/utils/disclosure.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import type { ToastType } from '../ui/Toast.ts';
import { skeleton } from '../ui/Skeleton.ts';

export interface BoardSwitcherProps {
  store: BoardStore;
  onManage: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

export interface BoardSwitcherHandle {
  element: HTMLElement;
  sync: () => void;
}

function boardItemTemplate(board: Board): Template {
  return html`
    <li>
      <button
        type="button"
        class="btn btn-ghost menu-item board-item"
        data-action="switch-board"
        data-board-id="${board.id}"
      >${board.name}</button>
    </li>
  `;
}

const SWITCHER_TEMPLATE = html`
  <div class="disclosure board-switcher">
    <button type="button" class="btn btn-ghost board-trigger" data-role="board-trigger">
      <span class="board-trigger-name"></span>
    </button>
    <div class="disclosure-panel board-panel" id="board-switch-panel" role="group" aria-label="Tableros">
      <ul class="board-list" aria-label="Tableros"></ul>
      <form class="board-new" data-action="create-board" novalidate>
        <div class="field">
          <label for="new-board-name">Nuevo tablero</label>
          <div class="tag-entry">
            <input
              type="text"
              class="input"
              id="new-board-name"
              data-role="new-board-name"
              data-action="clear-error"
              autocomplete="off"
              placeholder="Nombre del tablero"
            />
            <button type="submit" class="btn btn-sm">Crear</button>
          </div>
          <span class="field-error" id="new-board-error" data-role="new-board-error" role="alert" hidden></span>
        </div>
      </form>
      <button type="button" class="btn btn-ghost menu-item" data-action="manage-boards">Administrar tableros</button>
    </div>
  </div>
`;

/** The closed switcher while the board name is still unknown: same trigger box, a skeleton line for the name. */
export function BoardSwitcherLoading(): HTMLElement {
  const root = render(SWITCHER_TEMPLATE);
  root.querySelector('.board-panel')?.remove();
  const trigger = requireElement<HTMLButtonElement>(root, '[data-role="board-trigger"]');
  requireElement<HTMLElement>(root, '.board-trigger-name').replaceChildren(
    renderFragment(skeleton({ width: '4.5rem' })),
  );
  trigger.append(createIcon('chevron-down'));
  return root;
}

/** Header control: active board name; panel with the board list, an inline "new board" form and the manager. */
export function BoardSwitcher({ store, onManage, onNotify }: BoardSwitcherProps): BoardSwitcherHandle {
  const root = render(SWITCHER_TEMPLATE);
  const trigger = requireElement<HTMLButtonElement>(root, '[data-role="board-trigger"]');
  const triggerName = requireElement<HTMLElement>(root, '.board-trigger-name');
  const panel = requireElement<HTMLElement>(root, '.board-panel');
  const list = requireElement<HTMLElement>(root, '.board-list');
  const input = requireElement<HTMLInputElement>(root, '[data-role="new-board-name"]');
  const error = requireElement<HTMLElement>(root, '[data-role="new-board-error"]');
  trigger.append(createIcon('chevron-down'));
  const disclosure = createDisclosure(root, trigger, panel);

  const sync = (): void => {
    const boards = store.getBoards();
    const activeId = store.getActiveBoardId();
    const activeName = boards.find((board) => board.id === activeId)?.name ?? '';
    triggerName.textContent = activeName;
    trigger.title = activeName;
    trigger.setAttribute('aria-label', `Tablero activo: ${activeName}. Cambiar de tablero`);
    list.replaceChildren(renderFragment(html`${boards.map(boardItemTemplate)}`));
    list
      .querySelector(`[data-board-id="${CSS.escape(activeId)}"]`)
      ?.setAttribute('aria-current', 'true');
  };

  const switchBoard = (boardId: string): void => {
    if (boardId === store.getActiveBoardId()) {
      disclosure.close(true);
      return;
    }
    const result = store.switchBoard(boardId);
    if (!result.ok) return void onNotify(result.error.message, 'error');
    disclosure.close(true);
    const name = store.getBoards().find((board) => board.id === boardId)?.name ?? '';
    onNotify(`Tablero activo: ${name}.`, 'info');
  };

  const createBoard = (_form: HTMLElement, event: Event): void => {
    event.preventDefault();
    const result = store.createBoard(input.value);
    if (!result.ok) {
      setFieldError(input, error, result.error.message);
      input.focus();
      return;
    }
    setFieldError(input, error, null);
    const name = input.value.trim();
    input.value = '';
    disclosure.close(true);
    onNotify(`Tablero «${name}» creado.`, 'success');
  };

  on(root, {
    'switch-board': (button) => switchBoard(button.dataset.boardId ?? ''),
    'manage-boards': () => {
      disclosure.close(false);
      onManage();
    },
  });
  on(root, { 'create-board': createBoard }, 'submit');
  on(root, { 'clear-error': () => setFieldError(input, error, null) }, 'input');

  sync();
  return { element: root, sync };
}
