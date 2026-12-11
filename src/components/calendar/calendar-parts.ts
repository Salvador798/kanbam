import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';

/** The pieces of the calendar the page and its loading state both draw, so their boxes are the same. */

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

/** `YYYY-MM-DD` (UTC) of a date. */
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** "noviembre de 2026"; `month` is 1-12. */
export const monthTitle = (year: number, month: number): string => monthFormat.format(Date.UTC(year, month - 1, 1));

export function CalendarHeader(year: number, month: number): Template {
  return html`
    <div class="cal-header">
      <h2 class="cal-title" aria-live="polite">${monthTitle(year, month)}</h2>
      <div class="cal-controls" role="group" aria-label="Navegar por meses">
        <button class="btn btn-outline btn-sm" type="button" data-action="prev-month" aria-label="Mes anterior">‹</button>
        <button class="btn btn-outline btn-sm" type="button" data-action="today" aria-label="Ir a hoy">Hoy</button>
        <button class="btn btn-outline btn-sm" type="button" data-action="next-month" aria-label="Mes siguiente">›</button>
      </div>
    </div>
  `;
}

export function WeekdayHeader(): Template {
  return html`
    <div class="cal-row" role="row">
      ${WEEKDAYS.map(
        (weekday) => html`
          <div class="cal-weekday" role="columnheader">
            <span aria-hidden="true">${weekday.short}</span><span class="visually-hidden">${weekday.full}</span>
          </div>
        `,
      )}
    </div>
  `;
}

/** A day cell's top line: the day number, the spoken date and the "Hoy" mark; `extra` follows (e.g. the overdue mark). */
export function DayHeading(date: string, today: string, extra: Template | false = false): Template {
  return html`
    <div class="cal-day">
      <span class="cal-num" aria-hidden="true">${String(Number(date.slice(8, 10)))}</span>
      <span class="visually-hidden">${dayFormat.format(Date.parse(`${date}T00:00:00Z`))}</span>
      ${date === today && html`<span class="cal-today-mark">Hoy</span>`}
      ${extra}
    </div>
  `;
}
