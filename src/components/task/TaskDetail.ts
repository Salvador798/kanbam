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
import { html, on, render, renderFragment } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { parseMarkdown, renderMarkdown } from '../../lib/markdown/index.ts';
import { requireElement, setFieldError } from '../../lib/utils/dom.ts';
import { cancelClosing, closeDialog, closeOnEscape, showDialog } from '../../lib/utils/dialog.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { watchScrollEdges } from '../../lib/utils/scroll-edges.ts';
import { formatCalendarDate, getDueBadge } from '../../stores/selectors/view-model.ts';
import { createConfirmButton } from '../ui/ConfirmButton.ts';
import type { ToastOptions, ToastType } from '../ui/Toast.ts';

export interface TaskDetailProps {
  readonly store: BoardStore;
  readonly toast: { show(message: string, type?: ToastType, options?: ToastOptions): void };
  readonly announce: (message: string) => void;
  /** Optional: opens the full edit form (TaskModal) for the task. */
  readonly onEditTask?: (task: Task) => void;
  /** Optional: starts the delete confirmation flow for the task (the detail closes first). */
  readonly onDeleteTask?: (task: Task) => void;
}

export interface TaskDetailHandle {
  readonly element: HTMLDialogElement;
  open(taskId: string): void;
}

const ID = 'task-detail';

// ---- template helpers --------------------------------------------------------------------

/** Markdown is rendered with DOM APIs only (see `lib/markdown/render.ts`), so it is safe to insert. */
function markdown(source: string): DocumentFragment {
  return renderMarkdown(parseMarkdown(source));
}

/** Placeholder replaced by `fillSlots` with an existing node (persistent inputs, markdown, ...). */
function slot(name: string): Template {
  return html`<span data-slot="${name}"></span>`;
}

function fillSlots(root: ParentNode, nodes: Readonly<Record<string, Node>>): void {
  for (const [name, node] of Object.entries(nodes)) {
    requireElement(root, `[data-slot="${name}"]`).replaceWith(node);
  }
}

interface ButtonOptions {
  readonly ariaLabel?: string;
  readonly className?: string;
}

function actionButton(label: string, action: string, options: ButtonOptions = {}): Template {
  const className = options.className ?? 'btn btn-outline btn-sm';
  return options.ariaLabel === undefined
    ? html`<button type="button" class="${className}" data-action="${action}">${label}</button>`
    : html`<button type="button" class="${className}" aria-label="${options.ariaLabel}" data-action="${action}">${label}</button>`;
}

function field(controlId: string, label: string, control: Template): Template {
  return html`<div class="field"><label for="${controlId}">${label}</label>${control}</div>`;
}

function section(title: string, id: string, body: Template): Template {
  return html`
    <section class="detail-section" aria-labelledby="${id}">
      <h3 class="detail-heading" id="${id}">${title}</h3>
      ${body}
    </section>
  `;
}

function errorLineTemplate(id: string, role: string): Template {
  return html`<p class="field-error" id="${id}" role="alert" data-role="${role}" hidden></p>`;
}

function emptyNote(message: string): Template {
  return html`<p class="detail-empty">${message}</p>`;
}

function datasetOf(element: HTMLElement, selector: string, key: string): string {
  return element.closest<HTMLElement>(selector)?.dataset[key] ?? '';
}

// ---- component ---------------------------------------------------------------------------

