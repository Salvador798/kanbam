import type { BoardStore, StoreResult } from '../../stores/index.ts';
import { describeEvent, groupActivityByDay, relativeTime } from '../../stores/selectors/activity.ts';
import {
  BLOCK_REASON_MAX_LENGTH,
  COMMENT_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  PRIORITY_LABELS,
  SUBTASK_TITLE_MAX_LENGTH,
  getSubtaskProgress,
} from '../../domain/index.ts';
import type { BoardEvent, Comment, Task } from '../../domain/index.ts';
import { parseMarkdown, renderMarkdown } from '../../lib/markdown/index.ts';
import { el, requireElement, setFieldError } from '../../lib/utils/dom.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { formatCalendarDate } from '../../stores/selectors/view-model.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastOptions, ToastType } from '../ui/Toast.ts';

export interface TaskDetailProps {
  readonly store: BoardStore;
  readonly toast: { show(message: string, type?: ToastType, options?: ToastOptions): void };
  readonly announce: (message: string) => void;
  /** Optional: opens the full edit form (TaskModal) for the task. */
  readonly onEditTask?: (task: Task) => void;
}

export interface TaskDetailHandle {
  readonly element: HTMLDialogElement;
  open(taskId: string): void;
}

const ID = 'task-detail';

function markdown(source: string): DocumentFragment {
  return renderMarkdown(parseMarkdown(source));
}

function button(label: string, action: string, options: { ariaLabel?: string; className?: string } = {}): HTMLButtonElement {
  const control = el('button', {
    className: options.className ?? 'btn btn-ghost btn-sm',
    text: label,
    attrs: { type: 'button', ...(options.ariaLabel === undefined ? {} : { 'aria-label': options.ariaLabel }) },
  });
  control.dataset.action = action;
  return control;
}

function field(id: string, label: string, control: HTMLElement): HTMLElement {
  return el('div', { className: 'field' }, el('label', { text: label, attrs: { for: id } }), control);
}

function section(title: string, id: string, ...children: (Node | string)[]): HTMLElement {
  return el(
    'section',
    { className: 'detail-section', attrs: { 'aria-labelledby': id } },
    el('h3', { className: 'detail-heading', text: title, attrs: { id } }),
    ...children,
  );
}

function errorLine(id: string, role: string): HTMLElement {
  const error = el('p', { className: 'field-error', attrs: { id, role: 'alert' } });
  error.dataset.role = role;
  error.hidden = true;
  return error;
}

