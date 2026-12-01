import { beforeEach, describe, expect, it } from 'vitest';
import { createCfdChart, createCycleTimeChart, createThroughputChart, createWipAgingChart } from '../../../../src/components/charts/index.ts';
import type { Chart } from '../../../../src/components/charts/index.ts';

const EVIL = '<img src=x onerror=alert(1)>';

const mount = <T>(chart: Chart<T>): HTMLElement => {
  document.body.replaceChildren(chart.element);
  return chart.element;
};
const q = <E extends Element>(root: Element, sel: string): E => {
  const el = root.querySelector<E>(sel);
  if (el === null) throw new Error(`missing ${sel}`);
  return el;
};
const key = (el: Element, k: string): void => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

function expectAccessibleSvg(root: HTMLElement): void {
  const svg = q<SVGSVGElement>(root, 'svg');
  expect(svg.getAttribute('role')).toBe('img');
  const ids = (svg.getAttribute('aria-labelledby') ?? '').split(' ');
  expect(ids).toHaveLength(2);
  for (const id of ids) expect(svg.querySelector(`#${id}`)?.textContent?.length ?? 0).toBeGreaterThan(0);
  expect(root.querySelector('figcaption')?.textContent?.length ?? 0).toBeGreaterThan(0);
}

function expectNoInjection(root: HTMLElement): void {
  expect(root.querySelector('img')).toBeNull();
  expect(root.innerHTML).not.toContain('<img');
}

function expectToggle(root: HTMLElement, rows: number): void {
  const button = q<HTMLButtonElement>(root, '.chart-toggle');
  const wrap = q<HTMLElement>(root, '.chart__table');
  expect(wrap.hidden).toBe(true);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  button.click();
  expect(wrap.hidden).toBe(false);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.textContent).toBe('Ocultar datos');
  expect(wrap.querySelectorAll('tbody tr')).toHaveLength(rows);
  expect(wrap.querySelectorAll('thead th[scope="col"]').length).toBeGreaterThan(1);
  button.click();
  expect(wrap.hidden).toBe(true);
}

function expectKeyboardTooltip(root: HTMLElement): void {
  const overlay = q<HTMLElement>(root, '.chart__overlay');
  const tip = q<HTMLElement>(root, '.chart-tooltip');
  expect(overlay.tabIndex).toBe(0);
  expect(tip.hidden).toBe(true);
  overlay.dispatchEvent(new FocusEvent('focus'));
  expect(tip.hidden).toBe(false);
  const first = tip.textContent;
  key(overlay, 'ArrowRight');
  expect(tip.textContent).not.toBe(first);
  key(overlay, 'Home');
  expect(tip.textContent).toBe(first);
  key(overlay, 'Escape');
  expect(tip.hidden).toBe(true);
}

const expectEmpty = (root: HTMLElement): void => {
  expect(root.querySelector('svg')).toBeNull();
  expect(q(root, '.chart-empty').textContent).toBe('Aún no hay datos en este rango');
  expect(q<HTMLElement>(root, '.chart-empty').hidden).toBe(false);
  expect(q<HTMLElement>(root, '.chart__foot').hidden).toBe(true);
};

beforeEach(() => document.body.replaceChildren());

