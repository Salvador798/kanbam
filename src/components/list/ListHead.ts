import type { SortKey, SortSpec } from '../../stores/index.ts';
import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';

export interface ListColumn {
  /** Names the column for the stylesheet (`data-col`): its width, and whether a narrow table drops it. */
  readonly id: string;
  readonly header: string;
  readonly sortKey?: SortKey;
}

export const LIST_COLUMNS: readonly ListColumn[] = [
  { id: 'title', header: 'Título', sortKey: 'title' },
  { id: 'column', header: 'Columna', sortKey: 'column' },
  { id: 'priority', header: 'Prioridad', sortKey: 'priority' },
  { id: 'labels', header: 'Etiquetas' },
  { id: 'due', header: 'Fecha límite', sortKey: 'dueDate' },
  { id: 'subtasks', header: 'Subtareas' },
  { id: 'updated', header: 'Actualizada', sortKey: 'updatedAt' },
];

function ariaSort(sort: SortSpec, key: SortKey): string {
  if (sort.key !== key) return 'none';
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

function HeaderCell(column: ListColumn, sort: SortSpec): Template {
  const { sortKey } = column;
  if (sortKey === undefined) return html`<th scope="col" class="list-unsortable" data-col="${column.id}">${column.header}</th>`;
  return html`
    <th scope="col" data-col="${column.id}" data-sort-key="${sortKey}" aria-sort="${ariaSort(sort, sortKey)}">
      <button class="list-sort" type="button" data-action="sort">${column.header}</button>
    </th>
  `;
}

/**
 * The table's column group and header row: the select-all box and the real column headers, as the
 * list and its loading state both draw them. The layout is fixed, so the widths in the stylesheet
 * (by `data-col`) are the same for both and the title takes the rest.
 */
export function ListHead(sort: SortSpec): Template {
  return html`
    <colgroup>
      <col data-col="select" />
      ${LIST_COLUMNS.map((column) => html`<col data-col="${column.id}" />`)}
    </colgroup>
    <thead>
      <tr>
        <th class="list-select" scope="col" data-col="select">
          <input type="checkbox" aria-label="Seleccionar todas las tarjetas visibles" data-action="select-all-rows" />
        </th>
        ${LIST_COLUMNS.map((column) => HeaderCell(column, sort))}
      </tr>
    </thead>
  `;
}
