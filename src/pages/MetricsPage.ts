import type { BoardStore, FlowMetrics } from '../stores/index.ts';
import {
  createCfdChart,
  createCycleTimeChart,
  createThroughputChart,
  createWipAgingChart,
} from '../components/charts/index.ts';
import {
  DEFAULT_RANGE,
  RANGE_OPTIONS,
  rangeFor,
  toCfdData,
  toCycleTimeData,
  toKpis,
  toThroughputData,
  toWipAgingData,
} from '../components/charts/map.ts';
import type { RangeOption } from '../components/charts/map.ts';
import { appendOptions, el } from '../lib/utils/dom.ts';

export interface MetricsPageProps {
  readonly store: BoardStore;
  readonly initialRange?: RangeOption;
  readonly onRangeChange?: (range: RangeOption) => void;
}

export interface MetricsPageHandle {
  readonly element: HTMLElement;
  /** Detaches the window listener and ignores any load still in flight. */
  dispose: () => void;
}

const RESIZE_DEBOUNCE_MS = 150;

const HELP = {
  cfd: 'Muestra cuántas tarjetas hay en cada columna cada día; si una banda se ensancha, ahí se acumula trabajo.',
  throughput: 'Cuenta las tarjetas terminadas por semana; barras parejas indican un ritmo constante.',
  cycle:
    'Cada punto es una tarjeta terminada y los días que tardó desde que se empezó; las líneas marcan cuánto tardó la mayoría.',
  aging: 'Muestra cuántos días llevan en curso las tarjetas de cada columna; las más altas son las que más llevan esperando.',
} as const;

const isRangeOption = (value: string): value is RangeOption =>
  RANGE_OPTIONS.some((option) => option.value === value);

interface Mounted {
  readonly element: HTMLElement;
  resize(): void;
}

function card(chart: Mounted, help: string): HTMLElement {
  return el('div', { className: 'metrics-card' }, chart.element, el('p', { className: 'metrics-help', text: help }));
}

export function MetricsPage({ store, initialRange, onRangeChange }: MetricsPageProps): MetricsPageHandle {
  let range: RangeOption = initialRange ?? DEFAULT_RANGE;
  let token = 0;
  let disposed = false;
  let charts: readonly Mounted[] = [];
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  const select = el('select', { attrs: { name: 'range', id: 'metrics-range' } });
  appendOptions(select, RANGE_OPTIONS);
  select.value = range;
  const label = el('label', { className: 'metrics-range', attrs: { for: 'metrics-range' } }, el('span', { text: 'Periodo' }), select);
  const header = el('div', { className: 'metrics-head' }, el('h2', { className: 'metrics-title', text: 'Métricas de flujo' }), label);
  const body = el('div', { className: 'metrics-body', attrs: { 'aria-live': 'polite' } });
  const root = el('section', { className: 'metrics-view', attrs: { 'aria-label': 'Métricas de flujo' } }, header, body);

  const show = (...nodes: readonly Node[]): void => {
    charts = [];
    body.replaceChildren(...nodes);
  };

  const renderMetrics = (metrics: FlowMetrics): void => {
    const board = store.getBoard();
    const tiles = toKpis(metrics.summary).map((kpi) => {
      const tile = el(
        'div',
        { className: 'kpi' },
        el('span', { className: 'kpi-value', text: kpi.value }),
        el('span', { className: 'kpi-label', text: kpi.label }),
      );
      tile.dataset.kpi = kpi.id;
      return tile;
    });
    const cfd = createCfdChart(toCfdData(metrics));
    const throughput = createThroughputChart(toThroughputData(metrics));
    const cycle = createCycleTimeChart(toCycleTimeData(metrics, board));
    const aging = createWipAgingChart(toWipAgingData(metrics, board));
    charts = [cfd, throughput, cycle, aging];
    show(
      el('div', { className: 'kpi-row' }, ...tiles),
      el(
        'div',
        { className: 'metrics-grid' },
        card(cfd, HELP.cfd),
        card(throughput, HELP.throughput),
        card(cycle, HELP.cycle),
        card(aging, HELP.aging),
      ),
      el('p', {
        className: 'metrics-note',
        text: 'Las tarjetas migradas desde versiones anteriores no cuentan en los tiempos.',
      }),
    );
    for (const chart of charts) chart.resize();
  };

  const load = async (): Promise<void> => {
    token += 1;
    const mine = token;
    const board = store.getBoard();
    if (board.tasks.length === 0) {
      const empty = el('p', {
        className: 'metrics-empty',
        text: 'Aún no hay tarjetas en este tablero. Cuando muevas tarjetas entre columnas, aquí verás cómo fluye el trabajo.',
      });
      empty.dataset.state = 'empty';
      show(empty);
      return;
    }
    const loading = el('p', { className: 'metrics-loading', text: 'Cargando métricas…' });
    loading.dataset.state = 'loading';
    show(loading);
    const result = await store.loadMetrics(rangeFor(range, store.getReferenceDate(), board.createdAt));
    if (disposed || mine !== token) return;
    if (!result.ok) {
      const retry = el('button', { className: 'btn', text: 'Reintentar', attrs: { type: 'button' } });
      retry.addEventListener('click', () => void load());
      show(
        el(
          'div',
          { className: 'metrics-error', attrs: { role: 'alert' } },
          el('p', { text: result.error.message }),
          retry,
        ),
      );
      return;
    }
    renderMetrics(result.value);
  };

  select.addEventListener('change', () => {
    if (!isRangeOption(select.value)) return;
    range = select.value;
    onRangeChange?.(range);
    void load();
  });

  const onWindowResize = (): void => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      for (const chart of charts) chart.resize();
    }, RESIZE_DEBOUNCE_MS);
  };
  window.addEventListener('resize', onWindowResize);

  void load();

  return {
    element: root,
    dispose: () => {
      disposed = true;
      clearTimeout(resizeTimer);
      window.removeEventListener('resize', onWindowResize);
    },
  };
}
