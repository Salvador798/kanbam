import { PRIORITY_LABELS, getSubtaskProgress } from '../../domain/index.ts';
import type { Label, Task } from '../../domain/index.ts';
import { html, on, render } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import type { MoveAction } from '../../lib/interaction/index.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import type { IconName } from '../../lib/utils/icons.ts';
import { describeTask, getCardDue, getSubtaskSummary, labelsOf } from '../../stores/selectors/view-model.ts';

export interface TaskCardProps {
  task: Task;
  columnTitle?: string;
  labels: readonly Label[];
  referenceDate: Date;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  /** Opens the detail panel (the title is the `[data-action="open-detail"]` button). */
  onOpen?: (task: Task) => void;
  /** Which "Mover" buttons are enabled (disabled at the edges of the board). */
  moves?: Readonly<Record<MoveAction, boolean>>;
  /** Whether the card is part of the current selection. */
  selected?: boolean;
  /** Toggles the selection; `extend` is true for Shift+click (range). Omit to hide the checkbox. */
  onSelect?: (task: Task, extend: boolean) => void;
}

const INTERACTIVE = 'button, a, input, label, select, textarea, [data-action]';

/**
 * Resolves which task a click on the board should open: the title button, or any
 * non-interactive part of a card. Ignores text selections and clicks already handled.
 */
export function openDetailTaskId(event: Event): string | null {
  if (event.defaultPrevented || !(event.target instanceof Element)) return null;
  const card = event.target.closest<HTMLElement>('.task-card');
  if (card === null || card.classList.contains('dragging')) return null;
  const interactive = event.target.closest<HTMLElement>(INTERACTIVE);
  if (interactive !== null && card.contains(interactive) && interactive.dataset.action !== 'open-detail') return null;
  if (interactive === null && (window.getSelection()?.toString() ?? '') !== '') return null;
  return card.dataset.taskId ?? null;
}

/** Id of the visually hidden paragraph (rendered once by `App`) describing Alt+arrow movement. */
export const MOVE_HELP_ID = 'kanban-move-help';

const MOVE_BUTTONS: ReadonlyArray<{ action: MoveAction; icon: IconName; label: string }> = [
  { action: 'move-left', icon: 'arrow-left', label: 'Mover a la columna anterior' },
  { action: 'move-up', icon: 'arrow-up', label: 'Mover hacia arriba' },
  { action: 'move-down', icon: 'arrow-down', label: 'Mover hacia abajo' },
  { action: 'move-right', icon: 'arrow-right', label: 'Mover a la columna siguiente' },
];

function MoveControls(task: Task): Template {
  return html`
    <div class="task-move" role="group" aria-label="Mover tarjeta: ${task.title}">
      ${MOVE_BUTTONS.map(
        ({ action, label }) => html`
          <button
            type="button"
            class="btn btn-ghost btn-sm task-move-btn"
            aria-label="${label}: ${task.title}"
            title="${label}"
            data-action="${action}"
          ></button>
        `,
      )}
    </div>
  `;
}

/** Decorative "blocked" glyph (static geometry, no equivalent in `createIcon`); text carries the meaning. */
const BLOCKED_ICON = html`<svg class="icon task-blocked-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></svg>`;

function SelectCheckbox(task: Task): Template {
  return html`
    <label class="task-select">
      <input type="checkbox" class="task-select-input" aria-label="Seleccionar: ${task.title}" data-action="select" draggable="false" />
      <span class="task-select-mark" aria-hidden="true"></span>
    </label>
  `;
}

/** Compact "blocked" indicator for the meta row; the reason lives in the title and in the detail only. */
function BlockedIndicator(reason: string): Template {
  return html`<span class="task-blocked" title="${reason}">${BLOCKED_ICON}<span class="task-blocked-label">Bloqueada</span></span>`;
}

/** Decorative "has a description" glyph (lines); the hidden text carries the meaning. */
const DESCRIPTION_GLYPH = html`<span class="task-has-desc" title="Tiene descripción"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h10"/></svg><span class="visually-hidden">Tiene descripción</span></span>`;

function SubtaskProgress(summary: string): Template {
  return html`
    <span class="subtask-progress" title="Subtareas completadas / total">
      <span class="visually-hidden">Subtareas </span>${summary}<span class="subtask-bar" aria-hidden="true"><span></span></span>
    </span>
  `;
}

/** Labels shown on a card; the rest collapse into a "+N" chip so the meta row stays on one line. */
const MAX_VISIBLE_LABELS = 2;

