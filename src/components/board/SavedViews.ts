import type { BoardStore, SavedView } from '../../stores/index.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastType } from '../ui/Toast.ts';
import { html, on, render } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';

export interface SavedViewsProps {
  readonly store: BoardStore;
  readonly onNotify: (message: string, type?: ToastType) => void;
}

export interface SavedViewsHandle {
  readonly element: HTMLElement;
  sync: () => void;
}

let instance = 0;

/** "Vistas guardadas" block of the filters popover: save the current setup, apply, rename, delete. */
export function SavedViews({ store, onNotify }: SavedViewsProps): SavedViewsHandle {
  const uid = `saved-views-${++instance}`;
  const section = render(html`
    <section class="saved-views" aria-labelledby="${uid}-title">
      <h3 class="saved-title" id="${uid}-title">Vistas guardadas</h3>
      <ul class="saved-list"></ul>
      <div class="saved-save">
        <input
          class="input"
          id="${uid}-name"
          type="text"
          maxlength="40"
          autocomplete="off"
          placeholder="Nombre de la vista"
          aria-label="Nombre de la vista"
          data-role="view-name"
          data-action="view-name"
        />
        <p class="field-error" id="${uid}-error" role="alert" hidden></p>
        <button type="button" class="btn btn-outline btn-sm" data-action="save-view">Guardar vista actual</button>
      </div>
    </section>
  `);
  const list = requireElement<HTMLElement>(section, '.saved-list');
  const input = requireElement<HTMLInputElement>(section, '[data-role="view-name"]');
  const error = requireElement<HTMLElement>(section, '.saved-save .field-error');

  let renamingId: string | null = null;
  let renderedViews: readonly SavedView[] | null = null;
  let renderedRenaming: string | null = null;

  const viewIdOf = (element: HTMLElement): string => element.closest<HTMLElement>('[data-view-id]')?.dataset.viewId ?? '';

  const saveCurrent = (): void => {
    const result = store.saveCurrentView(input.value);
    if (!result.ok) {
      setFieldError(input, error, result.error.message);
      input.focus();
      return;
    }
    input.value = '';
    setFieldError(input, error, null);
    onNotify('Vista guardada.', 'success');
  };

  const commitRename = (renameInput: HTMLElement): void => {
    if (!(renameInput instanceof HTMLInputElement)) return;
    const renameError = requireElement<HTMLElement>(section, '[data-role="rename-error"]');
    const result = store.renameSavedView(viewIdOf(renameInput), renameInput.value);
    if (!result.ok) {
      setFieldError(renameInput, renameError, result.error.message);
      renameInput.focus();
      return;
    }
    renamingId = null;
    onNotify('Vista renombrada.', 'success');
    sync();
  };

  const cancelRename = (viewId: string): void => {
    renamingId = null;
    sync();
    section.querySelector<HTMLElement>(`[data-view-id="${CSS.escape(viewId)}"] [data-action="rename-view"]`)?.focus();
  };

  const startRename = (viewId: string): void => {
    renamingId = viewId;
    sync();
    section.querySelector<HTMLInputElement>('[data-role="rename-input"]')?.focus();
  };

  const applyView = (viewId: string): void => {
    const result = store.applySavedView(viewId);
    if (!result.ok) onNotify(result.error.message, 'error');
  };

  const deleteView = (viewId: string): void => {
    const result = store.deleteSavedView(viewId);
    if (!result.ok) onNotify(result.error.message, 'error');
    else onNotify('Vista eliminada.', 'info');
  };

  const viewItem = (view: SavedView): Template => html`
    <li class="saved-item" data-view-id="${view.id}">
      <button type="button" class="btn btn-ghost btn-sm saved-apply" aria-label="Aplicar vista: ${view.name}" data-action="apply-view">${view.name}</button>
      <div class="saved-actions">
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Renombrar vista: ${view.name}" data-action="rename-view">Renombrar</button>
        <span data-slot="delete"></span>
      </div>
    </li>
  `;

  const renameItem = (view: SavedView): Template => html`
    <li class="saved-item" data-view-id="${view.id}">
      <input
        class="input"
        type="text"
        maxlength="40"
        autocomplete="off"
        aria-label="Nuevo nombre para la vista ${view.name}"
        data-role="rename-input"
        data-action="rename-input"
      />
      <p class="field-error" id="${uid}-rename-error" role="alert" data-role="rename-error" hidden></p>
      <div class="saved-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="confirm-rename">Guardar</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-rename">Cancelar</button>
      </div>
    </li>
  `;

  const renderItem = (view: SavedView): HTMLElement => {
    const item = render(renamingId === view.id ? renameItem(view) : viewItem(view));
    if (renamingId === view.id) {
      requireElement<HTMLInputElement>(item, '[data-role="rename-input"]').value = view.name;
      return item;
    }
    requireElement<HTMLElement>(item, '[data-slot="delete"]').replaceWith(
      createConfirmButton({
        label: 'Eliminar',
        ariaLabel: `Eliminar vista: ${view.name}`,
        action: 'delete-view',
        confirmLabel: 'Sí, eliminar',
        onConfirm: () => deleteView(view.id),
      }),
    );
    return item;
  };

  function sync(): void {
    const views = store.getSavedViews();
    if (views === renderedViews && renamingId === renderedRenaming) return;
    renderedViews = views;
    renderedRenaming = renamingId;
    list.replaceChildren(...views.map(renderItem));
    list.hidden = views.length === 0;
  }

  on(section, {
    'save-view': saveCurrent,
    'apply-view': (button) => applyView(viewIdOf(button)),
    'rename-view': (button) => startRename(viewIdOf(button)),
    'confirm-rename': (button) =>
      commitRename(requireElement<HTMLElement>(button.closest('li') ?? section, '[data-role="rename-input"]')),
    'cancel-rename': (button) => cancelRename(viewIdOf(button)),
  });
  on(section, { 'view-name': () => setFieldError(input, error, null) }, 'input');
  on(
    section,
    {
      'view-name': (_input, event) => {
        if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') return;
        event.preventDefault();
        saveCurrent();
      },
      'rename-input': (renameInput, event) => {
        if (!(event instanceof KeyboardEvent)) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          commitRename(renameInput);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancelRename(viewIdOf(renameInput));
        }
      },
    },
    'keydown',
  );

  sync();
  return { element: section, sync };
}
