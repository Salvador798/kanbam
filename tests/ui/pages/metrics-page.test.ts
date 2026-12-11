import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricsPage } from '../../../src/pages/MetricsPage.ts';
import type { MetricsPageHandle } from '../../../src/pages/MetricsPage.ts';
import { ViewSwitcher } from '../../../src/components/board/ViewSwitcher.ts';
import { createTestStore, NOW } from '../../support/store.ts';
import type { SeedInput } from '../../support/store.ts';

const SEED: readonly SeedInput[] = [
  { title: 'Alfa' },
  { title: 'Beta', columnId: 'in_progress' },
  { title: 'Gamma', columnId: 'done' },
];

let handles: MetricsPageHandle[] = [];

function mount(inputs: readonly SeedInput[] = SEED) {
  const created = createTestStore(inputs);
  const alfa = created.store.getColumnTasks('todo').find((task) => task.title === 'Alfa');
  if (alfa !== undefined) created.store.moveTask(alfa.id, 'done');
  const spy = vi.spyOn(created.store, 'loadMetrics');
  const handle = MetricsPage({ store: created.store });
  handles.push(handle);
  document.body.replaceChildren(handle.element);
  return { ...created, spy, handle, root: handle.element };
}

const settle = (root: HTMLElement) => vi.waitFor(() => expect(root.querySelector('[data-state="loading"]')).toBeNull());

beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  for (const handle of handles) handle.dispose();
  handles = [];
});

describe('MetricsPage', () => {
  it('draws the charts at the width they are laid out in, not at the pre-layout default', async () => {
    // only attached elements have a width, as in a browser: the charts are built before they are attached
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.isConnected ? 500 : 0;
    });
    try {
      const { root } = mount();
      await settle(root);
      const boxes = Array.from(root.querySelectorAll('svg.chart__svg'), (svg) => svg.getAttribute('viewBox'));
      expect(boxes.length).toBeGreaterThan(0);
      expect(boxes.every((box) => box?.startsWith('0 0 500 '))).toBe(true);
    } finally {
      width.mockRestore();
    }
  });

  it('shows a loading state, then the KPI tiles and the four charts', async () => {
    const { root, spy } = mount();
    const loading = root.querySelector('[data-state="loading"]');
    expect(loading?.getAttribute('aria-busy')).toBe('true');
    expect(loading?.querySelector('.skeleton-chart')).not.toBeNull();
    // the only loading text is the screen-reader status
    expect(loading?.querySelector('[role="status"]')?.classList.contains('visually-hidden')).toBe(true);
    expect(root.hasAttribute('data-shortcut-collection')).toBe(false);
    await settle(root);

    expect(spy).toHaveBeenCalledTimes(1);
    const labels = Array.from(root.querySelectorAll('.kpi-label')).map((n) => n.textContent);
    expect(labels).toEqual([
      'Terminadas',
      'Tiempo de ciclo mediano',
      'Terminadas por semana (últimas 4)',
      'Trabajo en curso',
      'Bloqueadas',
    ]);
    expect(root.querySelector('[data-kpi="completed"] .kpi-value')?.textContent).toBe('1');
    expect(root.querySelector('[data-kpi="wip"] .kpi-value')?.textContent).toBe('0');
    expect(root.querySelectorAll('figure.chart')).toHaveLength(4);
    expect(root.querySelectorAll('.metrics-help').length).toBe(4);
    expect(root.textContent).toContain('Las tarjetas migradas desde versiones anteriores no cuentan en los tiempos.');
  });

  it('defaults to the last 30 days and reloads with the chosen range', async () => {
    const { root, spy } = mount();
    await settle(root);
    const select = root.querySelector<HTMLSelectElement>('select[name="range"]');
    expect(select?.value).toBe('30');
    expect(Array.from(select?.options ?? []).map((o) => o.textContent)).toEqual([
      'Últimos 14 días',
      'Últimos 30 días',
      'Últimos 90 días',
      'Todo el historial',
    ]);
    const first = spy.mock.calls[0]?.[0];
    expect(first?.to).toBe(NOW);
    expect(first?.from).toBe('2026-02-08T12:00:00.000Z');

    if (select === null || select === undefined) throw new Error('select');
    select.value = '14';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1]?.[0]).toEqual({ from: '2026-02-24T12:00:00.000Z', to: NOW });
    await settle(root);
    expect(root.querySelectorAll('figure.chart')).toHaveLength(4);
  });

  it('reports the range change and starts from the given range', async () => {
    const created = createTestStore(SEED);
    const spy = vi.spyOn(created.store, 'loadMetrics');
    const onRangeChange = vi.fn();
    const handle = MetricsPage({ store: created.store, initialRange: '90', onRangeChange });
    handles.push(handle);
    document.body.replaceChildren(handle.element);
    expect(handle.element.querySelector<HTMLSelectElement>('select[name="range"]')?.value).toBe('90');
    await settle(handle.element);
    const select = handle.element.querySelector<HTMLSelectElement>('select[name="range"]');
    if (select === null) throw new Error('select');
    select.value = 'all';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onRangeChange).toHaveBeenCalledWith('all');
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });
});

describe('MetricsPage errors and empty board', () => {
  it('error then retry', async () => {
    const created = createTestStore(SEED);
    const spy = vi.spyOn(created.store, 'loadMetrics');
    spy.mockResolvedValueOnce({ ok: false, error: { message: 'No se pudo leer el historial.' } });
    const handle = MetricsPage({ store: created.store });
    handles.push(handle);
    document.body.replaceChildren(handle.element);
    await vi.waitFor(() => expect(handle.element.querySelector('[role="alert"]')).not.toBeNull());
    expect(handle.element.querySelector('[role="alert"]')?.textContent).toContain('No se pudo leer el historial.');
    expect(handle.element.querySelector('figure.chart')).toBeNull();

    const retry = Array.from(handle.element.querySelectorAll('button')).find((b) => b.textContent === 'Reintentar');
    retry?.click();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await settle(handle.element);
    expect(handle.element.querySelectorAll('figure.chart')).toHaveLength(4);
    expect(handle.element.querySelector('[role="alert"]')).toBeNull();
  });

  it('explains an empty board instead of drawing empty charts', async () => {
    const { root } = mount([]);
    await settle(root);
    expect(root.querySelector('[data-state="empty"]')?.textContent).toContain('Aún no hay tarjetas');
    expect(root.querySelector('figure.chart')).toBeNull();
  });

  it('ignores a result that arrives after dispose', async () => {
    const { root, handle, spy } = mount();
    handle.dispose();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(root.querySelector('figure.chart')).toBeNull();
  });
});

describe('ViewSwitcher', () => {
  it('offers Métricas as the fourth view', () => {
    const { store } = createTestStore(SEED);
    const onSelect = vi.fn();
    const switcher = ViewSwitcher({ getView: () => store.getActiveView(), onSelect });
    document.body.replaceChildren(switcher.element);
    const buttons = Array.from(switcher.element.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Tablero', 'Lista', 'Calendario', 'Métricas']);
    buttons[3]?.click();
    expect(onSelect).toHaveBeenCalledWith('metrics');
  });
});
