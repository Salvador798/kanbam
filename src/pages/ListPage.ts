import { listRows, sortRows } from '../stores/index.ts';
import type { BoardStore, SortKey, SortSpec, TaskRow } from '../stores/index.ts';
import { relativeTime } from '../stores/selectors/activity.ts';
import { PRIORITY_LABELS } from '../domain/index.ts';
import { html, on, render } from '../lib/html.ts';
import type { Template } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';
import { formatCalendarDate, getDueBadge, getSubtaskSummary } from '../stores/selectors/view-model.ts';

export interface ListPageProps {
  readonly store: BoardStore;
}

interface Column {
  readonly header: string;
  readonly sortKey?: SortKey;
}

const COLUMNS: readonly Column[] = [
  { header: 'Título', sortKey: 'title' },
  { header: 'Columna', sortKey: 'column' },
  { header: 'Prioridad', sortKey: 'priority' },
  { header: 'Etiquetas' },
  { header: 'Fecha límite', sortKey: 'dueDate' },
  { header: 'Subtareas' },
  { header: 'Actualizada', sortKey: 'updatedAt' },
];

/** Keys whose natural first direction is "most important / newest first". */
const DESC_FIRST: ReadonlySet<SortKey> = new Set<SortKey>(['priority', 'updatedAt']);

function nextSort(current: SortSpec, key: SortKey): SortSpec {
  if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  return { key, direction: DESC_FIRST.has(key) ? 'desc' : 'asc' };
}

const isSortKey = (value: string | undefined): value is SortKey =>
  COLUMNS.some((column) => column.sortKey === value);

function ariaSort(sort: SortSpec, key: SortKey): string {
  if (sort.key !== key) return 'none';
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

// ---- sub-templates ----------------------------------------------------------------------

function HeaderCell(column: Column, sort: SortSpec): Template {
  const { sortKey } = column;
  if (sortKey === undefined) return html`<th scope="col" class="list-unsortable">${column.header}</th>`;
  return html`
    <th scope="col" data-sort-key="${sortKey}" aria-sort="${ariaSort(sort, sortKey)}">
      <button class="list-sort" type="button" data-action="sort">${column.header}</button>
    </th>
  `;
}

function DueCell(row: TaskRow, referenceDate: Date): Template {
  const { dueDate } = row.task;
  const badge = getDueBadge(dueDate, referenceDate);
  const due =
    dueDate === null
      ? html`<span class="list-muted">Sin fecha</span>`
      : html`<span class="list-due">${formatCalendarDate(dueDate)}</span>`;
  if (badge === null) return html`<td data-label="Fecha límite">${due}</td>`;
  return html`
    <td data-label="Fecha límite" data-status="${badge.status}">
      ${due}<span class="list-due-status">${badge.label}</span>
    </td>
  `;
}

function LabelsCell(row: TaskRow): Template {
  if (row.labels.length === 0) return html`<td data-label="Etiquetas"><span class="list-muted">—</span></td>`;
  return html`
    <td data-label="Etiquetas">
      <ul class="chip-list" aria-label="Etiquetas">
        ${row.labels.map((label) => html`<li class="label-chip label-${label.color}">${label.name}</li>`)}
      </ul>
    </td>
  `;
}

function TaskRowTemplate(row: TaskRow, isSelected: boolean, referenceDate: Date): Template {
  const { task } = row;
  const updated = relativeTime(task.updatedAt, referenceDate);
  return html`
    <tr class="${isSelected ? 'is-selected' : ''}" data-task-id="${task.id}" aria-selected="${String(isSelected)}">
      <td class="list-select">
        <input type="checkbox" aria-label="Seleccionar tarjeta: ${task.title}" data-action="select-row" />
      </td>
      <td data-label="Título">
        <button class="list-title" type="button" data-action="open-detail">${task.title}</button>
        ${row.blocked && html`<span class="list-flag">Bloqueada</span>`}
      </td>
      <td data-label="Columna">${row.columnTitle}</td>
      <td data-label="Prioridad">${PRIORITY_LABELS[task.priority]}</td>
      ${LabelsCell(row)}
      ${DueCell(row, referenceDate)}
      <td data-label="Subtareas">${getSubtaskSummary(task) ?? '—'}</td>
      <td data-label="Actualizada"><time datetime="${task.updatedAt}">${updated === '' ? '—' : updated}</time></td>
    </tr>
  `;
}

function EmptyList(hasFilters: boolean): Template {
  return html`
    <p class="list-empty">
      ${hasFilters ? 'Ninguna tarjeta coincide con los filtros actuales.' : 'Aún no hay tarjetas en este tablero.'}
    </p>
  `;
}

function ListTable(rows: readonly TaskRow[], selected: ReadonlySet<string>, sort: SortSpec, referenceDate: Date): Template {
  return html`
    <div class="list-scroll">
      <table class="list-table">
        <caption class="visually-hidden">Lista de tarjetas: ${rows.length} ${rows.length === 1 ? 'tarjeta' : 'tarjetas'}</caption>
        <thead>
          <tr>
            <th class="list-select" scope="col">
              <input type="checkbox" aria-label="Seleccionar todas las tarjetas visibles" data-action="select-all-rows" />
            </th>
            ${COLUMNS.map((column) => HeaderCell(column, sort))}
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => TaskRowTemplate(row, selected.has(row.task.id), referenceDate))}
        </tbody>
      </table>
    </div>
  `;
}

// ---- page -------------------------------------------------------------------------------

export function ListPage({ store }: ListPageProps): HTMLElement {
  const referenceDate = store.getReferenceDate();
  const sort = store.getSort();
  const rows = sortRows(listRows(store.getBoard(), store.getFilters(), referenceDate), sort);
  const selected = new Set(store.getSelection());

  const root = render(html`
    <section class="list-view" aria-label="Lista de tarjetas" data-shortcut-collection>
      ${rows.length === 0 ? EmptyList(store.hasActiveFilters()) : ListTable(rows, selected, sort, referenceDate)}
    </section>
  `);
  if (rows.length === 0) return root;

  // checkbox state is a live property, not an attribute
  const selectAll = requireElement<HTMLInputElement>(root, '[data-action="select-all-rows"]');
  selectAll.checked = selected.size === rows.length;
  selectAll.indeterminate = selected.size > 0 && selected.size < rows.length;
  for (const checkbox of root.querySelectorAll<HTMLInputElement>('[data-action="select-row"]')) {
    checkbox.checked = checkbox.closest('tr')?.getAttribute('aria-selected') === 'true';
  }

  // the store re-renders synchronously and may replace this page: look the target up again
  const focusLater = (selector: string): void => {
    document.querySelector<HTMLElement>(selector)?.focus();
  };

  on(root, {
    'select-all-rows': () => {
      if (selected.size === rows.length) store.clearSelection();
      else store.selectAllVisible();
      focusLater('[data-action="select-all-rows"]');
    },
    'select-row': (checkbox, event) => {
      const taskId = checkbox.closest<HTMLElement>('[data-task-id]')?.dataset.taskId;
      if (taskId === undefined) return;
      const anchor = store.getSelection().at(-1);
      if (event instanceof MouseEvent && event.shiftKey && anchor !== undefined && anchor !== taskId) {
        store.selectRange(anchor, taskId);
      } else {
        store.toggleSelected(taskId);
      }
    },
    sort: (button) => {
      const key = button.closest<HTMLElement>('[data-sort-key]')?.dataset.sortKey;
      if (!isSortKey(key)) return;
      store.setSort(nextSort(store.getSort(), key));
      focusLater(`[data-sort-key="${key}"] button`);
    },
  });
  return root;
}
