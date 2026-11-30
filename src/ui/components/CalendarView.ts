import { monthGrid, tasksByDueDate, undatedCount } from '../../application/index.ts';
import type { BoardStore } from '../../application/index.ts';
import { getDueDateEvaluation } from '../../domain/index.ts';
import type { Task } from '../../domain/index.ts';
import { el } from '../utils/dom.ts';

/** Navigation state; kept by the caller so it survives store-driven re-renders. */
export interface CalendarCursor {
  year: number;
  /** 1-12. */
  month: number;
  /** `YYYY-MM-DD` of the cell that holds the roving tabindex. */
  focusDate: string;
  /** Days whose "+N más" list is expanded. */
  readonly expanded: Set<string>;
}

export interface CalendarViewProps {
  readonly store: BoardStore;
  readonly cursor?: CalendarCursor | undefined;
}

const MAX_VISIBLE = 3;
const DAY_MS = 86_400_000;
const WEEKDAYS: readonly { readonly short: string; readonly full: string }[] = [
  { short: 'L', full: 'lunes' },
  { short: 'M', full: 'martes' },
  { short: 'X', full: 'miércoles' },
  { short: 'J', full: 'jueves' },
  { short: 'V', full: 'viernes' },
  { short: 'S', full: 'sábado' },
  { short: 'D', full: 'domingo' },
];

const monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const isoDay = (referenceDate: Date): string => referenceDate.toISOString().slice(0, 10);

