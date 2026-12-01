import type { BoardStore } from '../../stores/index.ts';
import { createDisclosure } from '../../lib/utils/disclosure.ts';
import { el, setFieldError } from '../../lib/utils/dom.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import type { ToastType } from '../ui/Toast.ts';

export interface BoardSwitcherProps {
  store: BoardStore;
  onManage: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

export interface BoardSwitcherHandle {
  element: HTMLElement;
  sync: () => void;
}

/** Header control: active board name; panel with the board list, an inline "new board" form and the manager. */
export function BoardSwitcher({ store, onManage, onNotify }: BoardSwitcherProps): BoardSwitcherHandle {
  const trigger = el('button', {
    className: 'btn btn-ghost board-trigger',
    attrs: { type: 'button', 'data-role': 'board-trigger' },
  });
  const triggerName = el('span', { className: 'board-trigger-name' });
  trigger.append(triggerName, createIcon('chevron-down'));

  const list = el('ul', { className: 'board-list', attrs: { 'aria-label': 'Tableros' } });
  const input = el('input', {
    className: 'input',
    attrs: {
      id: 'new-board-name',
      type: 'text',
      'data-role': 'new-board-name',
      autocomplete: 'off',
      placeholder: 'Nombre del tablero',
    },
  });
  const error = el('span', {
    className: 'field-error',
    attrs: { id: 'new-board-error', 'data-role': 'new-board-error', role: 'alert', hidden: '' },
  });
  const form = el(
    'form',
    { className: 'board-new', attrs: { novalidate: '' } },
    el(
      'div',
      { className: 'field' },
      el('label', { text: 'Nuevo tablero', attrs: { for: 'new-board-name' } }),
      el(
        'div',
        { className: 'tag-entry' },
        input,
        el('button', { className: 'btn btn-sm', text: 'Crear', attrs: { type: 'submit' } }),
      ),
      error,
    ),
  );
  const manage = el('button', {
    className: 'btn btn-ghost menu-item',
    text: 'Administrar tableros',
    attrs: { type: 'button', 'data-action': 'manage-boards' },
  });
  const panel = el(
    'div',
    { className: 'disclosure-panel board-panel', attrs: { id: 'board-switch-panel', role: 'group', 'aria-label': 'Tableros' } },
    list,
    form,
    manage,
  );
  const root = el('div', { className: 'disclosure board-switcher' }, trigger, panel);
  const disclosure = createDisclosure(root, trigger, panel);

  const sync = () => {
    const boards = store.getBoards();
    const activeId = store.getActiveBoardId();
    const active = boards.find((board) => board.id === activeId);
    triggerName.textContent = active?.name ?? '';
    trigger.title = active?.name ?? '';
    trigger.setAttribute('aria-label', `Tablero activo: ${active?.name ?? ''}. Cambiar de tablero`);
    list.replaceChildren(
      ...boards.map((board) => {
        const button = el('button', {
          className: 'btn btn-ghost menu-item board-item',
          text: board.name,
          attrs: { type: 'button', 'data-board-id': board.id },
        });
        if (board.id === activeId) button.setAttribute('aria-current', 'true');
        button.addEventListener('click', () => {
          if (board.id === store.getActiveBoardId()) {
            disclosure.close(true);
            return;
          }
          const result = store.switchBoard(board.id);
          if (result.ok) {
            disclosure.close(true);
            onNotify(`Tablero activo: ${board.name}.`, 'info');
          } else {
            onNotify(result.error.message, 'error');
          }
        });
        return el('li', {}, button);
      }),
    );
  };

  form.addEventListener('submit', (event) => {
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
  });
  input.addEventListener('input', () => setFieldError(input, error, null));

  manage.addEventListener('click', () => {
    disclosure.close(false);
    onManage();
  });

  sync();
  return { element: root, sync };
}
