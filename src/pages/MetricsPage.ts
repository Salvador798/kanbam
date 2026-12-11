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
import { MetricsSkeleton } from '../components/charts/MetricsSkeleton.ts';
import { html, on, render } from '../lib/html.ts';
import type { Template } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';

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

const NOTE = 'Las tarjetas migradas desde versiones anteriores no cuentan en los tiempos.';

const isRangeOption = (value: string): value is RangeOption =>
  RANGE_OPTIONS.some((option) => option.value === value);

interface Mounted {
  readonly element: HTMLElement;
  resize(): void;
}

// ---- sub-templates ----------------------------------------------------------------------

function MetricsHeader(): Template {
  return html`
    <div class="metrics-head">
      <h2 class="metrics-title">Métricas de flujo</h2>
      <label class="metrics-range" for="metrics-range">
        <span>Periodo</span>
        <select name="range" id="metrics-range" data-action="change-range">
          ${RANGE_OPTIONS.map(
            (option) => html`<option value="${option.value}">${option.label}</option>`,
          )}
        </select>
      </label>
    </div>
  `;
}

function KpiRow(metrics: FlowMetrics): Template {
  return html`
    <div class="kpi-row">
      ${toKpis(metrics.summary).map(
        (kpi) => html`
          <div class="kpi" data-kpi="${kpi.id}">
            <span class="kpi-value">${kpi.value}</span><span class="kpi-label">${kpi.label}</span>
          </div>
        `,
      )}
    </div>
  `;
}

/** A chart plus its help text; the chart element is a live node, so it is mounted after render. */
function card(chart: Mounted, help: string): HTMLElement {
  const element = render(html`<div class="metrics-card"><p class="metrics-help">${help}</p></div>`);
  element.prepend(chart.element);
  return element;
}

// ---- page -------------------------------------------------------------------------------

export function MetricsPage({ store, initialRange, onRangeChange }: MetricsPageProps): MetricsPageHandle {
  let range: RangeOption = initialRange ?? DEFAULT_RANGE;
  let token = 0;
  let disposed = false;
  let charts: readonly Mounted[] = [];
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  const root = render(html`
    <section class="metrics-view" aria-label="Métricas de flujo">
      ${MetricsHeader()}
      <div class="metrics-body" aria-live="polite"></div>
    </section>
  `);
  const select = requireElement<HTMLSelectElement>(root, '#metrics-range');
  const body = requireElement<HTMLElement>(root, '.metrics-body');
  select.value = range;

  const show = (...nodes: readonly Node[]): void => {
    charts = [];
    body.replaceChildren(...nodes);
  };

  const renderMetrics = (metrics: FlowMetrics): void => {
    const board = store.getBoard();
    const cfd = createCfdChart(toCfdData(metrics));
    const throughput = createThroughputChart(toThroughputData(metrics));
    const cycle = createCycleTimeChart(toCycleTimeData(metrics, board));
    const aging = createWipAgingChart(toWipAgingData(metrics, board));
    charts = [cfd, throughput, cycle, aging];
    const grid = render(html`<div class="metrics-grid"></div>`);
    grid.append(card(cfd, HELP.cfd), card(throughput, HELP.throughput), card(cycle, HELP.cycle), card(aging, HELP.aging));
    show(
      render(KpiRow(metrics)),
      grid,
      render(html`<p class="metrics-note">${NOTE}</p>`),
    );
    for (const chart of charts) chart.resize();
  };

  const load = async (): Promise<void> => {
    token += 1;
    const mine = token;
    const board = store.getBoard();
    if (board.tasks.length === 0) {
      show(
        render(html`
          <p class="metrics-empty" data-state="empty">
            Aún no hay tarjetas en este tablero. Cuando muevas tarjetas entre columnas, aquí verás cómo fluye el trabajo.
          </p>
        `),
      );
      return;
    }
    const loading = MetricsSkeleton({ helps: Object.values(HELP), note: NOTE });
    loading.dataset.state = 'loading';
    show(loading);
    const result = await store.loadMetrics(rangeFor(range, store.getReferenceDate(), board.createdAt));
    if (disposed || mine !== token) return;
    if (!result.ok) {
      show(
        render(html`
          <div class="metrics-error" role="alert">
            <p>${result.error.message}</p>
            <button class="btn" type="button" data-action="retry">Reintentar</button>
          </div>
        `),
      );
      return;
    }
    renderMetrics(result.value);
  };

  on(root, { retry: () => void load() });
  on(
    root,
    {
      'change-range': () => {
        if (!isRangeOption(select.value)) return;
        range = select.value;
        onRangeChange?.(range);
        void load();
      },
    },
    'change',
  );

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
