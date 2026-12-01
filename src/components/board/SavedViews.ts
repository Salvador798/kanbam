import type { BoardStore, SavedView } from '../../stores/index.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastType } from '../ui/Toast.ts';
import { el, setFieldError } from '../../lib/utils/dom.ts';

export interface SavedViewsProps {
  readonly store: BoardStore;
  readonly onNotify: (message: string, type?: ToastType) => void;
}

export interface SavedViewsHandle {
  readonly element: HTMLElement;
  sync: () => void;
}

let instance = 0;

function actionButton(label: string, action: string, ariaLabel?: string, className = 'btn btn-ghost btn-sm'): HTMLButtonElement {
  const button = el('button', {
    className,
    text: label,
    attrs: { type: 'button', ...(ariaLabel === undefined ? {} : { 'aria-label': ariaLabel }) },
  });
  button.dataset.action = action;
  return button;
}

/** "Vistas guardadas" block of the filters popover: save the current setup, apply, rename, delete. */
export function SavedViews({ store, onNotify }: SavedViewsProps): SavedViewsHandle {
  const uid = `saved-views-${++instance}`;
  const section = el('section', { className: 'saved-views', attrs: { 'aria-labelledby': `${uid}-title` } });
  const list = el('ul', { className: 'saved-list' });
  const input = el('input', {
    className: 'input',
    attrs: { id: `${uid}-name`, type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'Nombre de la vista', 'aria-label': 'Nombre de la vista' },
  });
  input.dataset.role = 'view-name';
  const error = el('p', { className: 'field-error', attrs: { id: `${uid}-error`, role: 'alert' } });
  error.hidden = true;
  const save = actionButton('Guardar vista actual', 'save-view', undefined, 'btn btn-outline btn-sm');

  let renamingId: string | null = null;
  let renderedViews: readonly SavedView[] | null = null;
  let renderedRenaming: string | null = null;

  const doSave = (): void => {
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
  save.addEventListener('click', doSave);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    doSave();
  });
  input.addEventListener('input', () => setFieldError(input, error, null));

  const renderItem = (view: SavedView): HTMLElement => {
    const item = el('li', { className: 'saved-item' });
    item.dataset.viewId = view.id;
    if (renamingId === view.id) {
      const rename = el('input', {
        className: 'input',
        attrs: { type: 'text', maxlength: '40', autocomplete: 'off', 'aria-label': `Nuevo nombre para la vista ${view.name}` },
      });
      rename.dataset.role = 'rename-input';
      rename.value = view.name;
      const renameError = el('p', { className: 'field-error', attrs: { id: `${uid}-rename-error`, role: 'alert' } });
      renameError.hidden = true;
      const confirm = actionButton('Guardar', 'confirm-rename', undefined, 'btn btn-primary btn-sm');
      const cancel = actionButton('Cancelar', 'cancel-rename');
      const commit = (): void => {
        const result = store.renameSavedView(view.id, rename.value);
        if (!result.ok) {
          setFieldError(rename, renameError, result.error.message);
          rename.focus();
          return;
        }
        renamingId = null;
        onNotify('Vista renombrada.', 'success');
        sync();
      };
      confirm.addEventListener('click', commit);
      cancel.addEventListener('click', () => {
        renamingId = null;
        sync();
        section.querySelector<HTMLElement>(`[data-view-id="${view.id}"] [data-action="rename-view"]`)?.focus();
      });
      rename.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel.click();
        }
      });
      item.append(rename, renameError, el('div', { className: 'saved-actions' }, confirm, cancel));
      return item;
    }
    const apply = actionButton(view.name, 'apply-view', `Aplicar vista: ${view.name}`, 'btn btn-ghost btn-sm saved-apply');
    apply.addEventListener('click', () => {
      const result = store.applySavedView(view.id);
      if (!result.ok) onNotify(result.error.message, 'error');
    });
    const rename = actionButton('Renombrar', 'rename-view', `Renombrar vista: ${view.name}`);
    rename.addEventListener('click', () => {
      renamingId = view.id;
      sync();
      section.querySelector<HTMLInputElement>('[data-role="rename-input"]')?.focus();
    });
    const remove = createConfirmButton({
      label: 'Eliminar',
      ariaLabel: `Eliminar vista: ${view.name}`,
      action: 'delete-view',
      confirmLabel: 'Sí, eliminar',
      onConfirm: () => {
        const result = store.deleteSavedView(view.id);
        if (!result.ok) onNotify(result.error.message, 'error');
        else onNotify('Vista eliminada.', 'info');
      },
    });
    item.append(apply, el('div', { className: 'saved-actions' }, rename, remove));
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

  section.append(
    el('h3', { className: 'saved-title', text: 'Vistas guardadas', attrs: { id: `${uid}-title` } }),
    list,
    el('div', { className: 'saved-save' }, input, error, save),
  );
  sync();
  return { element: section, sync };
}