/** Two fixed rows (each reserves one line) so every card keeps the same height. */
function TaskMeta(task: Task, labels: readonly Label[], referenceDate: Date): Template {
  const due = getCardDue(task.dueDate, referenceDate);
  const summary = getSubtaskSummary(task);
  const all = labelsOf(task, labels);
  const shown = all.slice(0, MAX_VISIBLE_LABELS);
  const hidden = all.slice(MAX_VISIBLE_LABELS);
  return html`
    <div class="task-meta">
      <span class="task-priority prio-${task.priority}"><span class="visually-hidden">Prioridad </span>${PRIORITY_LABELS[task.priority]}</span>
      ${task.blocked === null ? null : BlockedIndicator(task.blocked.reason)}
      ${shown.map(
        // `color` is a closed enum key (LabelColor), safe to use as a class suffix
        (label) => html`<span class="task-tag label-chip label-${label.color}" title="${label.name}">${label.name}</span>`,
      )}
      ${hidden.length === 0
        ? null
        : html`<span class="task-tag task-tag-more label-chip label-gray" title="${hidden.map((label) => label.name).join(', ')}"><span class="visually-hidden">${String(hidden.length)} etiquetas más: ${hidden.map((label) => label.name).join(', ')}</span><span aria-hidden="true">+${String(hidden.length)}</span></span>`}
    </div>
    <div class="task-meta task-meta-detail">
      ${due === null ? null : html`<span class="task-due due-${due.status}">${due.text}</span>`}
      ${summary === null ? null : SubtaskProgress(summary)}
      ${task.estimate === null
        ? null
        : html`<span class="task-estimate" title="Estimación"><span class="visually-hidden">Estimación </span>Est. ${task.estimate}</span>`}
      ${task.comments.length === 0
        ? null
        : html`<span class="task-comments" title="Comentarios"><span class="visually-hidden">Comentarios </span>${task.comments.length}</span>`}
      ${task.description.trim() === '' ? null : DESCRIPTION_GLYPH}
    </div>
  `;
}

/**
 * Card contract for other layers: `article.task-card[data-task-id][data-column-id]`, focusable
 * (`tabindex=0`) with an accessible name; action buttons use `data-action="edit|delete"`.
 */
export function TaskCard({
  task,
  columnTitle,
  labels,
  referenceDate,
  onEdit,
  onDelete,
  onOpen,
  moves,
  selected = false,
  onSelect,
}: TaskCardProps): HTMLElement {
  const card = render(html`
    <article
      class="task-card"
      tabindex="0"
      draggable="true"
      aria-label="${describeTask(task, columnTitle, referenceDate, labels)}"
      aria-describedby="${MOVE_HELP_ID}"
      data-task-id="${task.id}"
      data-column-id="${task.columnId}"
      data-priority="${task.priority}"
    >
      ${onSelect === undefined ? null : SelectCheckbox(task)}
      <h3 class="task-title">
        <button type="button" class="task-open" title="${task.title}" aria-label="Abrir detalle: ${task.title}" data-action="open-detail">${task.title}</button>
      </h3>
      ${TaskMeta(task, labels, referenceDate)}
      <div class="task-footer">
        ${moves === undefined ? null : MoveControls(task)}
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Editar tarjeta: ${task.title}" data-action="edit"><span class="task-action-label">Editar</span></button>
        <button type="button" class="btn btn-ghost btn-sm" aria-label="Eliminar tarjeta: ${task.title}" data-action="delete"><span class="task-action-label">Eliminar</span></button>
      </div>
    </article>
  `);

  if (onSelect !== undefined) {
    // Dragging a selected card moves only that card; bulk moves go through the BulkBar.
    card.classList.toggle('selected', selected);
    card.setAttribute('aria-selected', String(selected));
    requireElement<HTMLInputElement>(card, '.task-select-input').checked = selected;
  }
  if (moves !== undefined) {
    for (const { action, icon } of MOVE_BUTTONS) {
      const button = requireElement<HTMLButtonElement>(card, `.task-move-btn[data-action="${action}"]`);
      button.append(createIcon(icon));
      button.disabled = !moves[action];
    }
  }
  // icons stand in for the labels on touch devices (CSS decides which one shows)
  for (const [action, icon] of [['edit', 'pencil'], ['delete', 'trash']] as const) {
    const glyph = createIcon(icon);
    glyph.classList.add('task-action-icon');
    requireElement<HTMLButtonElement>(card, `[data-action="${action}"]`).prepend(glyph);
  }
  const progress = getSubtaskProgress(task.subtasks);
  const bar = card.querySelector<HTMLElement>('.subtask-bar > span');
  bar?.style.setProperty('--done', String(progress.completed / progress.total));

  on(card, {
    select: (_checkbox, event) => {
      event.stopPropagation();
      if (event instanceof MouseEvent) onSelect?.(task, event.shiftKey);
    },
    'open-detail': () => onOpen?.(task),
    edit: () => onEdit(task),
    delete: () => onDelete(task),
  });

  return card;
}
