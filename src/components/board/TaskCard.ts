import { PRIORITY_LABELS, getSubtaskProgress } from '../../domain/index.ts';
import type { Label, Task } from '../../domain/index.ts';
import { el } from '../../lib/utils/dom.ts';
import type { MoveAction } from '../../lib/interaction/index.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import type { IconName } from '../../lib/utils/icons.ts';
import { describeTask, getDueBadge, getSubtaskSummary, labelsOf } from '../../stores/selectors/view-model.ts';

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

/** Id of the visually hidden paragraph (rendered once by `App`) describing Alt+arrow movement. */
export const MOVE_HELP_ID = 'kanban-move-help';

const MOVE_BUTTONS: ReadonlyArray<{ action: MoveAction; icon: IconName; label: string }> = [
  { action: 'move-left', icon: 'arrow-left', label: 'Mover a la columna anterior' },
  { action: 'move-up', icon: 'arrow-up', label: 'Mover hacia arriba' },
  { action: 'move-down', icon: 'arrow-down', label: 'Mover hacia abajo' },
  { action: 'move-right', icon: 'arrow-right', label: 'Mover a la columna siguiente' },
];

function MoveControls(task: Task, moves: Readonly<Record<MoveAction, boolean>>): HTMLElement {
  const group = el('div', {
    className: 'task-move',
    attrs: { role: 'group', 'aria-label': `Mover tarjeta: ${task.title}` },
  });
  for (const { action, icon, label } of MOVE_BUTTONS) {
    const button = el('button', {
      className: 'btn btn-ghost btn-sm task-move-btn',
      attrs: { type: 'button', 'aria-label': `${label}: ${task.title}`, title: label },
    });
    button.append(createIcon(icon));
    button.dataset.action = action;
    button.disabled = !moves[action];
    group.append(button);
  }
  return group;
}

/** Decorative "blocked" glyph (static geometry); the adjacent text carries the meaning. */
function blockIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [name, value] of Object.entries({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  })) {
    svg.setAttribute(name, value);
  }
  svg.classList.add('icon', 'task-blocked-icon');
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '9');
  const slash = document.createElementNS(ns, 'path');
  slash.setAttribute('d', 'm5.6 5.6 12.8 12.8');
  svg.append(circle, slash);
  return svg;
}

function createActionButton(
  label: string,
  ariaLabel: string,
  action: string,
  handler: () => void,
): HTMLButtonElement {
  const button = el('button', {
    className: 'btn btn-ghost btn-sm',
    text: label,
    attrs: { type: 'button', 'aria-label': ariaLabel },
  });
  button.dataset.action = action;
  button.addEventListener('click', handler);
  return button;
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
  const card = el('article', {
    className: 'task-card',
    attrs: {
      tabindex: '0',
      'aria-label': describeTask(task, columnTitle, referenceDate, labels),
      'aria-describedby': MOVE_HELP_ID,
    },
  });
  card.draggable = true;
  card.dataset.taskId = task.id;
  card.dataset.columnId = task.columnId;
  card.dataset.priority = task.priority;

  if (onSelect !== undefined) {
    // Dragging a selected card moves only that card; bulk moves go through the BulkBar.
    card.classList.toggle('selected', selected);
    card.setAttribute('aria-selected', String(selected));
    const checkbox = el('input', {
      className: 'task-select-input',
      attrs: { type: 'checkbox', 'aria-label': `Seleccionar: ${task.title}` },
    });
    checkbox.checked = selected;
    checkbox.dataset.action = 'select';
    checkbox.draggable = false;
    checkbox.addEventListener('click', (event) => {
      event.stopPropagation();
      onSelect(task, event.shiftKey);
    });
    card.append(
      el('label', { className: 'task-select' }, checkbox, el('span', { className: 'task-select-mark', attrs: { 'aria-hidden': 'true' } })),
    );
  }

  const open = el('button', {
    className: 'task-open',
    text: task.title,
    attrs: { type: 'button', 'aria-label': `Abrir detalle: ${task.title}` },
  });
  open.dataset.action = 'open-detail';
  open.addEventListener('click', () => onOpen?.(task));
  card.append(el('h3', { className: 'task-title' }, open));
  if (task.blocked !== null) {
    card.append(
      el(
        'p',
        { className: 'task-blocked', attrs: { title: task.blocked.reason } },
        blockIcon(),
        el('span', { className: 'task-blocked-label', text: 'Bloqueada' }),
        el('span', { className: 'task-blocked-reason', text: `: ${task.blocked.reason}` }),
      ),
    );
  }
  if (task.description.trim() !== '') {
    card.append(el('p', { className: 'task-desc', text: task.description }));
  }

  const meta = el('div', { className: 'task-meta' });
  meta.append(
    el(
      'span',
      { className: `task-priority prio-${task.priority}` },
      el('span', { className: 'visually-hidden', text: 'Prioridad ' }),
      PRIORITY_LABELS[task.priority],
    ),
  );
  for (const label of labelsOf(task, labels)) {
    // `color` is a closed enum key (LabelColor), safe to use as a class suffix
    meta.append(el('span', { className: `task-tag label-chip label-${label.color}`, text: label.name }));
  }
  const due = getDueBadge(task.dueDate, referenceDate);
  if (due) {
    meta.append(el('span', { className: `task-due due-${due.status}`, text: due.text }));
  }
  const progress = getSubtaskProgress(task.subtasks);
  const summary = getSubtaskSummary(task);
  if (summary !== null) {
    const bar = el('span', { className: 'subtask-bar', attrs: { 'aria-hidden': 'true' } }, el('span'));
    const fill = bar.firstElementChild;
    if (fill instanceof HTMLElement) fill.style.setProperty('--done', String(progress.completed / progress.total));
    meta.append(
      el(
        'span',
        {
          className: 'subtask-progress',
          attrs: { title: 'Subtareas completadas / total' },
        },
        el('span', { className: 'visually-hidden', text: 'Subtareas ' }),
        summary,
        bar,
      ),
    );
  }
  if (task.estimate !== null) {
    meta.append(
      el(
        'span',
        { className: 'task-estimate', attrs: { title: 'Estimación' } },
        el('span', { className: 'visually-hidden', text: 'Estimación ' }),
        `Est. ${task.estimate}`,
      ),
    );
  }
  if (task.comments.length > 0) {
    meta.append(
      el(
        'span',
        { className: 'task-comments', attrs: { title: 'Comentarios' } },
        el('span', { className: 'visually-hidden', text: 'Comentarios ' }),
        String(task.comments.length),
      ),
    );
  }
  card.append(meta);

  card.append(
    el(
      'div',
      { className: 'task-footer' },
      ...(moves ? [MoveControls(task, moves)] : []),
      createActionButton('Editar', `Editar tarjeta: ${task.title}`, 'edit', () => onEdit(task)),
      createActionButton('Eliminar', `Eliminar tarjeta: ${task.title}`, 'delete', () =>
        onDelete(task),
      ),
    ),
  );

  return card;
}
