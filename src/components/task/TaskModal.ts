import type { BoardStore, StoreResult } from '../../stores/index.ts';
import {
  DEFAULT_TAG_SUGGESTIONS,
  DESCRIPTION_MAX_LENGTH,
  PRIORITIES,
  PRIORITY_LABELS,
  SUBTASK_TITLE_MAX_LENGTH,
  TAG_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  isValidColumnId,
  isValidPriority,
  validateDescription,
  validateDueDate,
  validateSubtaskTitle,
  validateTaskTitle,
} from '../../domain/index.ts';
import type { ColumnId, Subtask, Task } from '../../domain/index.ts';
import { html, on, render, renderFragment } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';
import { cancelClosing, closeDialog, closeOnEscape, showDialog } from '../../lib/utils/dialog.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { watchScrollEdges } from '../../lib/utils/scroll-edges.ts';
import { addTagsFromText, labelsOf, removeTag } from '../../stores/selectors/view-model.ts';

export interface TaskModalHandle {
  element: HTMLDialogElement;
  openCreate: (defaultColumn?: ColumnId) => void;
  openEdit: (task: Task) => void;
  close: () => void;
  isOpen: () => boolean;
}

export interface TaskModalProps {
  store: BoardStore;
  onSaved?: (mode: 'create' | 'edit') => void;
}

interface DraftSubtask {
  readonly id: string;
  readonly title: string;
  readonly completed: boolean;
}

interface SelectOption {
  readonly value: string;
  readonly label: string;
}

type FieldName = 'title' | 'description' | 'tags' | 'dueDate' | 'subtasks';

// ---- templates -------------------------------------------------------------------------

function optionsTemplate(options: readonly SelectOption[]): Template {
  return html`${options.map((option) => html`<option value="${option.value}">${option.label}</option>`)}`;
}

const priorityOptions: readonly SelectOption[] = PRIORITIES.map((value) => ({
  value,
  label: PRIORITY_LABELS[value],
}));

function taskDialogTemplate(): Template {
  return html`
    <dialog class="dialog task-dialog" aria-labelledby="task-dialog-title">
      <form class="dialog-form" data-action="save-task" novalidate>
        <div class="dialog-header">
          <h2 id="task-dialog-title">Nueva tarjeta</h2>
          <button class="btn btn-ghost btn-sm" type="button" data-action="close" aria-label="Cerrar">×</button>
        </div>

        <div class="dialog-body">
          <p class="form-error" id="task-form-error" role="alert" hidden></p>

          <div class="field" data-role="template-field" hidden>
            <label for="task-template-input">Desde plantilla</label>
            <select id="task-template-input" class="select" name="template" data-action="select-template"></select>
          </div>

          <div class="field">
            <label for="task-title-input">Título <span aria-hidden="true">*</span></label>
            <input id="task-title-input" class="input" name="title" type="text" autocomplete="off"
              maxlength="${TITLE_MAX_LENGTH}" required aria-required="true"
              placeholder="Ej. Ajustar diseño en móvil" data-action="input-title" />
            <span class="field-error" id="task-title-error" hidden></span>
          </div>

          <div class="field">
            <label for="task-desc-input">Descripción</label>
            <textarea id="task-desc-input" class="textarea" name="description" rows="3"
              maxlength="${DESCRIPTION_MAX_LENGTH}" placeholder="Detalles opcionales..."
              data-action="input-description"></textarea>
            <span class="field-error" id="task-desc-error" hidden></span>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="task-priority-input">Prioridad</label>
              <select id="task-priority-input" class="select" name="priority">${optionsTemplate(priorityOptions)}</select>
            </div>
            <div class="field">
              <label for="task-column-input">Columna</label>
              <select id="task-column-input" class="select" name="columnId"></select>
            </div>
          </div>

          <div class="field">
            <label for="task-due-input">Fecha límite (opcional)</label>
            <input id="task-due-input" class="input" name="dueDate" type="date" data-action="input-due" />
            <span class="field-error" id="task-due-error" hidden></span>
          </div>

          <div class="field" role="group" aria-labelledby="task-tags-label">
            <span class="field-label" id="task-tags-label">Etiquetas</span>
            <ul class="chip-list" data-role="chips" aria-label="Etiquetas seleccionadas"></ul>
            <div class="tag-entry">
              <input id="task-tag-input" class="input" type="text" autocomplete="off"
                maxlength="${TAG_MAX_LENGTH}" aria-label="Nueva etiqueta"
                placeholder="Escribe una etiqueta y pulsa Enter" data-action="tag-key" />
              <button class="btn btn-sm" type="button" data-action="add-tag">Añadir</button>
            </div>
            <div class="tag-suggestions" role="group" aria-label="Etiquetas sugeridas" data-role="suggestions"></div>
            <span class="field-error" id="task-tags-error" hidden></span>
          </div>

          <fieldset class="field subtasks">
            <legend>Subtareas <span data-role="subtask-count"></span></legend>
            <ul class="subtask-list" data-role="subtasks"></ul>
            <div class="tag-entry">
              <input id="task-subtask-input" class="input" type="text" autocomplete="off"
                maxlength="${SUBTASK_TITLE_MAX_LENGTH}" aria-label="Nueva subtarea"
                placeholder="Añadir subtarea y pulsar Enter" data-action="subtask-key" />
              <button class="btn btn-sm" type="button" data-action="add-subtask">Añadir</button>
            </div>
            <span class="field-hint" data-role="subtask-hint" hidden>
              En una tarjeta existente, los cambios en subtareas se guardan al instante.
            </span>
            <span class="field-error" id="task-subtasks-error" hidden></span>
          </fieldset>
        </div>

        <div class="dialog-actions">
          <button class="btn" type="button" data-action="close">Cancelar</button>
          <button class="btn btn-primary" type="submit" data-role="submit-btn">Crear tarjeta</button>
        </div>
      </form>
    </dialog>
  `;
}

