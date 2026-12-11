import type { BoardStore } from '../../stores/index.ts';
import {
  DESCRIPTION_MAX_LENGTH,
  PRIORITIES,
  PRIORITY_LABELS,
  TEMPLATE_NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  isValidPriority,
} from '../../domain/index.ts';
import type { CardTemplate, Label } from '../../domain/index.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { cancelClosing, closeDialog, closeOnEscape, showDialog } from '../../lib/utils/dialog.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { watchScrollEdges } from '../../lib/utils/scroll-edges.ts';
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

function fieldTemplate(id: string, label: string, control: Template, hint?: Template): Template {
  return html`
    <div class="field">
      <label for="${id}">${label}</label>
      ${control}
      ${hint}
    </div>
  `;
}

function optionTemplate(value: string, label: string): Template {
  return html`<option value="${value}">${label}</option>`;
}

function templateFormTemplate(): Template {
  return html`
    <form class="template-form" novalidate>
      <h3 class="detail-heading" data-role="form-heading">Nueva plantilla</h3>
      <p class="form-error" id="${P}-form-error" role="alert" data-role="form-error" hidden></p>
      ${fieldTemplate(
        `${P}-name`,
        'Nombre de la plantilla',
        html`<input
          class="input"
          id="${P}-name"
          type="text"
          maxlength="${TEMPLATE_NAME_MAX_LENGTH}"
          autocomplete="off"
          data-role="name-input"
        />`,
      )}
      ${fieldTemplate(
        `${P}-card-title`,
        'Título de la tarjeta',
        html`<input
          class="input"
          id="${P}-card-title"
          type="text"
          maxlength="${TITLE_MAX_LENGTH}"
          autocomplete="off"
          data-role="title-input"
        />`,
      )}
      ${fieldTemplate(
        `${P}-desc`,
        'Descripción',
        html`<textarea
          class="textarea"
          id="${P}-desc"
          rows="3"
          maxlength="${DESCRIPTION_MAX_LENGTH}"
          data-role="description-input"
        ></textarea>`,
      )}
      ${fieldTemplate(
        `${P}-priority`,
        'Prioridad',
        html`<select class="select" id="${P}-priority" data-role="priority-input">
          ${PRIORITIES.map((value) => optionTemplate(value, PRIORITY_LABELS[value]))}
        </select>`,
      )}
      <div class="field">
        <span class="field-label">Etiquetas</span>
        <div class="template-labels" role="group" aria-label="Etiquetas"></div>
      </div>
      ${fieldTemplate(
        `${P}-subtasks`,
        'Subtareas (una por línea)',
        html`<textarea
          class="textarea"
          id="${P}-subtasks"
          rows="3"
          aria-describedby="${P}-subtasks-hint"
          data-role="subtasks-input"
        ></textarea>`,
        html`<span class="field-hint" id="${P}-subtasks-hint">Cada línea será una subtarea.</span>`,
      )}
      <div class="detail-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="save-template">Crear plantilla</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-edit" hidden>Cancelar edición</button>
      </div>
    </form>
  `;
}

function dialogTemplate(): Template {
  return html`
    <dialog class="dialog template-dialog" aria-labelledby="${P}-title">
      <div class="dialog-form">
        <div class="dialog-header">
          <h2 id="${P}-title">Plantillas de tarjeta</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close" aria-label="Cerrar">×</button>
        </div>
        <div class="dialog-body">
          ${fieldTemplate(
            `${P}-target`,
            'Crear tarjetas en la columna',
            html`<select class="select" id="${P}-target" data-role="target-column"></select>`,
          )}
          <ul class="template-list"></ul>
          <p class="detail-empty">No hay plantillas en este tablero. Crea la primera abajo.</p>
          ${templateFormTemplate()}
        </div>
      </div>
    </dialog>
  `;
}

function templateItemTemplate(template: CardTemplate): Template {
  return html`
    <li class="template-item" data-role="template-item" data-template-id="${template.id}">
      <div class="archive-info">
        <strong>${template.name}</strong>
        <span class="archive-meta">${template.title} · ${PRIORITY_LABELS[template.priority]} · ${template.subtasks.length} subtareas</span>
      </div>
      <div class="detail-actions">
        <button
          type="button"
          class="btn btn-sm"
          data-action="use-template"
          aria-label="Crear tarjeta desde la plantilla: ${template.name}"
        >Crear tarjeta</button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          data-action="edit-template"
          aria-label="Editar plantilla: ${template.name}"
        >Editar</button>
        <span data-slot="delete"></span>
      </div>
    </li>
  `;
}

function labelOptionTemplate(label: Label): Template {
  return html`
    <label class="template-label-option" data-role="label-option">
      <input type="checkbox" value="${label.id}" data-action="toggle-label" />
      <span class="label-chip label-${label.color}">${label.name}</span>
    </label>
  `;
}

