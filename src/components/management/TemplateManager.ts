import type { BoardStore } from '../../stores/index.ts';
import {
  DESCRIPTION_MAX_LENGTH,
  PRIORITIES,
  PRIORITY_LABELS,
  TEMPLATE_NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  isValidPriority,
} from '../../domain/index.ts';
import type { CardTemplate } from '../../domain/index.ts';
import { appendOptions, el } from '../../lib/utils/dom.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastOptions, ToastType } from '../ui/Toast.ts';

export interface TemplateManagerProps {
  readonly store: BoardStore;
  readonly toast: { show(message: string, type?: ToastType, options?: ToastOptions): void };
}

export interface TemplateManagerHandle {
  readonly element: HTMLDialogElement;
  open(): void;
}

const P = 'template-manager';

function role<T extends HTMLElement>(element: T, name: string): T {
  element.dataset.role = name;
  return element;
}

export function createTemplateManager({ store, toast }: TemplateManagerProps): TemplateManagerHandle {
  const dialog = el('dialog', { className: 'dialog template-dialog', attrs: { 'aria-labelledby': `${P}-title` } });

  // ---- form (persistent so typing survives store updates) --------------------------------
  const nameInput = role(
    el('input', { className: 'input', attrs: { id: `${P}-name`, type: 'text', maxlength: String(TEMPLATE_NAME_MAX_LENGTH), autocomplete: 'off' } }),
    'name-input',
  );
  const titleInput = role(
    el('input', { className: 'input', attrs: { id: `${P}-card-title`, type: 'text', maxlength: String(TITLE_MAX_LENGTH), autocomplete: 'off' } }),
    'title-input',
  );
  const descInput = role(
    el('textarea', { className: 'textarea', attrs: { id: `${P}-desc`, rows: '3', maxlength: String(DESCRIPTION_MAX_LENGTH) } }),
    'description-input',
  );
  const priorityInput = role(el('select', { className: 'select', attrs: { id: `${P}-priority` } }), 'priority-input');
  appendOptions(priorityInput, PRIORITIES.map((value) => ({ value, label: PRIORITY_LABELS[value] })));
  priorityInput.value = 'medium';
  const subtasksInput = role(
    el('textarea', { className: 'textarea', attrs: { id: `${P}-subtasks`, rows: '3', 'aria-describedby': `${P}-subtasks-hint` } }),
    'subtasks-input',
  );
  const labelGroup = el('div', { className: 'template-labels', attrs: { role: 'group', 'aria-label': 'Etiquetas' } });
  const formError = role(el('p', { className: 'form-error', attrs: { id: `${P}-form-error`, role: 'alert' } }), 'form-error');
  formError.hidden = true;
  const formHeading = el('h3', { className: 'detail-heading', text: 'Nueva plantilla' });
  const saveButton = el('button', { className: 'btn btn-primary btn-sm', text: 'Crear plantilla', attrs: { type: 'button' } });
  saveButton.dataset.action = 'save-template';
  const cancelEdit = el('button', { className: 'btn btn-ghost btn-sm', text: 'Cancelar edición', attrs: { type: 'button' } });
  cancelEdit.dataset.action = 'cancel-edit';
  cancelEdit.hidden = true;

  const targetColumn = role(el('select', { className: 'select', attrs: { id: `${P}-target` } }), 'target-column');
  const list = el('ul', { className: 'template-list' });
  const empty = el('p', { className: 'detail-empty', text: 'No hay plantillas en este tablero. Crea la primera abajo.' });

  const closeButton = el('button', { className: 'btn btn-ghost btn-sm', text: '×', attrs: { type: 'button', 'aria-label': 'Cerrar' } });
  closeButton.dataset.action = 'close';

  const field = (id: string, label: string, control: HTMLElement, hintId?: string, hint?: string): HTMLElement =>
    el('div', { className: 'field' }, el('label', { text: label, attrs: { for: id } }), control,
      ...(hintId === undefined || hint === undefined ? [] : [el('span', { className: 'field-hint', text: hint, attrs: { id: hintId } })]));

  dialog.append(
    el(
      'div',
      { className: 'dialog-form' },
      el('div', { className: 'dialog-header' }, el('h2', { text: 'Plantillas de tarjeta', attrs: { id: `${P}-title` } }), closeButton),
      el(
        'div',
        { className: 'dialog-body' },
        field(`${P}-target`, 'Crear tarjetas en la columna', targetColumn),
        list,
        empty,
        el(
          'form',
          { className: 'template-form', attrs: { novalidate: '' } },
          formHeading,
          formError,
          field(`${P}-name`, 'Nombre de la plantilla', nameInput),
          field(`${P}-card-title`, 'Título de la tarjeta', titleInput),
          field(`${P}-desc`, 'Descripción', descInput),
          field(`${P}-priority`, 'Prioridad', priorityInput),
          el('div', { className: 'field' }, el('span', { className: 'field-label', text: 'Etiquetas' }), labelGroup),
          field(`${P}-subtasks`, 'Subtareas (una por línea)', subtasksInput, `${P}-subtasks-hint`, 'Cada línea será una subtarea.'),
          el('div', { className: 'detail-actions' }, saveButton, cancelEdit),
        ),
      ),
    ),
  );

  let editingId: string | null = null;
  let selectedLabels = new Set<string>();
  let unsubscribe: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;

  const close = (): void => {
    if (dialog.open) dialog.close();
  };
  closeButton.addEventListener('click', close);

  const showFormError = (message: string | null): void => {
    formError.textContent = message ?? '';
    formError.hidden = message === null;
    if (message === null) nameInput.removeAttribute('aria-describedby');
  };

  const renderLabels = (): void => {
    const labels = store.getLabels();
    if (labels.length === 0) {
      labelGroup.replaceChildren(el('span', { className: 'field-hint', text: 'Este tablero aún no tiene etiquetas.' }));
      return;
    }
    labelGroup.replaceChildren(
      ...labels.map((label) => {
        const box = el('input', { attrs: { type: 'checkbox', value: label.id } });
        box.checked = selectedLabels.has(label.id);
        box.addEventListener('change', () => {
          if (box.checked) selectedLabels.add(label.id);
          else selectedLabels.delete(label.id);
        });
        const wrap = el('label', { className: 'template-label-option' }, box, el('span', { className: `label-chip label-${label.color}`, text: label.name }));
        wrap.dataset.role = 'label-option';
        return wrap;
      }),
    );
  };

  const renderColumns = (): void => {
    const previous = targetColumn.value;
    targetColumn.replaceChildren();
    const columns = store.getColumns();
    appendOptions(targetColumn, columns.map((column) => ({ value: column.id, label: column.title })));
    targetColumn.value = columns.some((column) => column.id === previous) ? previous : (columns[0]?.id ?? '');
  };

  const resetForm = (): void => {
    editingId = null;
    selectedLabels = new Set();
    nameInput.value = '';
    titleInput.value = '';
    descInput.value = '';
    priorityInput.value = 'medium';
    subtasksInput.value = '';
    formHeading.textContent = 'Nueva plantilla';
    saveButton.textContent = 'Crear plantilla';
    cancelEdit.hidden = true;
    showFormError(null);
    renderLabels();
  };

  const startEdit = (template: CardTemplate): void => {
    editingId = template.id;
    selectedLabels = new Set(template.labelIds);
    nameInput.value = template.name;
    titleInput.value = template.title;
    descInput.value = template.description;
    priorityInput.value = template.priority;
    subtasksInput.value = template.subtasks.join('\n');
    formHeading.textContent = 'Editar plantilla';
    saveButton.textContent = 'Guardar plantilla';
    cancelEdit.hidden = false;
    showFormError(null);
    renderLabels();
    nameInput.focus();
  };

  const useTemplate = (template: CardTemplate): void => {
    const result = store.createTaskFromTemplate(template.id, targetColumn.value);
    if (!result.ok) return void toast.show(result.error.message, 'error');
    toast.show('Tarjeta creada desde la plantilla.', 'success');
    close();
  };

  const renderItem = (template: CardTemplate): HTMLElement => {
    const useButton = el('button', {
      className: 'btn btn-sm',
      text: 'Crear tarjeta',
      attrs: { type: 'button', 'aria-label': `Crear tarjeta desde la plantilla: ${template.name}` },
    });
    useButton.dataset.action = 'use-template';
    useButton.addEventListener('click', () => useTemplate(template));
    const edit = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Editar',
      attrs: { type: 'button', 'aria-label': `Editar plantilla: ${template.name}` },
    });
    edit.dataset.action = 'edit-template';
    edit.addEventListener('click', () => startEdit(template));
    const remove = createConfirmButton({
      label: 'Eliminar',
      ariaLabel: `Eliminar plantilla: ${template.name}`,
      action: 'delete-template',
      confirmLabel: 'Sí, eliminar',
      onConfirm: () => {
        const result = store.removeTemplate(template.id);
        if (!result.ok) return void toast.show(result.error.message, 'error');
        if (editingId === template.id) resetForm();
        toast.show('Plantilla eliminada', 'info');
      },
    });
    const item = el(
      'li',
      { className: 'template-item' },
      el(
        'div',
        { className: 'archive-info' },
        el('strong', { text: template.name }),
        el('span', {
          className: 'archive-meta',
          text: `${template.title} · ${PRIORITY_LABELS[template.priority]} · ${template.subtasks.length} subtareas`,
        }),
      ),
      el('div', { className: 'detail-actions' }, useButton, edit, remove),
    );
    item.dataset.role = 'template-item';
    return item;
  };

  const render = (): void => {
    const templates = store.getTemplates();
    list.replaceChildren(...templates.map(renderItem));
    list.hidden = templates.length === 0;
    empty.hidden = templates.length > 0;
    renderColumns();
    if (editingId !== null && !templates.some((template) => template.id === editingId)) resetForm();
    else renderLabels();
  };

  saveButton.addEventListener('click', () => {
    const priority = priorityInput.value;
    if (!isValidPriority(priority)) return;
    const labelIds = store.getLabels().filter((label) => selectedLabels.has(label.id)).map((label) => label.id);
    const input = {
      name: nameInput.value,
      title: titleInput.value,
      description: descInput.value,
      priority,
      labelIds,
      subtasks: subtasksInput.value.split('\n').map((line) => line.trim()).filter((line) => line !== ''),
    };
    const result = editingId === null ? store.addTemplate(input) : store.updateTemplate(editingId, input);
    if (!result.ok) {
      showFormError(result.error.message);
      nameInput.setAttribute('aria-describedby', formError.id);
      return;
    }
    const wasEditing = editingId !== null;
    resetForm();
    toast.show(wasEditing ? 'Plantilla guardada' : 'Plantilla creada', 'success');
  });
  cancelEdit.addEventListener('click', resetForm);

  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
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
      if (dialog.open) return;
      restoreFocus = rememberFocus();
      resetForm();
      render();
      unsubscribe = store.subscribe(render);
      dialog.showModal();
      closeButton.focus();
    },
  };
}