export function createTaskDetail({ store, toast, announce, onEditTask }: TaskDetailProps): TaskDetailHandle {
  const dialog = el('dialog', {
    className: 'dialog task-detail',
    attrs: { 'aria-labelledby': `${ID}-title` },
  });
  const content = el('div', { className: 'detail-content' });
  dialog.append(content);

  let taskId: string | null = null;
  let unsubscribe: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;
  let editingDescription = false;
  let descriptionDraft = '';
  let editingCommentId: string | null = null;
  let commentEditDraft = '';
  let activitySeq = 0;

  // persistent pieces: re-rendering must never drop what the user is typing
  const blockInput = el('input', {
    className: 'input',
    attrs: { id: `${ID}-block-input`, type: 'text', maxlength: String(BLOCK_REASON_MAX_LENGTH), autocomplete: 'off' },
  });
  blockInput.dataset.role = 'block-reason';
  const blockError = errorLine(`${ID}-block-error`, 'block-error');
  const commentInput = el('textarea', {
    className: 'textarea',
    attrs: { id: `${ID}-comment-input`, rows: '3', maxlength: String(COMMENT_MAX_LENGTH) },
  });
  commentInput.dataset.role = 'comment-input';
  const commentError = errorLine(`${ID}-comment-error`, 'comment-error');
  const subtaskInput = el('input', {
    className: 'input',
    attrs: { id: `${ID}-subtask-input`, type: 'text', maxlength: String(SUBTASK_TITLE_MAX_LENGTH), autocomplete: 'off', 'aria-label': 'Nueva subtarea' },
  });
  const subtaskError = errorLine(`${ID}-subtask-error`, 'subtask-error');
  const startInput = el('input', { className: 'input', attrs: { id: `${ID}-start`, type: 'date' } });
  startInput.dataset.role = 'start-input';
  const dueInput = el('input', { className: 'input', attrs: { id: `${ID}-due`, type: 'date' } });
  dueInput.dataset.role = 'due-input';
  const estimateInput = el('input', {
    className: 'input',
    attrs: { id: `${ID}-estimate`, type: 'number', min: '0', step: 'any', inputmode: 'decimal' },
  });
  estimateInput.dataset.role = 'estimate-input';
  const planError = errorLine(`${ID}-plan-error`, 'plan-error');
  const activityList = el('div', { className: 'detail-activity' });
  activityList.dataset.role = 'activity';

  const currentTask = (): Task | undefined =>
    taskId === null ? undefined : store.getBoard().tasks.find((candidate) => candidate.id === taskId);

  const outcome = (result: StoreResult): string | null => (result.ok ? null : result.error.message);
  const hideError = (control: HTMLElement, error: HTMLElement): void => setFieldError(control, error, null);

  const close = (): void => {
    if (dialog.open) dialog.close();
  };

  // ---- sections ------------------------------------------------------------------------

  const renderHeader = (task: Task): HTMLElement => {
    const columnTitle = store.getColumns().find((column) => column.id === task.columnId)?.title ?? 'Columna eliminada';
    const closeButton = button('×', 'close', { ariaLabel: 'Cerrar detalle' });
    closeButton.addEventListener('click', close);
    const facts = el('dl', { className: 'detail-facts' });
    const add = (term: string, value: string): void => {
      facts.append(el('dt', { text: term }), el('dd', { text: value }));
    };
    add('Columna', columnTitle);
    add('Prioridad', PRIORITY_LABELS[task.priority]);
    const labels = store.getLabels().filter((label) => task.labelIds.includes(label.id));
    const chips = el('ul', { className: 'chip-list detail-labels', attrs: { 'aria-label': 'Etiquetas' } });
    chips.append(...labels.map((label) => el('li', { className: `label-chip label-${label.color}`, text: label.name })));
    return el(
      'header',
      { className: 'detail-header' },
      el('div', { className: 'detail-title-row' }, el('h2', { text: task.title, attrs: { id: `${ID}-title` } }), closeButton),
      facts,
      chips,
    );
  };

  const renderBlock = (task: Task): HTMLElement => {
    if (task.blocked !== null) {
      const unblock = button('Desbloquear', 'unblock', { className: 'btn btn-sm' });
      unblock.addEventListener('click', () => {
        const error = outcome(store.unblockTask(task.id));
        if (error !== null) return void toast.show(error, 'error');
        announce('Tarjeta desbloqueada.');
      });
      return section(
        'Bloqueo',
        `${ID}-block-h`,
        el(
          'p',
          { className: 'detail-blocked', attrs: { role: 'status' } },
          el('strong', { text: 'Bloqueada' }),
          `: ${task.blocked.reason}`,
        ),
        unblock,
      );
    }
    const submit = button('Bloquear', 'block', { className: 'btn btn-sm' });
    submit.addEventListener('click', () => {
      const result = store.blockTask(task.id, blockInput.value);
      if (!result.ok) {
        setFieldError(blockInput, blockError, result.error.message);
        blockInput.focus();
        return;
      }
      blockInput.value = '';
      hideError(blockInput, blockError);
      announce('Tarjeta bloqueada.');
    });
    return section(
      'Bloqueo',
      `${ID}-block-h`,
      field(`${ID}-block-input`, 'Motivo del bloqueo (obligatorio)', blockInput),
      blockError,
      submit,
    );
  };

  const renderPlan = (task: Task): HTMLElement => {
    if (document.activeElement !== startInput) startInput.value = task.startDate ?? '';
    if (document.activeElement !== dueInput) dueInput.value = task.dueDate ?? '';
    if (document.activeElement !== estimateInput) estimateInput.value = task.estimate === null ? '' : String(task.estimate);
    const save = button('Guardar fechas', 'save-plan', { className: 'btn btn-sm' });
    save.addEventListener('click', () => {
      const raw = estimateInput.value.trim();
      const estimate = raw === '' ? null : Number(raw);
      const result = store.updateTask(task.id, {
        startDate: startInput.value === '' ? null : startInput.value,
        dueDate: dueInput.value === '' ? null : dueInput.value,
        estimate: estimate !== null && Number.isNaN(estimate) ? -1 : estimate,
      });
      setFieldError(save, planError, result.ok ? null : result.error.message);
      if (result.ok) announce('Planificación guardada.');
    });
    const hint =
      task.dueDate === null && task.startDate === null
        ? null
        : el('p', {
            className: 'field-hint',
            text: [
              task.startDate === null ? null : `Inicio ${formatCalendarDate(task.startDate)}`,
              task.dueDate === null ? null : `Límite ${formatCalendarDate(task.dueDate)}`,
            ]
              .filter((part): part is string => part !== null)
              .join(' · '),
          });
    return section(
      'Planificación',
      `${ID}-plan-h`,
      el(
        'div',
        { className: 'detail-plan' },
        field(`${ID}-start`, 'Fecha de inicio', startInput),
        field(`${ID}-due`, 'Fecha límite', dueInput),
        field(`${ID}-estimate`, 'Estimación', estimateInput),
      ),
      ...(hint === null ? [] : [hint]),
      planError,
      save,
    );
  };

  const renderDescription = (task: Task): HTMLElement => {
    if (editingDescription) {
      const area = el('textarea', {
        className: 'textarea',
        attrs: { id: `${ID}-desc-input`, rows: '6', maxlength: String(DESCRIPTION_MAX_LENGTH) },
      });
      area.dataset.role = 'description-input';
      area.value = descriptionDraft;
      area.addEventListener('input', () => {
        descriptionDraft = area.value;
        hideError(area, descError);
      });
      const descError = errorLine(`${ID}-desc-error`, 'description-error');
      const save = button('Guardar', 'save-description', { className: 'btn btn-primary btn-sm' });
      save.addEventListener('click', () => {
        const result = store.updateTask(task.id, { description: descriptionDraft });
        if (!result.ok) {
          setFieldError(area, descError, result.error.message);
          return;
        }
        editingDescription = false;
        announce('Descripción guardada.');
        render();
        focusIn('[data-action="edit-description"]');
      });
      const cancel = button('Cancelar', 'cancel-description');
      cancel.addEventListener('click', () => {
        editingDescription = false;
        render();
        focusIn('[data-action="edit-description"]');
      });
      return section(
        'Descripción',
        `${ID}-desc-h`,
        el('p', { className: 'field-hint', text: 'Admite Markdown: **negrita**, *cursiva*, listas, enlaces y código.' }),
        field(`${ID}-desc-input`, 'Descripción (Markdown)', area),
        descError,
        el('div', { className: 'detail-actions' }, save, cancel),
      );
    }
    const view = el('div', { className: 'markdown detail-description' });
    view.dataset.role = 'description-view';
    if (task.description.trim() === '') view.append(el('p', { className: 'detail-empty', text: 'Sin descripción.' }));
    else view.append(markdown(task.description));
    const edit = button('Editar', 'edit-description', { ariaLabel: 'Editar descripción' });
    edit.addEventListener('click', () => {
      editingDescription = true;
      descriptionDraft = task.description;
      render();
      focusIn('[data-role="description-input"]');
    });
    return section('Descripción', `${ID}-desc-h`, view, edit);
  };

  const renderSubtasks = (task: Task): HTMLElement => {
    const progress = getSubtaskProgress(task.subtasks);
    const list = el('ul', { className: 'subtask-list' });
    for (const subtask of task.subtasks) {
      const checkbox = el('input', {
        attrs: { type: 'checkbox', 'aria-label': `Completar subtarea: ${subtask.title}` },
      });
      checkbox.checked = subtask.completed;
      checkbox.addEventListener('change', () => {
        const error = outcome(store.toggleSubtask(task.id, subtask.id));
        if (error !== null) toast.show(error, 'error');
      });
      const remove = button('Quitar', 'remove-subtask', { ariaLabel: `Quitar subtarea: ${subtask.title}` });
      remove.addEventListener('click', () => {
        const error = outcome(store.removeSubtask(task.id, subtask.id));
        if (error !== null) toast.show(error, 'error');
      });
      list.append(
        el(
          'li',
          { className: `subtask-row${subtask.completed ? ' is-done' : ''}` },
          checkbox,
          el('span', { className: 'subtask-title-text', text: subtask.title }),
          remove,
        ),
      );
    }
    const add = (): void => {
      const result = store.addSubtask(task.id, subtaskInput.value);
      setFieldError(subtaskInput, subtaskError, result.ok ? null : result.error.message);
      if (result.ok) {
        subtaskInput.value = '';
        focusIn(`#${ID}-subtask-input`);
      }
    };
    subtaskInput.onkeydown = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      add();
    };
    const addButton = button('Añadir', 'add-subtask', { className: 'btn btn-sm' });
    addButton.addEventListener('click', add);
    return section(
      progress.total === 0 ? 'Subtareas' : `Subtareas (${progress.completed}/${progress.total})`,
      `${ID}-sub-h`,
      list,
      el('div', { className: 'tag-entry' }, subtaskInput, addButton),
      subtaskError,
    );
  };

  const renderComment = (task: Task, comment: Comment): HTMLElement => {
    const item = el('li', { className: 'comment' });
    item.dataset.role = 'comment';
    const now = store.getReferenceDate();
    const edited = comment.updatedAt !== comment.createdAt;
    const time = relativeTime(comment.createdAt, now);
    const meta = el(
      'p',
      { className: 'comment-meta' },
      el('time', { text: time === '' ? 'Sin fecha' : time, attrs: { datetime: comment.createdAt } }),
      edited ? ' · editado' : '',
    );
    if (editingCommentId === comment.id) {
      const area = el('textarea', {
        className: 'textarea',
        attrs: { rows: '3', maxlength: String(COMMENT_MAX_LENGTH), 'aria-label': 'Editar comentario' },
      });
      area.dataset.role = 'comment-edit-input';
      area.value = commentEditDraft;
      const error = errorLine(`${ID}-comment-edit-error-${comment.id}`, 'comment-edit-error');
      area.addEventListener('input', () => {
        commentEditDraft = area.value;
        hideError(area, error);
      });
      const save = button('Guardar', 'save-comment', { className: 'btn btn-primary btn-sm' });
      save.addEventListener('click', () => {
        const result = store.editComment(task.id, comment.id, commentEditDraft);
        if (!result.ok) return void setFieldError(area, error, result.error.message);
        editingCommentId = null;
        announce('Comentario editado.');
        render();
      });
      const cancel = button('Cancelar', 'cancel-comment');
      cancel.addEventListener('click', () => {
        editingCommentId = null;
        render();
      });
      item.append(meta, area, error, el('div', { className: 'detail-actions' }, save, cancel));
      return item;
    }
    const body = el('div', { className: 'markdown comment-body' });
    body.append(markdown(comment.body));
    const edit = button('Editar', 'edit-comment', { ariaLabel: 'Editar comentario' });
    edit.addEventListener('click', () => {
      editingCommentId = comment.id;
      commentEditDraft = comment.body;
      render();
      focusIn('[data-role="comment-edit-input"]');
    });
    const remove = createConfirmButton({
      label: 'Eliminar',
      ariaLabel: 'Eliminar comentario',
      action: 'delete-comment',
      confirmLabel: 'Sí, eliminar',
      onConfirm: () => {
        const error = outcome(store.deleteComment(task.id, comment.id));
        if (error !== null) return void toast.show(error, 'error');
        announce('Comentario eliminado.');
        focusIn(`#${ID}-comment-input`);
      },
    });
    item.append(meta, body, el('div', { className: 'detail-actions' }, edit, remove));
    return item;
  };

  const renderComments = (task: Task): HTMLElement => {
    const list = el('ul', { className: 'comment-list' });
    list.append(...task.comments.map((comment) => renderComment(task, comment)));
    const add = button('Comentar', 'add-comment', { className: 'btn btn-sm' });
    add.addEventListener('click', () => {
      const result = store.addComment(task.id, commentInput.value);
      if (!result.ok) {
        setFieldError(commentInput, commentError, result.error.message);
        commentInput.focus();
        return;
      }
      commentInput.value = '';
      hideError(commentInput, commentError);
      announce('Comentario añadido.');
      commentInput.focus();
    });
    return section(
      task.comments.length === 0 ? 'Comentarios' : `Comentarios (${task.comments.length})`,
      `${ID}-com-h`,
      task.comments.length === 0 ? el('p', { className: 'detail-empty', text: 'Aún no hay comentarios.' }) : list,
      field(`${ID}-comment-input`, 'Nuevo comentario (admite Markdown)', commentInput),
      commentError,
      add,
    );
  };

  const renderActivityGroups = (events: readonly BoardEvent[]): void => {
    if (events.length === 0) {
      activityList.replaceChildren(el('p', { className: 'detail-empty', text: 'Sin actividad registrada.' }));
      return;
    }
    const now = store.getReferenceDate();
    const lookup = { columnTitle: (id: string) => store.getColumns().find((column) => column.id === id)?.title };
    activityList.replaceChildren(
      ...groupActivityByDay(events, now).map((group) =>
        el(
          'div',
          { className: 'activity-group' },
          el('h4', { className: 'activity-day', text: group.label }),
          el(
            'ul',
            { className: 'activity-list' },
            ...group.items.map((event) =>
              el(
                'li',
                { className: 'activity-item' },
                el('span', { text: describeEvent(event, lookup) }),
                ' ',
                el('time', { className: 'activity-time', text: relativeTime(event.at, now), attrs: { datetime: event.at } }),
              ),
            ),
          ),
        ),
      ),
    );
  };

  const refreshActivity = (id: string): void => {
    activitySeq += 1;
    const seq = activitySeq;
    void store.getTaskEvents(id).then((result) => {
      if (seq !== activitySeq || taskId !== id) return;
      if (!result.ok) {
        activityList.replaceChildren(el('p', { className: 'field-error', text: result.error.message }));
        return;
      }
      renderActivityGroups(result.value);
    });
  };

  const renderFooter = (task: Task): HTMLElement => {
    const archive = button('Archivar tarjeta', 'archive', { className: 'btn btn-sm' });
    archive.addEventListener('click', () => {
      const error = outcome(store.archiveTask(task.id));
      if (error !== null) return void toast.show(error, 'error');
      announce('Tarjeta archivada.');
      toast.show('Tarjeta archivada', 'info', {
        actionLabel: 'Deshacer',
        onAction: () => {
          const undone = store.undo();
          if (!undone.ok) toast.show(undone.error.message, 'error');
        },
      });
      close();
    });
    const actions = el('div', { className: 'dialog-actions detail-footer' });
    if (onEditTask !== undefined) {
      const edit = button('Editar tarjeta', 'edit-task', { className: 'btn btn-sm' });
      edit.addEventListener('click', () => {
        close();
        onEditTask(task);
      });
      actions.append(edit);
    }
    actions.append(archive);
    return actions;
  };

  // ---- render --------------------------------------------------------------------------

  function focusIn(selector: string): void {
    content.querySelector<HTMLElement>(selector)?.focus();
  }

  function render(): void {
    const task = currentTask();
    if (task === undefined || task.archivedAt !== null) {
      close();
      return;
    }
    const focused = document.activeElement;
    const focusedId = focused instanceof HTMLElement && content.contains(focused) ? focused.id : '';
    const comments = renderComments(task);
    content.replaceChildren(
      renderHeader(task),
      el(
        'div',
        { className: 'detail-body' },
        renderBlock(task),
        renderDescription(task),
        renderPlan(task),
        renderSubtasks(task),
        comments,
        section('Actividad', `${ID}-act-h`, activityList),
      ),
      renderFooter(task),
    );
    if (focusedId !== '') content.querySelector<HTMLElement>(`#${focusedId}`)?.focus();
    refreshActivity(task.id);
  }

  // ---- lifecycle -----------------------------------------------------------------------

  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    taskId = null;
    activitySeq += 1;
    editingDescription = false;
    editingCommentId = null;
    for (const [control, error] of [
      [blockInput, blockError],
      [commentInput, commentError],
      [subtaskInput, subtaskError],
    ] as const) {
      control.value = '';
      hideError(control, error);
    }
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

  const open = (id: string): void => {
    if (dialog.open) return;
    if (!store.getBoard().tasks.some((task) => task.id === id && task.archivedAt === null)) return;
    taskId = id;
    restoreFocus = rememberFocus();
    editingDescription = false;
    editingCommentId = null;
    render();
    unsubscribe = store.subscribe(() => render());
    dialog.showModal();
    requireElement<HTMLElement>(dialog, '[data-action="close"]').focus();
  };

  return { element: dialog, open };
}
