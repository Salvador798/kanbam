import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Column } from '../../domain/index.ts';
import { appendOptions, el } from '../../lib/utils/dom.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import { createManagerDialog, pluralize } from '../ui/manager-dialog.ts';
import type { ToastType } from '../ui/Toast.ts';

export interface ColumnEditorProps {
  store: BoardStore;
  onNotify: (message: string, type?: ToastType) => void;
}

export interface ColumnEditorHandle {
  element: HTMLDialogElement;
  open: () => void;
  close: () => void;
}

export function ColumnEditor({ store, onNotify }: ColumnEditorProps): ColumnEditorHandle {
  const shell = createManagerDialog(
    'column-editor',
    'Columnas',
    'column-error',
    'Ordena, renombra y limita las columnas del tablero activo. Los cambios se guardan al instante.',
  );
  /** Column whose removal is waiting for a destination for its cards. */
  let removingId: string | null = null;

  const run = (result: StoreResult, success?: string): boolean => {
    if (result.ok) {
      shell.setError(null);
      if (success !== undefined) onNotify(success, 'success');
    } else {
      shell.setError(result.error.message);
      render();
    }
    return result.ok;
  };

  const activeCount = (columnId: string) =>
    store.getColumnTasks(columnId).filter((task) => task.archivedAt === null).length;

  const row = (column: Column, index: number, columns: readonly Column[]) => {
    const key = (name: string) => `${column.id}:${name}`;
    const title = el('input', {
      className: 'input',
      attrs: {
        type: 'text',
        'data-role': 'column-title',
        'data-focus-key': key('title'),
        'aria-label': `Nombre de la columna ${column.title}`,
        autocomplete: 'off',
      },
    });
    title.value = column.title;
    title.addEventListener('change', () => {
      if (!run(store.renameColumn(column.id, title.value), 'Columna renombrada.')) title.value = column.title;
    });

    const wip = el('input', {
      className: 'input wip-input',
      attrs: {
        type: 'number',
        min: '1',
        step: '1',
        inputmode: 'numeric',
        placeholder: 'Sin límite',
        'data-role': 'column-wip',
        'data-focus-key': key('wip'),
        'aria-label': `Límite WIP de ${column.title}, vacío para sin límite`,
      },
    });
    wip.value = column.wipLimit === null ? '' : String(column.wipLimit);
    wip.addEventListener('change', () => {
      const raw = wip.value.trim();
      const limit = raw === '' ? null : Number(raw);
      run(store.setColumnWipLimit(column.id, limit));
    });

    const move = (direction: 'up' | 'down') => {
      const button = el('button', {
        className: 'btn btn-ghost btn-icon btn-sm',
        attrs: {
          type: 'button',
          'data-action': direction === 'up' ? 'move-up' : 'move-down',
          'data-focus-key': key(direction),
          'aria-label': `Mover ${column.title} ${direction === 'up' ? 'a la izquierda' : 'a la derecha'}`,
          title: direction === 'up' ? 'Mover antes' : 'Mover después',
        },
      });
      button.append(createIcon(direction === 'up' ? 'arrow-up' : 'arrow-down'));
      button.disabled = direction === 'up' ? index === 0 : index === columns.length - 1;
      button.addEventListener('click', () => {
        if (run(store.moveColumn(column.id, direction === 'up' ? index - 1 : index + 1))) {
          onNotify(`Columna ${column.title} movida.`, 'info');
        }
      });
      return button;
    };

    const done = el('input', {
      attrs: {
        type: 'radio',
        name: 'done-column',
        value: column.id,
        'data-focus-key': key('done'),
      },
    });
    done.checked = column.isDone;
    done.addEventListener('change', () => {
      if (done.checked) run(store.setDoneColumn(column.id), `«${column.title}» es ahora la columna Hecho.`);
    });
    const doneLabel = el('label', { className: 'column-done' }, done, el('span', { text: 'Hecho' }));
    doneLabel.setAttribute('title', `Marcar ${column.title} como Hecho`);

    const removeHelpId = `remove-help-${column.id}`;
    const remove = el('button', {
      className: 'btn btn-ghost btn-sm btn-danger-text',
      text: 'Eliminar',
      attrs: {
        type: 'button',
        'data-action': 'remove',
        'data-focus-key': key('remove'),
        'aria-label': `Eliminar columna ${column.title}`,
      },
    });
    const children: Node[] = [title, wip, move('up'), move('down'), doneLabel, remove];
    if (column.isDone) {
      remove.disabled = true;
      remove.setAttribute('aria-describedby', removeHelpId);
      children.push(
        el('span', {
          className: 'field-hint column-help',
          text: 'La columna Hecho no se puede eliminar: marca otra como Hecho primero.',
          attrs: { id: removeHelpId },
        }),
      );
    }
    remove.addEventListener('click', () => {
      const count = activeCount(column.id);
      if (count === 0) {
        if (run(store.removeColumn(column.id), `Columna «${column.title}» eliminada.`)) removingId = null;
        return;
      }
      removingId = column.id;
      render();
      shell.element.querySelector<HTMLElement>('[data-role="move-target"]')?.focus();
    });

    const li = el('li', { className: 'manager-row column-row', attrs: { 'data-column-id': column.id } }, ...children);
    if (removingId === column.id) li.append(movePanel(column, columns));
    return li;
  };

  const movePanel = (column: Column, columns: readonly Column[]) => {
    const targets = columns.filter((candidate) => candidate.id !== column.id);
    const select = el('select', {
      className: 'select',
      attrs: { 'data-role': 'move-target', id: `move-target-${column.id}`, 'data-focus-key': `${column.id}:target` },
    });
    appendOptions(select, targets.map((target) => ({ value: target.id, label: target.title })));
    const confirm = el('button', {
      className: 'btn btn-sm btn-danger',
      text: 'Mover y eliminar',
      attrs: { type: 'button', 'data-action': 'confirm-remove' },
    });
    const cancel = el('button', {
      className: 'btn btn-sm',
      text: 'Cancelar',
      attrs: { type: 'button', 'data-action': 'cancel-remove' },
    });
    confirm.addEventListener('click', () => {
      if (run(store.removeColumn(column.id, select.value), `Columna «${column.title}» eliminada.`)) {
        removingId = null;
        render();
      }
    });
    cancel.addEventListener('click', () => {
      removingId = null;
      render();
      shell.element
        .querySelector<HTMLElement>(`[data-column-id="${column.id}"] [data-action="remove"]`)
        ?.focus();
    });
    return el(
      'div',
      { className: 'column-move-panel', attrs: { role: 'group', 'aria-label': `Mover tarjetas de ${column.title}` } },
      el('label', {
        text: `«${column.title}» tiene ${pluralize(activeCount(column.id), 'tarjeta', 'tarjetas')}. Mover a:`,
        attrs: { for: select.id },
      }),
      select,
      confirm,
      cancel,
    );
  };

  const addForm = () => {
    const input = el('input', {
      className: 'input',
      attrs: { type: 'text', id: 'new-column-title', 'data-role': 'new-column-title', autocomplete: 'off', placeholder: 'Nueva columna' },
    });
    const form = el(
      'form',
      { className: 'inline-form', attrs: { 'data-role': 'new-column-form', novalidate: '' } },
      el('label', { className: 'visually-hidden', text: 'Título de la nueva columna', attrs: { for: 'new-column-title' } }),
      input,
      el('button', { className: 'btn btn-sm btn-primary', text: 'Añadir columna', attrs: { type: 'submit' } }),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = input.value.trim();
      if (run(store.addColumn(input.value), `Columna «${title}» añadida.`)) {
        input.value = '';
      } else {
        shell.element.querySelector<HTMLInputElement>('[data-role="new-column-title"]')?.focus();
      }
    });
    return form;
  };

  function render(): void {
    const restoreFocus = shell.captureFocus();
    const columns = store.getColumns();
    if (removingId !== null && !columns.some((column) => column.id === removingId)) removingId = null;
    shell.body.replaceChildren(
      el(
        'ul',
        { className: 'manager-list', attrs: { 'aria-label': 'Columnas del tablero' } },
        ...columns.map((column, index) => row(column, index, columns)),
      ),
      addForm(),
    );
    restoreFocus();
  }

  store.subscribe(() => {
    if (shell.isOpen()) render();
  });

  return {
    element: shell.element,
    open: () => {
      removingId = null;
      shell.open(render);
    },
    close: shell.close,
  };
}
