import { monthGrid } from '../../stores/index.ts';
import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { CalendarHeader, DayHeading, WeekdayHeader, isoDay } from './calendar-parts.ts';

/**
 * Loading state of the calendar. Everything that does not depend on the cards is real: the month
 * (today's), the weekday row, every day number and the "Hoy" mark. Only the due dates are unknown,
 * so some days of the month hold a placeholder chip or two, picked by the day of the month so the
 * pattern is the same on every load.
 */

/** Chips per day of the month, cycling: most days are empty, like a real board's due dates. */
const CHIPS_BY_DAY = [0, 1, 0, 0, 2, 0, 1, 0, 0] as const;
const CHIP_WIDTHS = ['70%', '50%'] as const;

function chipsFor(date: string, inMonth: boolean): number {
  if (!inMonth) return 0;
  return CHIPS_BY_DAY[Number(date.slice(8, 10)) % CHIPS_BY_DAY.length] ?? 0;
}

function chipPlaceholder(width: string): Template {
  return html`<span class="cal-task"><span class="cal-task-title">${skeleton({ width })}</span></span>`;
}

function cellPlaceholder(date: string, inMonth: boolean, today: string): Template {
  const chips = chipsFor(date, inMonth);
  return html`
    <div class="cal-cell${inMonth ? '' : ' is-outside'}${date === today ? ' is-today' : ''}">
      ${DayHeading(date, today)}
      ${chips > 0 && html`<div class="cal-tasks">${CHIP_WIDTHS.slice(0, chips).map(chipPlaceholder)}</div>`}
    </div>
  `;
}

/** `now` picks the month, like the loaded calendar's reference date. */
export function CalendarSkeleton(now: Date = new Date()): HTMLElement {
  const today = isoDay(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return loadingRegion(
    html`
      <section class="calendar-view">
        ${CalendarHeader(year, month)}
        <div class="cal-scroll">
          <div class="cal-grid">
            ${WeekdayHeader()}
            ${monthGrid(year, month, 1).map(
              (week) => html`<div class="cal-row">${week.map((day) => cellPlaceholder(day.date, day.inMonth, today))}</div>`,
            )}
          </div>
        </div>
      </section>
    `,
    { className: 'skeleton-calendar', label: 'Cargando el calendario…' },
  );
}
