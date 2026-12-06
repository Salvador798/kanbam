import type { Column as ColumnModel, Label, Task, WipEvaluation } from '../../domain/index.ts';
import type { MoveAction } from '../../lib/interaction/index.ts';
import { html, render } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { getWipView } from '../../stores/selectors/view-model.ts';
import { TaskCard } from './TaskCard.ts';

export interface ColumnProps {
  column: ColumnModel;
  labels: readonly Label[];
  referenceDate: Date;
  tasks: readonly Task[];
  wip: WipEvaluation;
  hasActiveFilters: boolean;
  onEditTask: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  onOpenTask?: ((task: Task) => void) | undefined;
  getMoves?: (task: Task) => Readonly<Record<MoveAction, boolean>>;
  isSelected?: (task: Task) => boolean;
  onSelectTask?: ((task: Task, extend: boolean) => void) | undefined;
}

function emptyMessage(hasActiveFilters: boolean): string {
  return hasActiveFilters
    ? 'Sin coincidencias con los filtros.'
    : 'Sin tarjetas. Arrastra una aquí o crea una nueva.';
}

export function Column({
  column,
  labels,
  referenceDate,
  tasks,
  wip,
  hasActiveFilters,
  onEditTask,
  onDeleteTask,
  onOpenTask,
  getMoves,
  isSelected,
  onSelectTask,
}: ColumnProps): HTMLElement {
  const titleId = `column-title-${column.id}`;
  const view = getWipView(wip);
  // one accessible name for the whole counter; the visible parts are decorative duplicates
  const countLabel = `${tasks.length} ${tasks.length === 1 ? 'tarjeta' : 'tarjetas'}`;

  const section = render(html`
    <section class="column" aria-labelledby="${titleId}" data-column-id="${column.id}" data-wip-status="${wip.status}">
      <div class="column-header">
        <h2 class="column-title" id="${titleId}">${column.title}</h2>
        <span class="column-meta" role="img" aria-label="${view?.ariaLabel ?? countLabel}">
          ${view?.statusText == null ? null : html`<span class="wip-status" aria-hidden="true">${view.statusText}</span>`}
          <span class="column-count" aria-hidden="true">${view === null ? String(tasks.length) : view.text}</span>
        </span>
      </div>
      <div class="capacity" aria-hidden="true"><span class="capacity-fill"></span></div>
      <div class="column-list" data-column-id="${column.id}"></div>
    </section>
  `);

  if (wip.limit !== null) {
    const fill = requireElement<HTMLElement>(section, '.capacity-fill');
    fill.style.setProperty('--fill', String(Math.min(1, wip.count / wip.limit)));
  }
  const list = requireElement<HTMLElement>(section, '.column-list');

  if (tasks.length === 0) {
    list.append(
      render(html`<p class="column-empty">${emptyMessage(hasActiveFilters)}</p>`),
    );
  } else {
    list.append(
      ...tasks.map((task) =>
        TaskCard({
          task,
          columnTitle: column.title,
          labels,
          referenceDate,
          onEdit: onEditTask,
          onDelete: onDeleteTask,
          ...(onOpenTask === undefined ? {} : { onOpen: onOpenTask }),
          moves: getMoves?.(task),
          selected: isSelected?.(task) ?? false,
          ...(onSelectTask === undefined ? {} : { onSelect: onSelectTask }),
        }),
      ),
    );
  }

  return section;
}
