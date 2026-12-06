import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Column } from '../../domain/index.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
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
  /** Stops listening to the store; call once when the owner is torn down. */
  dispose: () => void;
}

type MoveDirection = 'up' | 'down';

const MOVE_LABELS: Readonly<Record<MoveDirection, { aria: string; title: string }>> = {
  up: { aria: 'a la izquierda', title: 'Mover antes' },
  down: { aria: 'a la derecha', title: 'Mover después' },
};

function moveButtonTemplate(column: Column, direction: MoveDirection): Template {
  const labels = MOVE_LABELS[direction];
  return html`
    <button
      type="button"
      class="btn btn-ghost btn-icon btn-sm"
      data-action="move-${direction}"
      data-focus-key="${column.id}:${direction}"
      aria-label="Mover ${column.title} ${labels.aria}"
      title="${labels.title}"
    ></button>
  `;
}

function movePanelTemplate(column: Column, targets: readonly Column[], cardCount: number): Template {
  const selectId = `move-target-${column.id}`;
  return html`
    <div class="column-move-panel" role="group" aria-label="Mover tarjetas de ${column.title}">
      <label for="${selectId}">«${column.title}» tiene ${pluralize(cardCount, 'tarjeta', 'tarjetas')}. Mover a:</label>
      <select class="select" id="${selectId}" data-role="move-target" data-focus-key="${column.id}:target">
        ${targets.map((target) => html`<option value="${target.id}">${target.title}</option>`)}
      </select>
      <button type="button" class="btn btn-sm btn-danger" data-action="confirm-remove">Mover y eliminar</button>
      <button type="button" class="btn btn-sm" data-action="cancel-remove">Cancelar</button>
    </div>
  `;
}

function columnRowTemplate(column: Column, movePanel: Template | null): Template {
  return html`
    <li class="manager-row column-row" data-column-id="${column.id}">
      <input
        type="text"
        class="input"
        data-role="column-title"
        data-action="rename-column"
        data-focus-key="${column.id}:title"
        aria-label="Nombre de la columna ${column.title}"
        autocomplete="off"
      />
      <input
        type="number"
        class="input wip-input"
        min="1"
        step="1"
        inputmode="numeric"
        placeholder="Sin límite"
        data-role="column-wip"
        data-action="set-wip"
        data-focus-key="${column.id}:wip"
        aria-label="Límite WIP de ${column.title}, vacío para sin límite"
      />
      ${moveButtonTemplate(column, 'up')} ${moveButtonTemplate(column, 'down')}
      <label class="column-done" title="Marcar ${column.title} como Hecho">
        <input type="radio" name="done-column" value="${column.id}" data-action="set-done" data-focus-key="${column.id}:done" />
        <span>Hecho</span>
      </label>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-danger-text"
        data-action="remove"
        data-focus-key="${column.id}:remove"
        aria-label="Eliminar columna ${column.title}"
      >Eliminar</button>
      ${column.isDone &&
      html`<span class="field-hint column-help" id="remove-help-${column.id}">La columna Hecho no se puede eliminar: marca otra como Hecho primero.</span>`}
      ${movePanel}
    </li>
  `;
}