export function createTemplateManager({ store, toast }: TemplateManagerProps): TemplateManagerHandle {
  const dialog = render<HTMLDialogElement>(dialogTemplate());

  // ---- form (persistent so typing survives store updates) --------------------------------
  const field = <T extends HTMLElement>(role: string): T => requireElement<T>(dialog, `[data-role="${role}"]`);
  const nameInput = field<HTMLInputElement>('name-input');
  const titleInput = field<HTMLInputElement>('title-input');
  const descInput = field<HTMLTextAreaElement>('description-input');
  const priorityInput = field<HTMLSelectElement>('priority-input');
  const subtasksInput = field<HTMLTextAreaElement>('subtasks-input');
  const formError = field<HTMLElement>('form-error');
  const formHeading = field<HTMLElement>('form-heading');
  const targetColumn = field<HTMLSelectElement>('target-column');
  const labelGroup = requireElement<HTMLElement>(dialog, '.template-labels');
  const list = requireElement<HTMLElement>(dialog, '.template-list');
  const empty = requireElement<HTMLElement>(dialog, '.detail-empty');
  const saveButton = requireElement<HTMLElement>(dialog, '[data-action="save-template"]');
  const cancelEdit = requireElement<HTMLElement>(dialog, '[data-action="cancel-edit"]');
  const closeButton = requireElement<HTMLElement>(dialog, '.dialog-header [data-action="close"]');
  priorityInput.value = 'medium';

  watchScrollEdges(requireElement<HTMLElement>(dialog, '.dialog-body'));
  let editingId: string | null = null;
  let selectedLabels = new Set<string>();
  let unsubscribe: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;

  const close = (): void => closeDialog(dialog);

  const showFormError = (message: string | null): void => {
    formError.textContent = message ?? '';
    formError.hidden = message === null;
    if (message === null) nameInput.removeAttribute('aria-describedby');
  };

  const renderLabels = (): void => {
    const labels = store.getLabels();
    if (labels.length === 0) {
      labelGroup.replaceChildren(
        renderFragment(html`<span class="field-hint">Este tablero aún no tiene etiquetas.</span>`),
      );
      return;
    }
    const fragment = renderFragment(html`${labels.map(labelOptionTemplate)}`);
    for (const box of fragment.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      box.checked = selectedLabels.has(box.value);
    }
    labelGroup.replaceChildren(fragment);
  };

  const renderColumns = (): void => {
    const previous = targetColumn.value;
    const columns = store.getColumns();
    targetColumn.replaceChildren(
      renderFragment(html`${columns.map((column) => optionTemplate(column.id, column.title))}`),
    );
    targetColumn.value = columns.some((column) => column.id === previous) ? previous : (columns[0]?.id ?? '');
  };

  const setFormMode = (template: CardTemplate | null): void => {
    editingId = template?.id ?? null;
    selectedLabels = new Set(template?.labelIds);
    nameInput.value = template?.name ?? '';
    titleInput.value = template?.title ?? '';
    descInput.value = template?.description ?? '';
    priorityInput.value = template?.priority ?? 'medium';
    subtasksInput.value = template?.subtasks.join('\n') ?? '';
    formHeading.textContent = template === null ? 'Nueva plantilla' : 'Editar plantilla';
    saveButton.textContent = template === null ? 'Crear plantilla' : 'Guardar plantilla';
    cancelEdit.hidden = template === null;
    showFormError(null);
    renderLabels();
  };

  const resetForm = (): void => setFormMode(null);

  const startEdit = (template: CardTemplate): void => {
    setFormMode(template);
    nameInput.focus();
  };

  const useTemplate = (template: CardTemplate): void => {
    const result = store.createTaskFromTemplate(template.id, targetColumn.value);
    if (!result.ok) return void toast.show(result.error.message, 'error');
    toast.show('Tarjeta creada desde la plantilla.', 'success');
    close();
  };

  const removeTemplate = (template: CardTemplate): void => {
    const result = store.removeTemplate(template.id);
    if (!result.ok) return void toast.show(result.error.message, 'error');
    if (editingId === template.id) resetForm();
    toast.show('Plantilla eliminada', 'info');
  };

  const renderItem = (template: CardTemplate): HTMLElement => {
    const item = render(templateItemTemplate(template));
    requireElement(item, '[data-slot="delete"]').replaceWith(
      createConfirmButton({
        label: 'Eliminar',
        ariaLabel: `Eliminar plantilla: ${template.name}`,
        action: 'delete-template',
        confirmLabel: 'Sí, eliminar',
        onConfirm: () => removeTemplate(template),
      }),
    );
    return item;
  };

  const renderList = (): void => {
    const templates = store.getTemplates();
    list.replaceChildren(...templates.map(renderItem));
    list.hidden = templates.length === 0;
    empty.hidden = templates.length > 0;
    renderColumns();
    if (editingId !== null && !templates.some((template) => template.id === editingId)) resetForm();
    else renderLabels();
  };

  const saveTemplate = (): void => {
    const priority = priorityInput.value;
    if (!isValidPriority(priority)) return;
    const input = {
      name: nameInput.value,
      title: titleInput.value,
      description: descInput.value,
      priority,
      labelIds: store.getLabels().filter((label) => selectedLabels.has(label.id)).map((label) => label.id),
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
  };

  const withTemplate = (action: (template: CardTemplate) => void) => (button: HTMLElement): void => {
    const id = button.closest<HTMLElement>('[data-template-id]')?.dataset.templateId;
    const template = store.getTemplates().find((candidate) => candidate.id === id);
    if (template !== undefined) action(template);
  };

  on(dialog, {
    close,
    'save-template': saveTemplate,
    'cancel-edit': resetForm,
    'use-template': withTemplate(useTemplate),
    'edit-template': withTemplate(startEdit),
  });
  on(
    dialog,
    {
      'toggle-label': (control) => {
        if (!(control instanceof HTMLInputElement)) return;
        if (control.checked) selectedLabels.add(control.value);
        else selectedLabels.delete(control.value);
      },
    },
    'change',
  );

  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  closeOnEscape(dialog);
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
      if (dialog.open && !cancelClosing(dialog)) return;
      restoreFocus ??= rememberFocus();
      resetForm();
      renderList();
      unsubscribe?.();
      unsubscribe = store.subscribe(renderList);
      showDialog(dialog);
      closeButton.focus();
    },
  };
}