export function createTaskDetail({ store, toast, announce, onEditTask, onDeleteTask }: TaskDetailProps): TaskDetailHandle {
  const dialog = render<HTMLDialogElement>(html`
    <dialog class="dialog task-detail" aria-labelledby="${ID}-title">
      <div class="detail-content"></div>
    </dialog>
  `);
  const content = requireElement<HTMLElement>(dialog, '.detail-content');

  let taskId: string | null = null;
  let unsubscribe: (() => void) | null = null;
  let stopWatchingScroll: (() => void) | null = null;
  let restoreFocus: (() => void) | null = null;
  let editingDescription = false;
  let blockFormOpen = false;
  let descriptionDraft = '';
  let editingCommentId: string | null = null;
  let commentEditDraft = '';
  let activitySeq = 0;

  // persistent pieces: re-rendering must never drop what the user is typing
  const blockInput = render<HTMLInputElement>(html`
    <input class="input" id="${ID}-block-input" type="text" maxlength="${BLOCK_REASON_MAX_LENGTH}"
      autocomplete="off" data-role="block-reason" />
  `);
  const blockError = render(errorLineTemplate(`${ID}-block-error`, 'block-error'));
  const commentInput = render<HTMLTextAreaElement>(html`
    <textarea class="textarea" id="${ID}-comment-input" rows="3" maxlength="${COMMENT_MAX_LENGTH}"
      data-role="comment-input"></textarea>
  `);
  const commentError = render(errorLineTemplate(`${ID}-comment-error`, 'comment-error'));
  const subtaskInput = render<HTMLInputElement>(html`
    <input class="input" id="${ID}-subtask-input" type="text" maxlength="${SUBTASK_TITLE_MAX_LENGTH}"
      autocomplete="off" aria-label="Nueva subtarea" />
  `);
  const subtaskError = render(errorLineTemplate(`${ID}-subtask-error`, 'subtask-error'));
  const startInput = render<HTMLInputElement>(
    html`<input class="input" id="${ID}-start" type="date" data-role="start-input" />`,
  );
  const dueInput = render<HTMLInputElement>(
    html`<input class="input" id="${ID}-due" type="date" data-role="due-input" />`,
  );
  const estimateInput = render<HTMLInputElement>(html`
    <input class="input" id="${ID}-estimate" type="number" min="0" step="any" inputmode="decimal"
      data-role="estimate-input" />
  `);
  const planError = render(errorLineTemplate(`${ID}-plan-error`, 'plan-error'));
  const activityList = render(html`<div class="detail-activity" data-role="activity"></div>`);

  const currentTask = (): Task | undefined =>
    taskId === null ? undefined : store.getBoard().tasks.find((candidate) => candidate.id === taskId);

  const outcome = (result: StoreResult): string | null => (result.ok ? null : result.error.message);
  const hideError = (control: HTMLElement, error: HTMLElement): void => setFieldError(control, error, null);
  /** Shows a store failure as an error toast; true when there was one. */
  const toastFailure = (result: StoreResult): boolean => {
    const error = outcome(result);
    if (error !== null) toast.show(error, 'error');
    return error !== null;
  };

  const close = (): void => closeDialog(dialog);

  const focusIn = (selector: string): void => {
    content.querySelector<HTMLElement>(selector)?.focus();
  };

  // ---- sections --------------------------------------------------------------------------

  const renderHeader = (task: Task): HTMLElement =>
    render(html`
      <header class="detail-header" data-priority="${task.priority}">
        <div class="detail-title-row">
          <h2 id="${ID}-title">${task.title}</h2>
          ${actionButton('×', 'close', { ariaLabel: 'Cerrar detalle', className: 'btn btn-ghost btn-sm' })}
        </div>
      </header>
    `);

  /** Facts and labels scroll with the body: only the title row stays pinned. */
  const renderSummary = (task: Task): HTMLElement => {
    const columnTitle = store.getColumns().find((column) => column.id === task.columnId)?.title ?? 'Columna eliminada';
    const labels = store.getLabels().filter((label) => task.labelIds.includes(label.id));
    const due = getDueBadge(task.dueDate, store.getReferenceDate());
    return render(html`
      <div class="detail-summary">
        <dl class="detail-facts">
          <dt>Columna</dt><dd>${columnTitle}</dd>
          <dt>Prioridad</dt><dd><span class="detail-priority prio-${task.priority}">${PRIORITY_LABELS[task.priority]}</span></dd>
          ${due === null ? null : html`<dt>Fecha límite</dt><dd><span class="detail-due due-${due.status}">${due.text}</span></dd>`}
        </dl>
        <ul class="chip-list detail-labels" aria-label="Etiquetas">
          ${labels.map((label) => html`<li class="label-chip label-${label.color}">${label.name}</li>`)}
        </ul>
      </div>
    `);
  };

  const blockedTemplate = (reason: string): Template => html`
    <p class="detail-blocked" role="status"><strong>Bloqueada</strong>: ${reason}</p>
    ${actionButton('Desbloquear', 'unblock', { className: 'btn btn-outline btn-sm' })}
  `;

  const blockPromptTemplate = (): Template => actionButton('Marcar como bloqueada', 'start-block');

  const blockFormTemplate = (): Template => html`
    ${field(`${ID}-block-input`, 'Motivo del bloqueo (obligatorio)', slot('block-input'))}
    ${slot('block-error')}
    <div class="detail-actions">
      ${actionButton('Bloquear', 'block', { className: 'btn btn-primary btn-sm' })}
      ${actionButton('Cancelar', 'cancel-block', { className: 'btn btn-ghost btn-sm' })}
    </div>
  `;

  const renderBlock = (task: Task): HTMLElement => {
    const body =
      task.blocked !== null
        ? blockedTemplate(task.blocked.reason)
        : blockFormOpen
          ? blockFormTemplate()
          : blockPromptTemplate();
    const block = render(section('Bloqueo', `${ID}-block-h`, body));
    if (task.blocked === null && blockFormOpen) fillSlots(block, { 'block-input': blockInput, 'block-error': blockError });
    return block;
  };

  const planHint = (task: Task): Template | null => {
    const parts = [
      task.startDate === null ? null : `Inicio ${formatCalendarDate(task.startDate)}`,
      task.dueDate === null ? null : `Límite ${formatCalendarDate(task.dueDate)}`,
    ].filter((part): part is string => part !== null);
    return parts.length === 0 ? null : html`<p class="field-hint">${parts.join(' · ')}</p>`;
  };

  const renderPlan = (task: Task): HTMLElement => {
    if (document.activeElement !== startInput) startInput.value = task.startDate ?? '';
    if (document.activeElement !== dueInput) dueInput.value = task.dueDate ?? '';
    if (document.activeElement !== estimateInput) estimateInput.value = task.estimate === null ? '' : String(task.estimate);
    const plan = render(
      section(
        'Planificación',
        `${ID}-plan-h`,
        html`
          <div class="detail-plan">
            ${field(`${ID}-start`, 'Fecha de inicio', slot('start'))}
            ${field(`${ID}-due`, 'Fecha límite', slot('due'))}
            ${field(`${ID}-estimate`, 'Estimación', slot('estimate'))}
          </div>
          ${planHint(task)}
          ${slot('plan-error')}
          ${actionButton('Guardar fechas', 'save-plan', { className: 'btn btn-outline btn-sm' })}
        `,
      ),
    );
    fillSlots(plan, { start: startInput, due: dueInput, estimate: estimateInput, 'plan-error': planError });
    return plan;
  };

  const renderDescriptionEditor = (): HTMLElement => {
    const editor = render(
      section(
        'Descripción',
        `${ID}-desc-h`,
        html`
          <p class="field-hint">Admite Markdown: **negrita**, *cursiva*, listas, enlaces y código.</p>
          ${field(
            `${ID}-desc-input`,
            'Descripción (Markdown)',
            html`<textarea class="textarea" id="${ID}-desc-input" rows="6" maxlength="${DESCRIPTION_MAX_LENGTH}"
              data-role="description-input" data-action="draft-description"></textarea>`,
          )}
          ${errorLineTemplate(`${ID}-desc-error`, 'description-error')}
          <div class="detail-actions">
            ${actionButton('Guardar', 'save-description', { className: 'btn btn-primary btn-sm' })}
            ${actionButton('Cancelar', 'cancel-description', { className: 'btn btn-ghost btn-sm' })}
          </div>
        `,
      ),
    );
    requireElement<HTMLTextAreaElement>(editor, '[data-role="description-input"]').value = descriptionDraft;
    return editor;
  };

  const renderDescriptionView = (task: Task): HTMLElement => {
    const hasText = task.description.trim() !== '';
    const view = render(
      section(
        'Descripción',
        `${ID}-desc-h`,
        html`
          <div class="markdown detail-description" data-role="description-view">
            ${hasText ? slot('markdown') : emptyNote('Sin descripción.')}
          </div>
          ${actionButton('Editar', 'edit-description', { ariaLabel: 'Editar descripción' })}
        `,
      ),
    );
    if (hasText) fillSlots(view, { markdown: markdown(task.description) });
    return view;
  };

  const renderDescription = (task: Task): HTMLElement =>
    editingDescription ? renderDescriptionEditor() : renderDescriptionView(task);

  const subtaskRowTemplate = (subtask: Task['subtasks'][number]): Template => {
    const rowClass = subtask.completed ? 'subtask-row is-done' : 'subtask-row';
    return html`
      <li class="${rowClass}" data-subtask-id="${subtask.id}">
        <input type="checkbox" aria-label="Completar subtarea: ${subtask.title}" data-action="toggle-subtask" />
        <span class="subtask-title-text">${subtask.title}</span>
        ${actionButton('Quitar', 'remove-subtask', { ariaLabel: `Quitar subtarea: ${subtask.title}`, className: 'btn btn-ghost btn-sm' })}
      </li>
    `;
  };

  const renderSubtasks = (task: Task): HTMLElement => {
    const progress = getSubtaskProgress(task.subtasks);
    const title = progress.total === 0 ? 'Subtareas' : `Subtareas (${progress.completed}/${progress.total})`;
    const subtasks = render(
      section(
        title,
        `${ID}-sub-h`,
        html`
          <ul class="subtask-list">${task.subtasks.map(subtaskRowTemplate)}</ul>
          <div class="tag-entry">
            ${slot('subtask-input')}
            ${actionButton('Añadir', 'add-subtask', { className: 'btn btn-outline btn-sm' })}
          </div>
          ${slot('subtask-error')}
        `,
      ),
    );
    const checkboxes = subtasks.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    task.subtasks.forEach((subtask, index) => {
      const checkbox = checkboxes[index];
      if (checkbox !== undefined) checkbox.checked = subtask.completed;
    });
    fillSlots(subtasks, { 'subtask-input': subtaskInput, 'subtask-error': subtaskError });
    return subtasks;
  };

  const commentMetaTemplate = (comment: Comment): Template => {
    const time = relativeTime(comment.createdAt, store.getReferenceDate());
    const edited = comment.updatedAt !== comment.createdAt ? ' · editado' : '';
    return html`
      <p class="comment-meta"><time datetime="${comment.createdAt}">${time === '' ? 'Sin fecha' : time}</time>${edited}</p>
    `;
  };

  const renderCommentEditor = (comment: Comment): HTMLElement => {
    const item = render(html`
      <li class="comment" data-role="comment" data-comment-id="${comment.id}">
        ${commentMetaTemplate(comment)}
        <textarea class="textarea" rows="3" maxlength="${COMMENT_MAX_LENGTH}" aria-label="Editar comentario"
          data-role="comment-edit-input" data-action="draft-comment"></textarea>
        ${errorLineTemplate(`${ID}-comment-edit-error-${comment.id}`, 'comment-edit-error')}
        <div class="detail-actions">
          ${actionButton('Guardar', 'save-comment', { className: 'btn btn-primary btn-sm' })}
          ${actionButton('Cancelar', 'cancel-comment', { className: 'btn btn-ghost btn-sm' })}
        </div>
      </li>
    `);
    requireElement<HTMLTextAreaElement>(item, '[data-role="comment-edit-input"]').value = commentEditDraft;
    return item;
  };

  const renderCommentView = (task: Task, comment: Comment): HTMLElement => {
    const item = render(html`
      <li class="comment" data-role="comment" data-comment-id="${comment.id}">
        ${commentMetaTemplate(comment)}
        <div class="markdown comment-body">${slot('body')}</div>
        <div class="detail-actions">
          ${actionButton('Editar', 'edit-comment', { ariaLabel: 'Editar comentario' })}
          ${slot('delete')}
        </div>
      </li>
    `);
    const remove = createConfirmButton({
      label: 'Eliminar',
      ariaLabel: 'Eliminar comentario',
      className: 'btn btn-outline btn-sm',
      action: 'delete-comment',
      confirmLabel: 'Sí, eliminar',
      onConfirm: () => {
        if (toastFailure(store.deleteComment(task.id, comment.id))) return;
        announce('Comentario eliminado.');
        focusIn(`#${ID}-comment-input`);
      },
    });
    fillSlots(item, { body: markdown(comment.body), delete: remove });
    return item;
  };

  const renderComment = (task: Task, comment: Comment): HTMLElement =>
    editingCommentId === comment.id ? renderCommentEditor(comment) : renderCommentView(task, comment);

  const renderComments = (task: Task): HTMLElement => {
    const hasComments = task.comments.length > 0;
    const comments = render(
      section(
        hasComments ? `Comentarios (${task.comments.length})` : 'Comentarios',
        `${ID}-com-h`,
        html`
          ${hasComments ? html`<ul class="comment-list"></ul>` : emptyNote('Aún no hay comentarios.')}
          ${field(`${ID}-comment-input`, 'Nuevo comentario (admite Markdown)', slot('comment-input'))}
          ${slot('comment-error')}
          ${actionButton('Comentar', 'add-comment', { className: 'btn btn-outline btn-sm' })}
        `,
      ),
    );
    comments.querySelector('.comment-list')?.append(...task.comments.map((comment) => renderComment(task, comment)));
    fillSlots(comments, { 'comment-input': commentInput, 'comment-error': commentError });
    return comments;
  };

  const activitySectionTemplate = (): Template => section('Actividad', `${ID}-act-h`, slot('activity'));

  const activityGroupsTemplate = (events: readonly BoardEvent[]): Template => {
    if (events.length === 0) return emptyNote('Sin actividad registrada.');
    const now = store.getReferenceDate();
    const lookup = { columnTitle: (id: string) => store.getColumns().find((column) => column.id === id)?.title };
    return html`${groupActivityByDay(events, now).map(
      (group) => html`
        <div class="activity-group">
          <h4 class="activity-day">${group.label}</h4>
          <ul class="activity-list">
            ${group.items.map(
              (event) => html`
                <li class="activity-item"><span>${describeEvent(event, lookup)}</span> <time class="activity-time" datetime="${event.at}">${relativeTime(event.at, now)}</time></li>
              `,
            )}
          </ul>
        </div>
      `,
    )}`;
  };

  const refreshActivity = (id: string): void => {
    activitySeq += 1;
    const seq = activitySeq;
    void store.getTaskEvents(id).then((result) => {
      if (seq !== activitySeq || taskId !== id) return;
      const template = result.ok
        ? activityGroupsTemplate(result.value)
        : html`<p class="field-error">${result.error.message}</p>`;
      activityList.replaceChildren(renderFragment(template));
    });
  };

  const renderFooter = (): HTMLElement =>
    render(html`
      <div class="dialog-actions detail-footer">
        ${onDeleteTask === undefined ? null : actionButton('Eliminar', 'delete-task', { ariaLabel: 'Eliminar tarjeta', className: 'btn btn-outline detail-delete' })}
        ${actionButton('Archivar tarjeta', 'archive', { className: 'btn btn-outline' })}
        ${onEditTask === undefined ? null : actionButton('Editar tarjeta', 'edit-task', { className: 'btn btn-primary' })}
      </div>
    `);

  // ---- render ----------------------------------------------------------------------------

  const renderDetail = (): void => {
    const task = currentTask();
    if (task === undefined || task.archivedAt !== null) {
      close();
      return;
    }
    const focused = document.activeElement;
    const focusedId = focused instanceof HTMLElement && content.contains(focused) ? focused.id : '';
    const body = render(html`<div class="detail-body"></div>`);
    const activity = render(activitySectionTemplate());
    fillSlots(activity, { activity: activityList });
    body.append(
      renderSummary(task),
      renderBlock(task),
      renderDescription(task),
      renderPlan(task),
      renderSubtasks(task),
      renderComments(task),
      activity,
    );
    content.replaceChildren(renderHeader(task), body, renderFooter());
    stopWatchingScroll?.();
    stopWatchingScroll = watchScrollEdges(body);
    if (focusedId !== '') content.querySelector<HTMLElement>(`#${CSS.escape(focusedId)}`)?.focus();
    refreshActivity(task.id);
  };

  // ---- events ----------------------------------------------------------------------------

  /** Runs `handler` with the task currently shown; does nothing when it no longer exists. */
  const withTask =
    (handler: (task: Task, actionElement: HTMLElement) => void) =>
    (actionElement: HTMLElement): void => {
      const task = currentTask();
      if (task !== undefined) handler(task, actionElement);
    };

  const addSubtask = (task: Task): void => {
    const result = store.addSubtask(task.id, subtaskInput.value);
    setFieldError(subtaskInput, subtaskError, result.ok ? null : result.error.message);
    if (result.ok) {
      subtaskInput.value = '';
      focusIn(`#${ID}-subtask-input`);
    }
  };

  const editDescription = (task: Task): void => {
    editingDescription = true;
    descriptionDraft = task.description;
    renderDetail();
    focusIn('[data-role="description-input"]');
  };

  const stopEditingDescription = (): void => {
    editingDescription = false;
    renderDetail();
    focusIn('[data-action="edit-description"]');
  };

  const saveDescription = (task: Task): void => {
    const result = store.updateTask(task.id, { description: descriptionDraft });
    if (!result.ok) {
      const area = requireElement<HTMLElement>(content, '[data-role="description-input"]');
      const error = requireElement<HTMLElement>(content, '[data-role="description-error"]');
      setFieldError(area, error, result.error.message);
      return;
    }
    announce('Descripción guardada.');
    stopEditingDescription();
  };

  const saveComment = (task: Task, actionElement: HTMLElement): void => {
    const item = actionElement.closest<HTMLElement>('[data-comment-id]');
    const result = store.editComment(task.id, item?.dataset.commentId ?? '', commentEditDraft);
    if (!result.ok) {
      if (item === null) return;
      const area = requireElement<HTMLElement>(item, '[data-role="comment-edit-input"]');
      const error = requireElement<HTMLElement>(item, '[data-role="comment-edit-error"]');
      return void setFieldError(area, error, result.error.message);
    }
    editingCommentId = null;
    announce('Comentario editado.');
    renderDetail();
  };

  const startEditingComment = (actionElement: HTMLElement): void => {
    const id = datasetOf(actionElement, '[data-comment-id]', 'commentId');
    editingCommentId = id;
    commentEditDraft = currentTask()?.comments.find((comment) => comment.id === id)?.body ?? '';
    renderDetail();
    focusIn('[data-role="comment-edit-input"]');
  };

  const blockTask = (task: Task): void => {
    const result = store.blockTask(task.id, blockInput.value);
    if (!result.ok) {
      setFieldError(blockInput, blockError, result.error.message);
      blockInput.focus();
      return;
    }
    blockInput.value = '';
    hideError(blockInput, blockError);
    blockFormOpen = false;
    announce('Tarjeta bloqueada.');
  };

  const startBlock = (): void => {
    blockFormOpen = true;
    renderDetail();
    blockInput.focus();
  };

  const cancelBlock = (): void => {
    blockFormOpen = false;
    blockInput.value = '';
    hideError(blockInput, blockError);
    renderDetail();
    focusIn('[data-action="start-block"]');
  };

  const savePlan = (task: Task, saveButton: HTMLElement): void => {
    const raw = estimateInput.value.trim();
    const estimate = raw === '' ? null : Number(raw);
    const result = store.updateTask(task.id, {
      startDate: startInput.value === '' ? null : startInput.value,
      dueDate: dueInput.value === '' ? null : dueInput.value,
      estimate: estimate !== null && Number.isNaN(estimate) ? -1 : estimate,
    });
    setFieldError(saveButton, planError, result.ok ? null : result.error.message);
    if (result.ok) announce('Planificación guardada.');
  };

  const addComment = (task: Task): void => {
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
  };

  const archiveTask = (task: Task): void => {
    if (toastFailure(store.archiveTask(task.id))) return;
    announce('Tarjeta archivada.');
    toast.show('Tarjeta archivada', 'info', {
      actionLabel: 'Deshacer',
      onAction: () => {
        const undone = store.undo();
        if (!undone.ok) toast.show(undone.error.message, 'error');
      },
    });
    close();
  };

  on(content, {
    close,
    unblock: withTask((task) => {
      if (toastFailure(store.unblockTask(task.id))) return;
      announce('Tarjeta desbloqueada.');
    }),
    'start-block': startBlock,
    'cancel-block': cancelBlock,
    block: withTask(blockTask),
    'save-plan': withTask(savePlan),
    'edit-description': withTask(editDescription),
    'save-description': withTask(saveDescription),
    'cancel-description': stopEditingDescription,
    'remove-subtask': withTask((task, button) => {
      toastFailure(store.removeSubtask(task.id, datasetOf(button, '[data-subtask-id]', 'subtaskId')));
    }),
    'add-subtask': withTask(addSubtask),
    'edit-comment': startEditingComment,
    'save-comment': withTask(saveComment),
    'cancel-comment': () => {
      editingCommentId = null;
      renderDetail();
    },
    'add-comment': withTask(addComment),
    'edit-task': withTask((task) => {
      close();
      onEditTask?.(task);
    }),
    'delete-task': withTask((task) => {
      close();
      onDeleteTask?.(task);
    }),
    archive: withTask(archiveTask),
  });

  on(
    content,
    {
      'toggle-subtask': withTask((task, checkbox) => {
        toastFailure(store.toggleSubtask(task.id, datasetOf(checkbox, '[data-subtask-id]', 'subtaskId')));
      }),
    },
    'change',
  );

  on(
    content,
    {
      'draft-description': (area) => {
        if (!(area instanceof HTMLTextAreaElement)) return;
        descriptionDraft = area.value;
        hideError(area, requireElement<HTMLElement>(content, '[data-role="description-error"]'));
      },
      'draft-comment': (area) => {
        if (!(area instanceof HTMLTextAreaElement)) return;
        commentEditDraft = area.value;
        const item = area.closest<HTMLElement>('[data-comment-id]');
        if (item !== null) hideError(area, requireElement<HTMLElement>(item, '[data-role="comment-edit-error"]'));
      },
    },
    'input',
  );

  subtaskInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const task = currentTask();
    if (task !== undefined) addSubtask(task);
  });

  // ---- lifecycle -------------------------------------------------------------------------

  dialog.addEventListener('close', () => {
    unsubscribe?.();
    unsubscribe = null;
    taskId = null;
    activitySeq += 1;
    editingDescription = false;
    blockFormOpen = false;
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

  closeOnEscape(dialog);
  let pressedOnBackdrop = false;
  dialog.addEventListener('mousedown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOnBackdrop) close();
    pressedOnBackdrop = false;
  });

  const open = (id: string): void => {
    if (dialog.open && !cancelClosing(dialog)) return;
    if (!store.getBoard().tasks.some((task) => task.id === id && task.archivedAt === null)) return;
    taskId = id;
    restoreFocus ??= rememberFocus();
    editingDescription = false;
    blockFormOpen = false;
    editingCommentId = null;
    renderDetail();
    unsubscribe?.();
    unsubscribe = store.subscribe(() => renderDetail());
    showDialog(dialog);
    requireElement<HTMLElement>(dialog, '[data-action="close"]').focus();
  };

  return { element: dialog, open };
}
