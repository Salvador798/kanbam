import { listRows, sortRows } from '../stores/index.ts';
import type { BoardStore, SortKey, SortSpec, TaskRow } from '../stores/index.ts';
import { relativeTime } from '../stores/selectors/activity.ts';
import { PRIORITY_LABELS } from '../domain/index.ts';
import { ListHead, LIST_COLUMNS } from '../components/list/ListHead.ts';
import { html, on, render } from '../lib/html.ts';
import type { Template } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';
import { formatCalendarDate, getDueBadge, getSubtaskSummary } from '../stores/selectors/view-model.ts';

export interface ListPageProps {
  readonly store: BoardStore;
}

/** Keys whose natural first direction is "most important / newest first". */
const DESC_FIRST: ReadonlySet<SortKey> = new Set<SortKey>(['priority', 'updatedAt']);

function nextSort(current: SortSpec, key: SortKey): SortSpec {
  if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  return { key, direction: DESC_FIRST.has(key) ? 'desc' : 'asc' };
}

const isSortKey = (value: string | undefined): value is SortKey =>
  LIST_COLUMNS.some((column) => column.sortKey === value);

// ---- sub-templates ----------------------------------------------------------------------

function DueCell(row: TaskRow, referenceDate: Date): Template {
  const { dueDate } = row.task;
  const badge = getDueBadge(dueDate, referenceDate);
  const due =
    dueDate === null
      ? html`<span class="list-muted">Sin fecha</span>`
      : html`<span class="list-due">${formatCalendarDate(dueDate)}</span>`;
  if (badge === null) return html`<td data-col="due" data-label="Fecha límite">${due}</td>`;
  return html`
    <td data-col="due" data-label="Fecha límite" data-status="${badge.status}">
      ${due}<span class="list-due-status">${badge.label}</span>
    </td>
  `;
}

/** At most this many chips fit the cell; the rest are counted in a "+N" chip. */
const MAX_CHIPS = 2;

function LabelsCell(row: TaskRow): Template {
  if (row.labels.length === 0) return html`<td data-col="labels" data-label="Etiquetas"><span class="list-muted">—</span></td>`;
  const hidden = row.labels.length - MAX_CHIPS;
  return html`
    <td data-col="labels" data-label="Etiquetas">
      <ul class="chip-list" aria-label="Etiquetas">
        ${row.labels.slice(0, MAX_CHIPS).map((label) => html`<li class="label-chip label-${label.color}">${label.name}</li>`)}
        ${hidden > 0 && html`<li class="label-chip list-more" title="${row.labels.slice(MAX_CHIPS).map((label) => label.name).join(', ')}">+${hidden}</li>`}
      </ul>
    </td>
  `;
}

function TaskRowTemplate(row: TaskRow, isSelected: boolean, referenceDate: Date): Template {
  const { task } = row;
  const updated = relativeTime(task.updatedAt, referenceDate);
  return html`
    <tr class="${isSelected ? 'is-selected' : ''}" data-task-id="${task.id}" aria-selected="${String(isSelected)}">
      <td class="list-select" data-col="select">
        <input type="checkbox" aria-label="Seleccionar tarjeta: ${task.title}" data-action="select-row" />
      </td>
      <td data-col="title" data-label="Título">
        <div class="list-title-cell">
          <button class="list-title" type="button" data-action="open-detail"><span class="list-title-text">${task.title}</span></button>
          ${row.blocked && html`<span class="list-flag">Bloqueada</span>`}
        </div>
      </td>
      <td data-col="column" data-label="Columna">${row.columnTitle}</td>
      <td data-col="priority" data-label="Prioridad">${PRIORITY_LABELS[task.priority]}</td>
      ${LabelsCell(row)}
      ${DueCell(row, referenceDate)}
      <td data-col="subtasks" data-label="Subtareas">${getSubtaskSummary(task) ?? '—'}</td>
      <td data-col="updated" data-label="Actualizada"><time datetime="${task.updatedAt}">${updated === '' ? '—' : updated}</time></td>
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
        ${ListHead(sort)}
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
