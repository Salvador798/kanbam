import { monthGrid, tasksByDueDate, undatedCount } from '../stores/index.ts';
import type { BoardStore } from '../stores/index.ts';
import { getDueDateEvaluation } from '../domain/index.ts';
import type { Task } from '../domain/index.ts';
import { CalendarHeader, DayHeading, WeekdayHeader, isoDay, monthTitle } from '../components/calendar/calendar-parts.ts';
import { html, on, render, renderFragment } from '../lib/html.ts';
import type { Template } from '../lib/html.ts';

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

export interface CalendarPageProps {
  readonly store: BoardStore;
  readonly cursor?: CalendarCursor | undefined;
}

const MAX_VISIBLE = 3;
const DAY_MS = 86_400_000;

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

// ---- sub-templates ----------------------------------------------------------------------

function TaskButton(task: Task, referenceDate: Date): Template {
  const overdue = getDueDateEvaluation(task.dueDate, referenceDate).status === 'overdue';
  return html`
    <button class="cal-task${overdue ? ' is-overdue' : ''}" type="button" title="${task.title}" data-action="open-detail" data-task-id="${task.id}">
      ${overdue && html`<span class="visually-hidden">Vencida: </span>`}<span class="cal-task-title">${task.title}</span>
    </button>
  `;
}

interface DayCellProps {
  readonly date: string;
  readonly inMonth: boolean;
  readonly today: string;
  readonly focusDate: string;
  readonly tasks: readonly Task[];
  readonly expanded: boolean;
  readonly referenceDate: Date;
}

/** `data-overdue` and `aria-current` are conditional attributes: `CalendarPage` patches them after render. */
function DayCell({ date, inMonth, today, focusDate, tasks, expanded, referenceDate }: DayCellProps): Template {
  const overdueCount = countOverdue(tasks, referenceDate);
  const shown = expanded ? tasks : tasks.slice(0, MAX_VISIBLE);
  return html`
    <div class="cal-cell${inMonth ? '' : ' is-outside'}${date === today ? ' is-today' : ''}" role="gridcell" tabindex="${date === focusDate ? '0' : '-1'}" data-date="${date}">
      ${DayHeading(date, today, overdueCount > 0 && html`<span class="cal-overdue-mark">${overdueCount === 1 ? '1 vencida' : `${overdueCount} vencidas`}</span>`)}
      ${shown.length > 0 && html`<div class="cal-tasks">${shown.map((task) => TaskButton(task, referenceDate))}</div>`}
      ${tasks.length > MAX_VISIBLE &&
      html`<button class="cal-more" type="button" aria-expanded="${String(expanded)}" data-action="toggle-more">${expanded ? 'Mostrar menos' : `+${tasks.length - MAX_VISIBLE} más`}</button>`}
    </div>
  `;
}

function countOverdue(tasks: readonly Task[], referenceDate: Date): number {
  return tasks.filter((task) => getDueDateEvaluation(task.dueDate, referenceDate).status === 'overdue').length;
}

// ---- page -------------------------------------------------------------------------------

export function CalendarPage({ store, cursor: given }: CalendarPageProps): HTMLElement {
  const referenceDate = store.getReferenceDate();
  const today = isoDay(referenceDate);
  const cursor = given ?? createCalendarCursor(referenceDate);
  const root = render(html`
    <section class="calendar-view" aria-label="Calendario de fechas límite" data-shortcut-collection></section>
  `);

  const goTo = (date: string, focus: boolean): void => {
    cursor.focusDate = date;
    cursor.year = Number(date.slice(0, 4));
    cursor.month = Number(date.slice(5, 7));
    draw(focus ? 'cell' : null);
  };

  const monthStart = (): string => `${cursor.year}-${String(cursor.month).padStart(2, '0')}-01`;

  function draw(focus: 'cell' | string | null): void {
    const weeks = monthGrid(cursor.year, cursor.month, 1);
    const days = weeks.flat();
    const first = days[0]?.date ?? today;
    const last = days[days.length - 1]?.date ?? today;
    if (!days.some((day) => day.date === cursor.focusDate)) cursor.focusDate = days.find((day) => day.inMonth)?.date ?? first;
    const board = store.getBoard();
    const filters = store.getFilters();
    const byDate = tasksByDueDate(board, filters, { from: first, to: last }, referenceDate);
    const undated = undatedCount(board, filters, referenceDate);

    root.replaceChildren(
      renderFragment(html`
        ${CalendarHeader(cursor.year, cursor.month)}
        <div class="cal-scroll">
          <div class="cal-grid" role="grid" aria-label="${monthTitle(cursor.year, cursor.month)}">
            ${WeekdayHeader()}
            ${weeks.map(
              (week) => html`
                <div class="cal-row" role="row">
                  ${week.map((day) =>
                    DayCell({
                      date: day.date,
                      inMonth: day.inMonth,
                      today,
                      focusDate: cursor.focusDate,
                      tasks: byDate.get(day.date) ?? [],
                      expanded: cursor.expanded.has(day.date),
                      referenceDate,
                    }),
                  )}
                </div>
              `,
            )}
          </div>
        </div>
        ${undated > 0 && html`<p class="cal-note">${plural(undated, 'tarjeta', 'tarjetas')} sin fecha límite</p>`}
      `),
    );

    for (const cell of root.querySelectorAll<HTMLElement>('.cal-cell')) {
      const date = cell.dataset.date ?? '';
      if (countOverdue(byDate.get(date) ?? [], referenceDate) > 0) cell.setAttribute('data-overdue', 'true');
      if (date === today) cell.setAttribute('aria-current', 'date');
    }

    if (focus === 'cell') root.querySelector<HTMLElement>(`[data-date="${CSS.escape(cursor.focusDate)}"]`)?.focus();
    else if (focus !== null) root.querySelector<HTMLElement>(focus)?.focus();
  }

  on(root, {
    'prev-month': () => goTo(shiftMonth(monthStart(), -1), false),
    today: () => goTo(today, false),
    'next-month': () => goTo(shiftMonth(monthStart(), 1), false),
    'toggle-more': (button) => {
      const date = button.closest<HTMLElement>('[data-date]')?.dataset.date;
      if (date === undefined) return;
      if (cursor.expanded.has(date)) cursor.expanded.delete(date);
      else cursor.expanded.add(date);
      draw(`[data-date="${date}"] [data-action="toggle-more"]`);
    },
  });

  // roving tabindex keyboard navigation (not a `data-action`: any key on a day cell)
  root.addEventListener('keydown', (event) => {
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
    const inGrid = root.querySelector<HTMLElement>(`.cal-grid [data-date="${CSS.escape(next)}"]`);
    if (inGrid !== null && event.key !== 'PageUp' && event.key !== 'PageDown') {
      target.tabIndex = -1;
      inGrid.tabIndex = 0;
      cursor.focusDate = next;
      inGrid.focus();
    } else {
      goTo(next, true);
    }
  });

  draw(null);
  return root;
}