function chipTemplate(tag: string): Template {
  return html`
    <li class="chip">
      <span>${tag}</span>
      <button class="chip-remove" type="button" aria-label="Quitar etiqueta ${tag}"
        data-action="remove-tag" data-tag="${tag}">×</button>
    </li>
  `;
}

function suggestionTemplate(tag: string): Template {
  return html`
    <button class="btn btn-ghost btn-sm suggestion" type="button" aria-label="Añadir etiqueta ${tag}"
      data-action="add-suggestion" data-tag="${tag}">+ ${tag}</button>
  `;
}

function subtaskRowTemplate(subtask: Subtask | DraftSubtask): Template {
  const rowClass = subtask.completed ? 'subtask-row is-done' : 'subtask-row';
  return html`
    <li class="${rowClass}" data-subtask-id="${subtask.id}">
      <input type="checkbox" aria-label="Completar subtarea: ${subtask.title}" data-action="toggle-subtask" />
      <input class="input subtask-title" type="text" aria-label="Título de la subtarea"
        maxlength="${SUBTASK_TITLE_MAX_LENGTH}" value="${subtask.title}"
        data-action="rename-subtask" />
      <button class="btn btn-ghost btn-sm" type="button" aria-label="Quitar subtarea: ${subtask.title}"
        data-action="remove-subtask">Quitar</button>
    </li>
  `;
}

/** Backdrop click closes the dialog, but not when a text-selection drag ends outside the card. */
function closeOnBackdropPress(dialog: HTMLDialogElement, close: () => void): void {
  let pressedOnBackdrop = false;
  dialog.addEventListener('mousedown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOnBackdrop) close();
    pressedOnBackdrop = false;
  });
}

// ---- task form -------------------------------------------------------------------------

