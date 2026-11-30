import { beforeEach, describe, expect, it } from 'vitest';
import { CalendarView } from '../../src/ui/components/CalendarView.ts';
import { createTestStore } from '../unit/application/support.ts';
import type { SeedInput } from '../unit/application/support.ts';

// reference date is 2026-03-10
const SEED: readonly SeedInput[] = [
  { title: 'Hoy tarea', dueDate: '2026-03-10' },
  { title: 'Vencida tarea', dueDate: '2026-03-02' },
  { title: 'Sin fecha', dueDate: null },
  { title: 'Abril tarea', dueDate: '2026-04-15' },
];

function mount(inputs: readonly SeedInput[] = SEED) {
  const created = createTestStore(inputs);
  const root = CalendarView({ store: created.store });
  document.body.replaceChildren(root);
  return { ...created, root };
}

const title = (root: HTMLElement): string => root.querySelector('.cal-title')?.textContent ?? '';
const click = (root: HTMLElement, name: string): void =>
  root.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)?.click();

beforeEach(() => document.body.replaceChildren());

describe('CalendarView', () => {
  it('renders a 42-cell grid, Monday first, with Spanish weekday headers', () => {
    const { root } = mount();
    expect(root.querySelectorAll('[role="gridcell"]')).toHaveLength(42);
    const heads = Array.from(root.querySelectorAll('[role="columnheader"]'));
    expect(heads.map((h) => h.querySelector('[aria-hidden="true"]')?.textContent)).toEqual(['L', 'M', 'X', 'J', 'V', 'S', 'D']);
    expect(heads[0]?.textContent).toContain('lunes');
    // March 2026 starts on Sunday: first cell is Monday 23 Feb
    expect(root.querySelector<HTMLElement>('[role="gridcell"]')?.dataset.date).toBe('2026-02-23');
  });

  it('shows the month title and navigates previous / next / today', () => {
    const { root } = mount();
    expect(title(root)).toBe('marzo de 2026');
    click(root, 'next-month');
    expect(title(root)).toBe('abril de 2026');
    expect(root.textContent).toContain('Abril tarea');
    click(root, 'prev-month');
    click(root, 'prev-month');
    expect(title(root)).toBe('febrero de 2026');
    click(root, 'today');
    expect(title(root)).toBe('marzo de 2026');
  });

  it('places tasks on their due day as buttons that open the detail', () => {
    const { root } = mount();
    const cell = root.querySelector<HTMLElement>('[data-date="2026-03-10"]');
    const button = cell?.querySelector<HTMLElement>('[data-action="open-detail"]');
    expect(button?.textContent).toContain('Hoy tarea');
    expect(button?.dataset.taskId).toBeTruthy();
  });

  it('marks today with text and days with overdue tasks', () => {
    const { root } = mount();
    expect(root.querySelector('[data-date="2026-03-10"]')?.textContent).toContain('Hoy');
    const overdue = root.querySelector('[data-date="2026-03-02"]');
    expect(overdue?.getAttribute('data-overdue')).toBe('true');
    expect(overdue?.textContent).toContain('Vencida');
  });

  it('reports the undated cards', () => {
    const { root } = mount();
    expect(root.querySelector('.cal-note')?.textContent).toBe('1 tarjeta sin fecha límite');
  });

  it('collapses more than 3 tasks into a "+N más" disclosure', () => {
    const many: SeedInput[] = Array.from({ length: 5 }, (_, i) => ({ title: `T${i}`, dueDate: '2026-03-12' }));
    const { root } = mount(many);
    const cell = () => root.querySelector<HTMLElement>('[data-date="2026-03-12"]');
    expect(cell()?.querySelectorAll('[data-action="open-detail"]')).toHaveLength(3);
    const more = cell()?.querySelector<HTMLButtonElement>('[data-action="toggle-more"]');
    expect(more?.textContent).toBe('+2 más');
    expect(more?.getAttribute('aria-expanded')).toBe('false');

    more?.click();
    expect(cell()?.querySelectorAll('[data-action="open-detail"]')).toHaveLength(5);
    expect(cell()?.querySelector('[data-action="toggle-more"]')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('uses a roving tabindex and moves with arrow keys', () => {
    const { root } = mount();
    const cells = () => Array.from(root.querySelectorAll<HTMLElement>('[role="gridcell"]'));
    expect(cells().filter((c) => c.tabIndex === 0)).toHaveLength(1);
    const start = root.querySelector<HTMLElement>('[data-date="2026-03-10"]');
    expect(start?.tabIndex).toBe(0);

    start?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(root.querySelector<HTMLElement>('[data-date="2026-03-11"]')?.tabIndex).toBe(0);
    expect(cells().filter((c) => c.tabIndex === 0)).toHaveLength(1);

    root.querySelector<HTMLElement>('[data-date="2026-03-11"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    expect(root.querySelector<HTMLElement>('[data-date="2026-03-18"]')?.tabIndex).toBe(0);
  });
});