describe('createCfdChart', () => {
  const columns = [
    { id: 'a', name: 'Pendiente' },
    { id: 'b', name: 'En curso' },
    { id: 'c', name: EVIL },
  ];
  const points = ['2026-03-02', '2026-03-03', '2026-03-04'].map((date, i) => ({
    date,
    counts: { a: 5 - i, b: 2, c: i },
  }));

  it('renders stacked areas, title/desc, legend, direct labels and a data table', () => {
    const chart = createCfdChart();
    chart.update({ columns, points });
    const root = mount(chart);
    expectAccessibleSvg(root);
    expect(root.querySelectorAll('polygon.chart-area')).toHaveLength(3);
    expect(root.querySelectorAll('.chart-legend__item')).toHaveLength(3);
    expect(q<HTMLElement>(root, '.chart-legend').hidden).toBe(false);
    expect(root.querySelectorAll('.chart-direct-labels text')).toHaveLength(3);
    expectToggle(root, 3);
    expectKeyboardTooltip(root);
  });

  it('never injects column names as HTML', () => {
    const chart = createCfdChart({ columns, points });
    const root = mount(chart);
    q<HTMLElement>(root, '.chart__overlay').dispatchEvent(new FocusEvent('focus'));
    expectNoInjection(root);
    expect(root.textContent).toContain(EVIL);
  });

  it('folds 20 columns into at most 6 ordinal bands but keeps every column in the table', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `Col ${i + 1}` }));
    const data = {
      columns: many,
      points: points.map((p) => ({ date: p.date, counts: Object.fromEntries(many.map((c) => [c.id, 1])) })),
    };
    const root = mount(createCfdChart(data));
    expect(root.querySelectorAll('polygon.chart-area')).toHaveLength(6);
    expect(root.querySelectorAll('.chart-legend__item')).toHaveLength(6);
    expect(root.querySelectorAll('.chart-direct-labels text')).toHaveLength(0);
    expect(root.querySelectorAll('thead th')).toHaveLength(21);
    expect(q(root, 'desc').textContent).toContain('20 columnas');
  });

  it('shows the empty state and recovers when data arrives', () => {
    const chart = createCfdChart();
    const root = mount(chart);
    expectEmpty(root);
    chart.update({ columns, points });
    expect(root.querySelector('svg')).not.toBeNull();
    chart.update({ columns, points: [] });
    expectEmpty(root);
  });

  it('draws a single day', () => {
    const root = mount(createCfdChart({ columns, points: points.slice(0, 1) }));
    expect(root.querySelectorAll('polygon.chart-area')).toHaveLength(3);
  });
});

describe('createThroughputChart', () => {
  const weeks = [
    { weekStart: '2026-11-30', count: 3 },
    { weekStart: '2026-12-07', count: 0 },
    { weekStart: '2026-12-14', count: 5 },
  ];

  it('renders one bar per non-empty week with Spanish week labels', () => {
    const root = mount(createThroughputChart({ weeks }));
    expectAccessibleSvg(root);
    expect(root.querySelectorAll('path.chart-bar')).toHaveLength(3);
    expect(Array.from(root.querySelectorAll('.chart-xaxis text')).map((t) => t.textContent)).toEqual(['Sem 49', 'Sem 50', 'Sem 51']);
    expect(root.querySelector('.chart-legend')).not.toBeNull();
    expect(q<HTMLElement>(root, '.chart-legend').hidden).toBe(true); // single series: no legend box
    expectToggle(root, 3);
    expectKeyboardTooltip(root);
  });

  it('marks the active bar and names the week in the tooltip', () => {
    const root = mount(createThroughputChart({ weeks }));
    const overlay = q<HTMLElement>(root, '.chart__overlay');
    overlay.dispatchEvent(new FocusEvent('focus'));
    expect(root.querySelectorAll('.chart-bar.is-active')).toHaveLength(1);
    expect(q(root, '.chart-tooltip').textContent).toContain('Sem 49');
  });

  it('shows the empty state', () => {
    const chart = createThroughputChart();
    expectEmpty(mount(chart));
    chart.update({ weeks: [] });
    expectEmpty(chart.element);
  });
});