export function createCalendarCursor(referenceDate: Date): CalendarCursor {
  const today = isoDay(referenceDate);
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)), focusDate: today, expanded: new Set() };
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function shiftMonth(date: string, months: number): string {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function CalendarView({ store, cursor: given }: CalendarViewProps): HTMLElement {
  const referenceDate = store.getReferenceDate();
  const today = isoDay(referenceDate);
  const cursor = given ?? createCalendarCursor(referenceDate);
  const root = el('section', { className: 'calendar-view', attrs: { 'aria-label': 'Calendario de fechas límite' } });
  root.setAttribute('data-shortcut-collection', '');

  const goTo = (date: string, focus: boolean): void => {
    cursor.focusDate = date;
    cursor.year = Number(date.slice(0, 4));
    cursor.month = Number(date.slice(5, 7));
    draw(focus ? 'cell' : null);
  };

  function draw(focus: 'cell' | string | null): void {
    const weeks = monthGrid(cursor.year, cursor.month, 1);
    const days = weeks.flat();
    const first = days[0]?.date ?? today;
    const last = days[days.length - 1]?.date ?? today;
    if (!days.some((day) => day.date === cursor.focusDate)) cursor.focusDate = days.find((day) => day.inMonth)?.date ?? first;
    const board = store.getBoard();
    const filters = store.getFilters();
    const byDate = tasksByDueDate(board, filters, { from: first, to: last }, referenceDate);

    // ---- controls ------------------------------------------------------------------------
    const control = (label: string, action: string, text: string, onClick: () => void): HTMLButtonElement => {
      const button = el('button', { className: 'btn btn-outline btn-sm', text, attrs: { type: 'button', 'aria-label': label } });
      button.dataset.action = action;
      button.addEventListener('click', onClick);
      return button;
    };
    const header = el(
      'div',
      { className: 'cal-header' },
      el('h2', { className: 'cal-title', text: monthFormat.format(Date.UTC(cursor.year, cursor.month - 1, 1)), attrs: { 'aria-live': 'polite' } }),
      el(
        'div',
        { className: 'cal-controls', attrs: { role: 'group', 'aria-label': 'Navegar por meses' } },
        control('Mes anterior', 'prev-month', '‹', () => goTo(shiftMonth(`${cursor.year}-${String(cursor.month).padStart(2, '0')}-01`, -1), false)),
        control('Ir a hoy', 'today', 'Hoy', () => goTo(today, false)),
        control('Mes siguiente', 'next-month', '›', () => goTo(shiftMonth(`${cursor.year}-${String(cursor.month).padStart(2, '0')}-01`, 1), false)),
      ),
    );

    // ---- grid ----------------------------------------------------------------------------
    const headRow = el('div', { className: 'cal-row', attrs: { role: 'row' } });
    for (const weekday of WEEKDAYS) {
      headRow.append(
        el(
          'div',
          { className: 'cal-weekday', attrs: { role: 'columnheader' } },
          el('span', { text: weekday.short, attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'visually-hidden', text: weekday.full }),
        ),
      );
    }

    const renderTask = (task: Task): HTMLButtonElement => {
      const overdue = getDueDateEvaluation(task.dueDate, referenceDate).status === 'overdue';
      const button = el('button', { className: `cal-task${overdue ? ' is-overdue' : ''}`, attrs: { type: 'button', title: task.title } });
      if (overdue) button.append(el('span', { className: 'visually-hidden', text: 'Vencida: ' }));
      button.append(el('span', { className: 'cal-task-title', text: task.title }));
      button.dataset.action = 'open-detail';
      button.dataset.taskId = task.id;
      return button;
    };

    const renderCell = (date: string, inMonth: boolean): HTMLElement => {
      const tasks = byDate.get(date) ?? [];
      const overdueCount = tasks.filter((task) => getDueDateEvaluation(task.dueDate, referenceDate).status === 'overdue').length;
      const cellEl = el('div', {
        className: `cal-cell${inMonth ? '' : ' is-outside'}${date === today ? ' is-today' : ''}`,
        attrs: { role: 'gridcell', tabindex: date === cursor.focusDate ? '0' : '-1' },
      });
      cellEl.dataset.date = date;
      if (overdueCount > 0) cellEl.setAttribute('data-overdue', 'true');
      if (date === today) cellEl.setAttribute('aria-current', 'date');

      const dayHead = el(
        'div',
        { className: 'cal-day' },
        el('span', { className: 'cal-num', text: String(Number(date.slice(8, 10))), attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'visually-hidden', text: dayFormat.format(Date.parse(`${date}T00:00:00Z`)) }),
      );
      if (date === today) dayHead.append(el('span', { className: 'cal-today-mark', text: 'Hoy' }));
      if (overdueCount > 0) dayHead.append(el('span', { className: 'cal-overdue-mark', text: overdueCount === 1 ? '1 vencida' : `${overdueCount} vencidas` }));
      cellEl.append(dayHead);

      const expanded = cursor.expanded.has(date);
      const shown = expanded ? tasks : tasks.slice(0, MAX_VISIBLE);
      if (shown.length > 0) cellEl.append(el('div', { className: 'cal-tasks' }, ...shown.map(renderTask)));
      if (tasks.length > MAX_VISIBLE) {
        const more = el('button', {
          className: 'cal-more',
          text: expanded ? 'Mostrar menos' : `+${tasks.length - MAX_VISIBLE} más`,
          attrs: { type: 'button', 'aria-expanded': String(expanded) },
        });
        more.dataset.action = 'toggle-more';
        more.addEventListener('click', () => {
          if (expanded) cursor.expanded.delete(date);
          else cursor.expanded.add(date);
          draw(`[data-date="${date}"] [data-action="toggle-more"]`);
        });
        cellEl.append(more);
      }
      return cellEl;
    };

    const rows = weeks.map((week) =>
      el('div', { className: 'cal-row', attrs: { role: 'row' } }, ...week.map((day) => renderCell(day.date, day.inMonth))),
    );
    const grid = el(
      'div',
      { className: 'cal-grid', attrs: { role: 'grid', 'aria-label': monthFormat.format(Date.UTC(cursor.year, cursor.month - 1, 1)) } },
      headRow,
      ...rows,
    );

    grid.addEventListener('keydown', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.dataset.date === undefined) return;
      const date = target.dataset.date;
      const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
      const moves: Readonly<Record<string, string>> = {
        ArrowLeft: shiftDate(date, -1),
        ArrowRight: shiftDate(date, 1),
        ArrowUp: shiftDate(date, -7),
        ArrowDown: shiftDate(date, 7),
        Home: shiftDate(date, -weekday),
        End: shiftDate(date, 6 - weekday),
        PageUp: shiftMonth(date, -1),
        PageDown: shiftMonth(date, 1),
      };
      const next = moves[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const inGrid = grid.querySelector<HTMLElement>(`[data-date="${next}"]`);
      if (inGrid !== null && event.key !== 'PageUp' && event.key !== 'PageDown') {
        target.tabIndex = -1;
        inGrid.tabIndex = 0;
        cursor.focusDate = next;
        inGrid.focus();
      } else {
        goTo(next, true);
      }
    });

    const undated = undatedCount(board, filters, referenceDate);
    root.replaceChildren(
      header,
      el('div', { className: 'cal-scroll' }, grid),
      ...(undated > 0 ? [el('p', { className: 'cal-note', text: `${plural(undated, 'tarjeta', 'tarjetas')} sin fecha límite` })] : []),
    );

    if (focus === 'cell') root.querySelector<HTMLElement>(`[data-date="${cursor.focusDate}"]`)?.focus();
    else if (focus !== null) root.querySelector<HTMLElement>(focus)?.focus();
  }

  draw(null);
  return root;
}