export function createTaskModal({ store, onSaved }: TaskModalProps): TaskModalHandle {
  const dialog = render<HTMLDialogElement>(taskDialogTemplate());
  const query = <T extends Element>(selector: string): T => requireElement<T>(dialog, selector);

  watchScrollEdges(query<HTMLElement>('.dialog-body'));
  const heading = query<HTMLHeadingElement>('#task-dialog-title');
  const form = query<HTMLFormElement>('form');
  const formError = query<HTMLParagraphElement>('#task-form-error');
  const templateField = query<HTMLDivElement>('[data-role="template-field"]');
  const templateInput = query<HTMLSelectElement>('#task-template-input');
  const titleInput = query<HTMLInputElement>('#task-title-input');
  const descInput = query<HTMLTextAreaElement>('#task-desc-input');
  const priorityInput = query<HTMLSelectElement>('#task-priority-input');
  const columnInput = query<HTMLSelectElement>('#task-column-input');
  const dueInput = query<HTMLInputElement>('#task-due-input');
  const tagInput = query<HTMLInputElement>('#task-tag-input');
  const chipList = query<HTMLUListElement>('[data-role="chips"]');
  const suggestions = query<HTMLDivElement>('[data-role="suggestions"]');
  const subtaskList = query<HTMLUListElement>('[data-role="subtasks"]');
  const subtaskInput = query<HTMLInputElement>('#task-subtask-input');
  const subtaskCount = query<HTMLSpanElement>('[data-role="subtask-count"]');
  const subtaskHint = query<HTMLSpanElement>('[data-role="subtask-hint"]');
  const submitBtn = query<HTMLButtonElement>('[data-role="submit-btn"]');

  const fields: Record<FieldName, { control: HTMLElement; error: HTMLElement }> = {
    title: { control: titleInput, error: query('#task-title-error') },
    description: { control: descInput, error: query('#task-desc-error') },
    tags: { control: tagInput, error: query('#task-tags-error') },
    dueDate: { control: dueInput, error: query('#task-due-error') },
    subtasks: { control: subtaskInput, error: query('#task-subtasks-error') },
  };

  let editingTaskId: string | null = null;
  let tags: readonly string[] = [];
  let draftSubtasks: readonly DraftSubtask[] = [];
  let draftSeq = 0;
  let restoreFocus: (() => void) | null = null;

  const setError = (field: FieldName, message: string | null): void =>
    setFieldError(fields[field].control, fields[field].error, message);

  const setFormError = (message: string | null): void => {
    formError.textContent = message ?? '';
    formError.hidden = message === null;
  };

  const clearErrors = (): void => {
    (Object.keys(fields) as FieldName[]).forEach((field) => setError(field, null));
    setFormError(null);
  };

  /** Returns an error message to display, or null when applied. */
  const outcome = (result: StoreResult): string | null => (result.ok ? null : result.error.message);

  // ---- selects ---------------------------------------------------------------------------

  /** Columns are dynamic: the select is rebuilt from the active board on every open. */
  const renderColumnOptions = (): void => {
    columnInput.replaceChildren(
      renderFragment(
        optionsTemplate(store.getColumns().map((column) => ({ value: column.id, label: column.title }))),
      ),
    );
  };
  renderColumnOptions();

  /** Template choices are rebuilt on every create-mode open; hidden when the board has none. */
  const renderTemplateOptions = (): void => {
    const templates = store.getTemplates();
    templateInput.replaceChildren(
      renderFragment(
        optionsTemplate([
          { value: '', label: 'Sin plantilla' },
          ...templates.map((template) => ({ value: template.id, label: template.name })),
        ]),
      ),
    );
    templateField.hidden = templates.length === 0;
  };

  // ---- tags ------------------------------------------------------------------------------

  const renderTags = (): void => {
    chipList.replaceChildren(renderFragment(html`${tags.map(chipTemplate)}`));
    const lowered = tags.map((tag) => tag.toLowerCase());
    const available = DEFAULT_TAG_SUGGESTIONS.filter((tag) => !lowered.includes(tag.toLowerCase()));
    suggestions.replaceChildren(renderFragment(html`${available.map(suggestionTemplate)}`));
  };

  const commitTags = (raw: string): boolean => {
    const parsed = addTagsFromText(tags, raw);
    if (parsed.error !== null) {
      setError('tags', parsed.error);
      return false;
    }
    setError('tags', null);
    tags = parsed.tags;
    renderTags();
    return true;
  };

  const commitTagInput = (): void => {
    if (tagInput.value.trim() === '') return;
    if (commitTags(tagInput.value)) tagInput.value = '';
  };

  // ---- subtasks --------------------------------------------------------------------------

  const currentSubtasks = (): readonly Subtask[] => {
    if (editingTaskId === null) return draftSubtasks;
    return store.getBoard().tasks.find((task) => task.id === editingTaskId)?.subtasks ?? [];
  };

  const addSubtask = (title: string): string | null => {
    if (editingTaskId !== null) return outcome(store.addSubtask(editingTaskId, title));
    const valid = validateSubtaskTitle(title);
    if (!valid.ok) return valid.error.message;
    draftSeq += 1;
    draftSubtasks = [...draftSubtasks, { id: `draft-${draftSeq}`, title: valid.value, completed: false }];
    return null;
  };

  const toggleSubtask = (id: string): string | null => {
    if (editingTaskId !== null) return outcome(store.toggleSubtask(editingTaskId, id));
    draftSubtasks = draftSubtasks.map((s) => (s.id === id ? { ...s, completed: !s.completed } : s));
    return null;
  };

  const renameSubtask = (id: string, title: string): string | null => {
    if (editingTaskId !== null) return outcome(store.renameSubtask(editingTaskId, id, title));
    const valid = validateSubtaskTitle(title);
    if (!valid.ok) return valid.error.message;
    draftSubtasks = draftSubtasks.map((s) => (s.id === id ? { ...s, title: valid.value } : s));
    return null;
  };

  const removeSubtask = (id: string): string | null => {
    if (editingTaskId !== null) return outcome(store.removeSubtask(editingTaskId, id));
    draftSubtasks = draftSubtasks.filter((s) => s.id !== id);
    return null;
  };

  const updateSubtaskCount = (): void => {
    const subtasks = currentSubtasks();
    const done = subtasks.filter((s) => s.completed).length;
    subtaskCount.textContent = subtasks.length === 0 ? '' : `(${done}/${subtasks.length})`;
  };

  const renderSubtasks = (): void => {
    const subtasks = currentSubtasks();
    subtaskList.replaceChildren(renderFragment(html`${subtasks.map(subtaskRowTemplate)}`));
    const checkboxes = subtaskList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    subtasks.forEach((subtask, index) => {
      const checkbox = checkboxes[index];
      if (checkbox !== undefined) checkbox.checked = subtask.completed;
    });
    updateSubtaskCount();
  };

  const commitSubtaskInput = (): void => {
    if (subtaskInput.value.trim() === '') {
      setError('subtasks', 'Escribe el título de la subtarea.');
      return;
    }
    const error = addSubtask(subtaskInput.value);
    setError('subtasks', error);
    if (error === null) {
      subtaskInput.value = '';
      renderSubtasks();
    }
    subtaskInput.focus();
  };

  const subtaskIdOf = (element: HTMLElement): string => element.closest<HTMLElement>('[data-subtask-id]')?.dataset.subtaskId ?? '';

  const applyTemplate = (): void => {
    const template = store.getTemplates().find((candidate) => candidate.id === templateInput.value);
    if (template === undefined || editingTaskId !== null) return;
    titleInput.value = template.title;
    descInput.value = template.description;
    priorityInput.value = template.priority;
    tags = labelsOf({ labelIds: template.labelIds }, store.getLabels()).map((label) => label.name);
    draftSubtasks = template.subtasks.map((title) => {
      draftSeq += 1;
      return { id: `draft-${draftSeq}`, title, completed: false };
    });
    clearErrors();
    renderTags();
    renderSubtasks();
  };

  // ---- open / close ----------------------------------------------------------------------

  const present = (): void => {
    restoreFocus ??= rememberFocus();
    renderTags();
    renderSubtasks();
    subtaskHint.hidden = editingTaskId === null;
    showDialog(dialog);
    titleInput.focus();
  };

  const close = (): void => closeDialog(dialog);

  const resetFields = (): void => {
    form.reset();
    tagInput.value = '';
    subtaskInput.value = '';
    clearErrors();
  };

  const openCreate = (defaultColumn?: ColumnId): void => {
    if (dialog.open && !cancelClosing(dialog)) return;
    renderColumnOptions();
    editingTaskId = null;
    tags = [];
    draftSubtasks = [];
    heading.textContent = 'Nueva tarjeta';
    submitBtn.textContent = 'Crear tarjeta';
    resetFields();
    renderTemplateOptions();
    priorityInput.value = 'medium';
    columnInput.value = defaultColumn ?? store.getColumns()[0]?.id ?? '';
    present();
  };

  const openEdit = (task: Task): void => {
    if (dialog.open && !cancelClosing(dialog)) return;
    editingTaskId = task.id;
    renderColumnOptions();
    tags = labelsOf(task, store.getLabels()).map((label) => label.name);
    heading.textContent = 'Editar tarjeta';
    submitBtn.textContent = 'Guardar cambios';
    resetFields();
    templateField.hidden = true;
    titleInput.value = task.title;
    descInput.value = task.description;
    priorityInput.value = task.priority;
    columnInput.value = task.columnId;
    dueInput.value = task.dueDate ?? '';
    present();
  };

  // ---- submit ----------------------------------------------------------------------------

  const submit = (): void => {
    setFormError(null);

    if (tagInput.value.trim() !== '' && !commitTags(tagInput.value)) {
      tagInput.focus();
      return;
    }
    tagInput.value = '';

    const title = validateTaskTitle(titleInput.value);
    const description = validateDescription(descInput.value.trim());
    const dueDate = validateDueDate(dueInput.value === '' ? null : dueInput.value);
    const priority = priorityInput.value;
    const columnId = columnInput.value;

    setError('title', title.ok ? null : title.error.message);
    setError('description', description.ok ? null : description.error.message);
    setError('dueDate', dueDate.ok ? null : dueDate.error.message);

    if (!title.ok) return void titleInput.focus();
    if (!description.ok) return void descInput.focus();
    if (!dueDate.ok) return void dueInput.focus();
    if (!isValidPriority(priority) || !isValidColumnId(store.getBoard(), columnId)) return;

    const resolved = store.resolveLabelNames(tags);
    if (!resolved.ok) {
      setError('tags', resolved.error.message);
      return void tagInput.focus();
    }

    const payload = {
      title: title.value,
      description: description.value,
      priority,
      columnId,
      labelIds: resolved.value,
      dueDate: dueDate.value,
    };

    const mode: 'create' | 'edit' = editingTaskId === null ? 'create' : 'edit';
    const result =
      editingTaskId === null
        ? store.addTask({
            ...payload,
            subtasks: draftSubtasks.map(({ title: subtaskTitle, completed }) => ({
              title: subtaskTitle,
              completed,
            })),
          })
        : store.updateTask(editingTaskId, payload);

    if (!result.ok) {
      setFormError(result.error.message);
      return;
    }

    close();
    onSaved?.(mode);
  };

  // ---- events ----------------------------------------------------------------------------

  on(dialog, {
    close,
    'add-tag': () => {
      commitTagInput();
      tagInput.focus();
    },
    'remove-tag': (button) => {
      tags = removeTag(tags, button.dataset.tag ?? '');
      setError('tags', null);
      renderTags();
      tagInput.focus();
    },
    'add-suggestion': (button) => void commitTags(button.dataset.tag ?? ''),
    'add-subtask': commitSubtaskInput,
    'remove-subtask': (button) => {
      setError('subtasks', removeSubtask(subtaskIdOf(button)));
      renderSubtasks();
      subtaskInput.focus();
    },
  });

  on(
    dialog,
    {
      'select-template': applyTemplate,
      'toggle-subtask': (checkbox) => {
        if (!(checkbox instanceof HTMLInputElement)) return;
        const error = toggleSubtask(subtaskIdOf(checkbox));
        setError('subtasks', error);
        if (error !== null) checkbox.checked = !checkbox.checked;
        checkbox.closest('.subtask-row')?.classList.toggle('is-done', checkbox.checked);
        updateSubtaskCount();
      },
      // committed on `change` without re-rendering, so a click on "Quitar" is never lost
      'rename-subtask': (field) => {
        if (!(field instanceof HTMLInputElement)) return;
        const id = subtaskIdOf(field);
        const error = renameSubtask(id, field.value);
        setError('subtasks', error);
        if (error !== null) field.value = currentSubtasks().find((s) => s.id === id)?.title ?? '';
      },
    },
    'change',
  );

  on(
    dialog,
    {
      'tag-key': (_input, event) => {
        if (!(event instanceof KeyboardEvent) || (event.key !== 'Enter' && event.key !== ',')) return;
        event.preventDefault();
        commitTagInput();
      },
      'subtask-key': (_input, event) => {
        if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') return;
        event.preventDefault();
        commitSubtaskInput();
      },
      'rename-subtask': (field, event) => {
        if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') return;
        event.preventDefault();
        // `change` bubbles to the delegated listener above
        field.dispatchEvent(new Event('change', { bubbles: true }));
      },
    },
    'keydown',
  );

  on(
    dialog,
    {
      'input-title': () => setError('title', null),
      'input-description': () => setError('description', null),
      'input-due': () => setError('dueDate', null),
    },
    'input',
  );

  on(
    dialog,
    {
      'save-task': (_form, event) => {
        event.preventDefault();
        submit();
      },
    },
    'submit',
  );

  dialog.addEventListener('close', () => {
    editingTaskId = null;
    draftSubtasks = [];
    clearErrors();
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  closeOnBackdropPress(dialog, close);
  closeOnEscape(dialog);

  return {
    element: dialog,
    openCreate,
    openEdit,
    close,
    isOpen: () => dialog.open,
  };
}

// ---- confirm dialog --------------------------------------------------------------------

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  /** `danger` styles the confirm button as destructive. */
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

export interface ConfirmModalHandle {
  element: HTMLDialogElement;
  open: (options: ConfirmOptions) => void;
  close: () => void;
  isOpen: () => boolean;
}

function confirmDialogTemplate(): Template {
  return html`
    <dialog class="dialog confirm-dialog" role="alertdialog"
      aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
      <div class="dialog-form">
        <div class="dialog-header">
          <h2 id="confirm-dialog-title">Confirmar</h2>
        </div>
        <p class="dialog-message" id="confirm-dialog-message"></p>
        <div class="dialog-actions">
          <button class="btn" type="button" data-action="cancel">Cancelar</button>
          <button class="btn btn-danger" type="button" data-action="confirm">Confirmar</button>
        </div>
      </div>
    </dialog>
  `;
}

export function createConfirmModal(): ConfirmModalHandle {
  const dialog = render<HTMLDialogElement>(confirmDialogTemplate());

  const titleEl = requireElement<HTMLHeadingElement>(dialog, '#confirm-dialog-title');
  const messageEl = requireElement<HTMLParagraphElement>(dialog, '#confirm-dialog-message');
  const confirmBtn = requireElement<HTMLButtonElement>(dialog, '[data-action="confirm"]');
  const cancelBtn = requireElement<HTMLButtonElement>(dialog, '[data-action="cancel"]');

  let pendingConfirm: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;

  const close = (): void => closeDialog(dialog);

  on(dialog, {
    cancel: close,
    confirm: () => {
      const action = pendingConfirm;
      pendingConfirm = null;
      // close first so focus returns to the page before the action may re-render it
      close();
      action?.();
    },
  });

  dialog.addEventListener('close', () => {
    pendingConfirm = null;
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  closeOnBackdropPress(dialog, close);
  closeOnEscape(dialog);

  return {
    element: dialog,
    open: ({ title, message, confirmText = 'Confirmar', tone = 'danger', onConfirm }) => {
      if (dialog.open && !cancelClosing(dialog)) return;
      titleEl.textContent = title;
      messageEl.textContent = message;
      confirmBtn.textContent = confirmText;
      confirmBtn.className = tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary';
      pendingConfirm = onConfirm;
      restoreFocus ??= rememberFocus();
      showDialog(dialog);
      // the safe choice gets initial focus for a destructive confirmation
      cancelBtn.focus();
    },
    close,
    isOpen: () => dialog.open,
  };
}