describe('createCycleTimeChart', () => {
  const cards = [
    { id: '1', title: 'Uno', completedAt: '2026-03-02', days: 2 },
    { id: '2', title: EVIL, completedAt: '2026-03-05T10:00:00.000Z', days: 6 },
    { id: '3', title: 'Tres', completedAt: '2026-03-09', days: 12 },
    { id: '4', title: 'Cuatro', completedAt: '2026-03-09', days: 4 },
  ];

  it('plots one dot per card and three labelled percentile lines', () => {
    const root = mount(createCycleTimeChart({ cards }));
    expectAccessibleSvg(root);
    expect(root.querySelectorAll('circle.chart-dot')).toHaveLength(4);
    const labels = Array.from(root.querySelectorAll('.chart-refs text')).map((t) => t.textContent ?? '');
    expect(labels).toHaveLength(3);
    expect(labels[0]).toMatch(/^P50 · /);
    expect(labels[1]).toMatch(/^P85 · /);
    expect(labels[2]).toMatch(/^P95 · /);
    expectToggle(root, 7); // 4 cards + 3 percentiles
    expectKeyboardTooltip(root);
  });

  it('uses supplied percentiles', () => {
    const root = mount(createCycleTimeChart({ cards, percentiles: { p50: 3, p85: 9, p95: 11 } }));
    const labels = Array.from(root.querySelectorAll('.chart-refs text')).map((t) => t.textContent);
    expect(labels).toEqual(['P50 · 3 d', 'P85 · 9 d', 'P95 · 11 d']);
  });

  it('treats card titles as text', () => {
    const root = mount(createCycleTimeChart({ cards }));
    const overlay = q<HTMLElement>(root, '.chart__overlay');
    overlay.dispatchEvent(new FocusEvent('focus'));
    key(overlay, 'ArrowRight');
    expect(q(root, '.chart-tooltip').textContent).toContain(EVIL);
    root.querySelector<HTMLButtonElement>('.chart-toggle')?.click();
    expectNoInjection(root);
  });

  it('shows the empty state', () => {
    const chart = createCycleTimeChart();
    expectEmpty(mount(chart));
  });

  it('separates overlapping percentile labels', () => {
    const root = mount(createCycleTimeChart({ cards, percentiles: { p50: 5, p85: 5.1, p95: 5.2 } }));
    const ys = Array.from(root.querySelectorAll('.chart-refs text')).map((t) => Number(t.getAttribute('y')));
    // larger values sit higher (smaller y): P50 below P85 below P95
    expect(ys[0] ?? 0).toBeGreaterThan((ys[1] ?? 0) + 10);
    expect(ys[1] ?? 0).toBeGreaterThan((ys[2] ?? 0) + 10);
  });
});

describe('createWipAgingChart', () => {
  const columns = [
    { id: 'todo', name: 'Pendiente' },
    { id: 'doing', name: EVIL },
  ];
  const cards = [
    { id: '1', title: 'Uno', columnId: 'todo', ageDays: 3, blocked: false },
    { id: '2', title: 'Dos', columnId: 'doing', ageDays: 3, blocked: true },
    { id: '3', title: 'Tres', columnId: 'doing', ageDays: 3, blocked: false },
    { id: '4', title: 'Fuera', columnId: 'gone', ageDays: 1, blocked: false },
  ];

  it('draws circles for active and diamonds with a text label for blocked cards', () => {
    const root = mount(createWipAgingChart({ columns, cards, p85: 8 }));
    expectAccessibleSvg(root);
    expect(root.querySelectorAll('circle.chart-dot')).toHaveLength(2);
    expect(root.querySelectorAll('path.chart-dot--blocked')).toHaveLength(1);
    expect(q(root, '.chart-label--blocked').textContent).toBe('Bloqueada');
    expect(Array.from(root.querySelectorAll('.chart-legend__item')).map((l) => l.textContent)).toEqual(['Activa', 'Bloqueada']);
    expect(root.textContent).toContain('P85 · 8 d');
    expectToggle(root, 3);
    expectKeyboardTooltip(root);
  });

  it('spreads dots that share a column and age', () => {
    const root = mount(createWipAgingChart({ columns, cards }));
    const xs = Array.from(root.querySelectorAll('circle.chart-dot')).map((c) => c.getAttribute('cx'));
    expect(new Set(xs).size).toBe(2);
    const blocked = root.querySelector('path.chart-dot--blocked')?.getAttribute('d') ?? '';
    expect(blocked.length).toBeGreaterThan(0);
  });

  it('records the blocked state as text in the table and never injects names', () => {
    const root = mount(createWipAgingChart({ columns, cards }));
    root.querySelector<HTMLButtonElement>('.chart-toggle')?.click();
    expect(q(root, '.chart__table').textContent).toContain('Bloqueada');
    expectNoInjection(root);
    expect(root.textContent).toContain(EVIL);
  });

  it('shows the empty state', () => {
    const chart = createWipAgingChart({ columns, cards: [] });
    expectEmpty(mount(chart));
  });
});
