import { listRows, sortRows } from '../stores/index.ts';
import type { BoardStore, SortKey, SortSpec, TaskRow } from '../stores/index.ts';
import { relativeTime } from '../stores/selectors/activity.ts';
import { PRIORITY_LABELS } from '../domain/index.ts';
import { el } from '../lib/utils/dom.ts';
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

function cell(label: string, ...children: readonly (Node | string)[]): HTMLTableCellElement {
  const td = el('td', {}, ...children);
  td.setAttribute('data-label', label);
  return td;
}

export function ListPage({ store }: ListPageProps): HTMLElement {
  const root = el('section', { className: 'list-view', attrs: { 'aria-label': 'Lista de tarjetas' } });
  root.setAttribute('data-shortcut-collection', '');

  const referenceDate = store.getReferenceDate();
  const sort = store.getSort();
  const rows = sortRows(listRows(store.getBoard(), store.getFilters(), referenceDate), sort);

  if (rows.length === 0) {
    root.append(
      el('p', {
        className: 'list-empty',
        text: store.hasActiveFilters()
          ? 'Ninguna tarjeta coincide con los filtros actuales.'
          : 'Aún no hay tarjetas en este tablero.',
      }),
    );
    return root;
  }

  const selected = new Set(store.getSelection());
  const focusLater = (selector: string): void => {
    // the store re-renders synchronously and may replace this element: look the target up again
    document.querySelector<HTMLElement>(selector)?.focus();
  };

  // ---- header ----------------------------------------------------------------------------
  const headerRow = el('tr');
  const selectAll = el('input', {
    attrs: { type: 'checkbox', 'aria-label': 'Seleccionar todas las tarjetas visibles' },
  });
  selectAll.dataset.action = 'select-all-rows';
  selectAll.checked = selected.size === rows.length;
  selectAll.indeterminate = selected.size > 0 && selected.size < rows.length;
  selectAll.addEventListener('click', () => {
    if (selected.size === rows.length) store.clearSelection();
    else store.selectAllVisible();
    focusLater('[data-action="select-all-rows"]');
  });
  headerRow.append(el('th', { className: 'list-select', attrs: { scope: 'col' } }, selectAll));

  for (const column of COLUMNS) {
    const th = el('th', { attrs: { scope: 'col' } });
    if (column.sortKey === undefined) {
      th.textContent = column.header;
      th.classList.add('list-unsortable');
    } else {
      const key = column.sortKey;
      th.dataset.sortKey = key;
      const active = sort.key === key;
      th.setAttribute('aria-sort', active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none');
      const button = el('button', { className: 'list-sort', text: column.header, attrs: { type: 'button' } });
      button.addEventListener('click', () => {
        store.setSort(nextSort(store.getSort(), key));
        focusLater(`[data-sort-key="${key}"] button`);
      });
      th.append(button);
    }
    headerRow.append(th);
  }

  // ---- rows ------------------------------------------------------------------------------
  const renderRow = (row: TaskRow): HTMLTableRowElement => {
    const { task } = row;
    const isSelected = selected.has(task.id);
    const tr = el('tr', { className: isSelected ? 'is-selected' : '' });
    tr.dataset.taskId = task.id;
    tr.setAttribute('aria-selected', String(isSelected));

    const checkbox = el('input', { attrs: { type: 'checkbox', 'aria-label': `Seleccionar tarjeta: ${task.title}` } });
    checkbox.dataset.action = 'select-row';
    checkbox.checked = isSelected;
    checkbox.addEventListener('click', (event) => {
      const anchor = store.getSelection().at(-1);
      if (event.shiftKey && anchor !== undefined && anchor !== task.id) store.selectRange(anchor, task.id);
      else store.toggleSelected(task.id);
    });

    const open = el('button', { className: 'list-title', text: task.title, attrs: { type: 'button' } });
    open.dataset.action = 'open-detail';
    const title = cell('Título', open);
    if (row.blocked) title.append(el('span', { className: 'list-flag', text: 'Bloqueada' }));

    const labels = el('ul', { className: 'chip-list', attrs: { 'aria-label': 'Etiquetas' } });
    labels.append(...row.labels.map((label) => el('li', { className: `label-chip label-${label.color}`, text: label.name })));

    const badge = getDueBadge(task.dueDate, referenceDate);
    const due = cell(
      'Fecha límite',
      task.dueDate === null
        ? el('span', { className: 'list-muted', text: 'Sin fecha' })
        : el('span', { className: 'list-due', text: `${formatCalendarDate(task.dueDate)}` }),
    );
    if (badge !== null) {
      due.dataset.status = badge.status;
      due.append(el('span', { className: 'list-due-status', text: badge.label }));
    }

    const subtasks = getSubtaskSummary(task);
    const updated = relativeTime(task.updatedAt, referenceDate);

    tr.append(
      el('td', { className: 'list-select' }, checkbox),
      title,
      cell('Columna', row.columnTitle),
      cell('Prioridad', PRIORITY_LABELS[task.priority]),
      cell('Etiquetas', row.labels.length === 0 ? el('span', { className: 'list-muted', text: '—' }) : labels),
      due,
      cell('Subtareas', subtasks ?? '—'),
      cell('Actualizada', el('time', { text: updated === '' ? '—' : updated, attrs: { datetime: task.updatedAt } })),
    );
    return tr;
  };

  const table = el(
    'table',
    { className: 'list-table' },
    el('caption', { className: 'visually-hidden', text: `Lista de tarjetas: ${rows.length} ${rows.length === 1 ? 'tarjeta' : 'tarjetas'}` }),
    el('thead', {}, headerRow),
    el('tbody', {}, ...rows.map(renderRow)),
  );
  root.append(el('div', { className: 'list-scroll' }, table));
  return root;
}
