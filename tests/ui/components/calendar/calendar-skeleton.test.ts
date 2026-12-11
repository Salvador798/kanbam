import { describe, expect, it } from 'vitest';
import { CalendarSkeleton } from '../../../../src/components/calendar/CalendarSkeleton.ts';

const NOW = new Date('2026-12-11T10:00:00Z');

describe('CalendarSkeleton', () => {
  const region = CalendarSkeleton(NOW);

  it('is a busy calendar region with an inert preview and a screen-reader status', () => {
    expect(region.classList.contains('skeleton-calendar')).toBe(true);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.querySelector('[role="status"]')?.textContent).toBe('Cargando el calendario…');
    expect(region.querySelector('.skeleton-content[inert] .calendar-view')).not.toBeNull();
  });

  it('draws the real month title and weekday row', () => {
    expect(region.querySelector('.cal-title')?.textContent).toBe('diciembre de 2026');
    expect(Array.from(region.querySelectorAll('.cal-weekday [aria-hidden]'), (day) => day.textContent)).toEqual(['L', 'M', 'X', 'J', 'V', 'S', 'D']);
  });

  it('draws every day of the grid with its real number, and marks today', () => {
    const cells = Array.from(region.querySelectorAll('.cal-cell'));
    expect(cells.length % 7).toBe(0);
    expect(cells.filter((cell) => !cell.classList.contains('is-outside')).map((cell) => cell.querySelector('.cal-num')?.textContent)).toEqual(
      Array.from({ length: 31 }, (_, day) => String(day + 1)),
    );
    const today = region.querySelectorAll('.cal-cell.is-today');
    expect(today).toHaveLength(1);
    expect(today[0]?.querySelector('.cal-num')?.textContent).toBe('11');
    expect(today[0]?.querySelector('.cal-today-mark')?.textContent).toBe('Hoy');
  });

  it('skeletons only some chips, 0 to 2 per day, never in outside days, the same on every load', () => {
    const counts = (node: HTMLElement) => Array.from(node.querySelectorAll('.cal-cell'), (cell) => cell.querySelectorAll('.cal-task .skeleton').length);
    expect(counts(region)).toEqual(counts(CalendarSkeleton(NOW)));
    expect(Math.max(...counts(region))).toBe(2);
    expect(Math.min(...counts(region))).toBe(0);
    expect(region.querySelectorAll('.cal-cell.is-outside .skeleton')).toHaveLength(0);
    expect(region.querySelectorAll('.cal-num .skeleton, .cal-title .skeleton, .cal-weekday .skeleton')).toHaveLength(0);
  });
});
