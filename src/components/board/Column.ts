import type { Column as ColumnModel, Label, Task } from '../../domain/index.ts';
import type { MoveAction } from '../../lib/interaction/index.ts';
import { html, render } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { TaskCard } from './TaskCard.ts';

export interface ColumnProps {
  column: ColumnModel;
  labels: readonly Label[];
  referenceDate: Date;
  tasks: readonly Task[];
  hasActiveFilters: boolean;
  onEditTask: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  onOpenTask?: ((task: Task) => void) | undefined;
  getMoves?: (task: Task) => Readonly<Record<MoveAction, boolean>>;
  isSelected?: (task: Task) => boolean;
  onSelectTask?: ((task: Task, extend: boolean) => void) | undefined;
}

/** Text of an empty lane (also drawn, as it is, by the loading state). */
export function emptyMessage(hasActiveFilters: boolean): string {
  return hasActiveFilters
    ? 'Ninguna tarjeta coincide con los filtros.'
    : 'Suelta una tarjeta aquí o crea una con Nueva tarjeta.';
}

export function Column({
  column,
  labels,
  referenceDate,
  tasks,
  hasActiveFilters,
  onEditTask,
  onDeleteTask,
  onOpenTask,
  getMoves,
  isSelected,
  onSelectTask,
}: ColumnProps): HTMLElement {
  const titleId = `column-title-${column.id}`;
  // one accessible name for the whole counter; the visible parts are decorative duplicates
  const countLabel = `${tasks.length} ${tasks.length === 1 ? 'tarjeta' : 'tarjetas'}`;

  const section = render(html`
    <section class="column" id="column-${column.id}" aria-labelledby="${titleId}" data-column-id="${column.id}">
      <div class="column-header">
        <h2 class="column-title" id="${titleId}">${column.title}</h2>
        <span class="column-meta" role="img" aria-label="${countLabel}">
          <span class="column-count" aria-hidden="true">${String(tasks.length)}</span>
        </span>
      </div>
      <div class="column-list" data-column-id="${column.id}"></div>
    </section>
  `);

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
