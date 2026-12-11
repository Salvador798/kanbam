import type { SortKey, SortSpec } from '../../stores/index.ts';
import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';

export interface ListColumn {
  readonly header: string;
  readonly sortKey?: SortKey;
}

export const LIST_COLUMNS: readonly ListColumn[] = [
  { header: 'Título', sortKey: 'title' },
  { header: 'Columna', sortKey: 'column' },
  { header: 'Prioridad', sortKey: 'priority' },
  { header: 'Etiquetas' },
  { header: 'Fecha límite', sortKey: 'dueDate' },
  { header: 'Subtareas' },
  { header: 'Actualizada', sortKey: 'updatedAt' },
];

function ariaSort(sort: SortSpec, key: SortKey): string {
  if (sort.key !== key) return 'none';
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

function HeaderCell(column: ListColumn, sort: SortSpec): Template {
  const { sortKey } = column;
  if (sortKey === undefined) return html`<th scope="col" class="list-unsortable">${column.header}</th>`;
  return html`
    <th scope="col" data-sort-key="${sortKey}" aria-sort="${ariaSort(sort, sortKey)}">
      <button class="list-sort" type="button" data-action="sort">${column.header}</button>
    </th>
  `;
}

/** The table's header row: the select-all box and the real column headers, as the list and its loading state both draw it. */
export function ListHead(sort: SortSpec): Template {
  return html`
    <thead>
      <tr>
        <th class="list-select" scope="col">
          <input type="checkbox" aria-label="Seleccionar todas las tarjetas visibles" data-action="select-all-rows" />
        </th>
        ${LIST_COLUMNS.map((column) => HeaderCell(column, sort))}
      </tr>
    </thead>
  `;
}