const ADD_FORM_TEMPLATE = html`
  <form class="inline-form" data-role="new-column-form" data-action="add-column" novalidate>
    <label class="visually-hidden" for="new-column-title">Título de la nueva columna</label>
    <input
      type="text"
      class="input"
      id="new-column-title"
      data-role="new-column-title"
      autocomplete="off"
      placeholder="Nueva columna"
    />
    <button type="submit" class="btn btn-sm btn-primary">Añadir columna</button>
  </form>
`;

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
      renderBody();
    }
    return result.ok;
  };

  const activeCount = (columnId: string): number =>
    store.getColumnTasks(columnId).filter((task) => task.archivedAt === null).length;

  const renderRow = (column: Column, index: number, columns: readonly Column[]): HTMLElement => {
    const movePanel =
      removingId === column.id
        ? movePanelTemplate(column, columns.filter((candidate) => candidate.id !== column.id), activeCount(column.id))
        : null;
    const row = render(columnRowTemplate(column, movePanel));
    requireElement<HTMLInputElement>(row, '[data-role="column-title"]').value = column.title;
    requireElement<HTMLInputElement>(row, '[data-role="column-wip"]').value =
      column.wipLimit === null ? '' : String(column.wipLimit);
    requireElement<HTMLInputElement>(row, '[data-action="set-done"]').checked = column.isDone;

    const up = requireElement<HTMLButtonElement>(row, '[data-action="move-up"]');
    const down = requireElement<HTMLButtonElement>(row, '[data-action="move-down"]');
    up.append(createIcon('arrow-up'));
    down.append(createIcon('arrow-down'));
    up.disabled = index === 0;
    down.disabled = index === columns.length - 1;

    if (column.isDone) {
      const remove = requireElement<HTMLButtonElement>(row, ':scope > [data-action="remove"]');
      remove.disabled = true;
      remove.setAttribute('aria-describedby', `remove-help-${column.id}`);
    }
    return row;
  };

  function renderBody(): void {
    const restoreFocus = shell.captureFocus();
    const columns = store.getColumns();
    if (removingId !== null && !columns.some((column) => column.id === removingId)) removingId = null;
    const fragment = renderFragment(html`
      <ul class="manager-list" aria-label="Columnas del tablero"></ul>
      ${ADD_FORM_TEMPLATE}
    `);
    requireElement(fragment, 'ul').append(...columns.map((column, index) => renderRow(column, index, columns)));
    shell.body.replaceChildren(fragment);
    restoreFocus();
  }

  const columnOf = (element: HTMLElement): Column | undefined => {
    const id = element.closest<HTMLElement>('[data-column-id]')?.dataset.columnId;
    return store.getColumns().find((column) => column.id === id);
  };

  const moveColumn = (button: HTMLElement, direction: MoveDirection): void => {
    const column = columnOf(button);
    if (column === undefined) return;
    const index = store.getColumns().findIndex((candidate) => candidate.id === column.id);
    if (run(store.moveColumn(column.id, direction === 'up' ? index - 1 : index + 1))) {
      onNotify(`Columna ${column.title} movida.`, 'info');
    }
  };

  const requestRemoval = (button: HTMLElement): void => {
    const column = columnOf(button);
    if (column === undefined) return;
    if (activeCount(column.id) === 0) {
      if (run(store.removeColumn(column.id), `Columna «${column.title}» eliminada.`)) removingId = null;
      return;
    }
    removingId = column.id;
    renderBody();
    shell.element.querySelector<HTMLElement>('[data-role="move-target"]')?.focus();
  };

  const confirmRemoval = (button: HTMLElement): void => {
    const column = columnOf(button);
    const select = button.closest('.column-move-panel')?.querySelector('select');
    if (column === undefined || select === null || select === undefined) return;
    if (run(store.removeColumn(column.id, select.value), `Columna «${column.title}» eliminada.`)) {
      removingId = null;
      renderBody();
    }
  };

  const cancelRemoval = (button: HTMLElement): void => {
    const column = columnOf(button);
    removingId = null;
    renderBody();
    if (column === undefined) return;
    shell.element
      .querySelector<HTMLElement>(`[data-column-id="${CSS.escape(column.id)}"] [data-action="remove"]`)
      ?.focus();
  };

  const addColumn = (form: HTMLElement, event: Event): void => {
    event.preventDefault();
    const input = requireElement<HTMLInputElement>(form, '[data-role="new-column-title"]');
    if (run(store.addColumn(input.value), `Columna «${input.value.trim()}» añadida.`)) {
      input.value = '';
    } else {
      shell.element.querySelector<HTMLInputElement>('[data-role="new-column-title"]')?.focus();
    }
  };

  on(shell.body, {
    'move-up': (button) => moveColumn(button, 'up'),
    'move-down': (button) => moveColumn(button, 'down'),
    remove: requestRemoval,
    'confirm-remove': confirmRemoval,
    'cancel-remove': cancelRemoval,
  });
  on(
    shell.body,
    {
      'rename-column': (control) => {
        const column = columnOf(control);
        if (column === undefined || !(control instanceof HTMLInputElement)) return;
        if (!run(store.renameColumn(column.id, control.value), 'Columna renombrada.')) control.value = column.title;
      },
      'set-wip': (control) => {
        const column = columnOf(control);
        if (column === undefined || !(control instanceof HTMLInputElement)) return;
        const raw = control.value.trim();
        run(store.setColumnWipLimit(column.id, raw === '' ? null : Number(raw)));
      },
      'set-done': (control) => {
        const column = columnOf(control);
        if (column === undefined || !(control instanceof HTMLInputElement) || !control.checked) return;
        run(store.setDoneColumn(column.id), `«${column.title}» es ahora la columna Hecho.`);
      },
    },
    'change',
  );
  on(shell.body, { 'add-column': addColumn }, 'submit');

  const unsubscribe = store.subscribe(() => {
    if (shell.isOpen()) renderBody();
  });

  return {
    element: shell.element,
    open: () => {
      removingId = null;
      shell.open(renderBody);
    },
    close: shell.close,
    dispose: unsubscribe,
  };
}
