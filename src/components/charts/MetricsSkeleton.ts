import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { MetricsHeader } from './MetricsHeader.ts';
import { CHART_META } from './chart-meta.ts';
import { CHART_HELPS, DEFAULT_RANGE, KPI_IDS, KPI_LABELS, METRICS_NOTE, PER_WEEK_UNIT } from './map.ts';

/**
 * Loading state of the metrics body: the real KPI tiles with their labels and units (static text)
 * and a skeleton only for the number, and one real chart card per help text with the real title
 * and caption and a skeleton for the plot (the loaded plot's exact height), the legend and the data
 * link. Same classes as the loaded view, so the boxes line up.
 */

function kpiPlaceholder(id: (typeof KPI_IDS)[number]): Template {
  return html`
    <div class="kpi" data-kpi="${id}">
      <span class="kpi-value">${skeleton({ shape: 'pill', width: '1.6em', height: '1lh' })}${id === 'throughput' ? ` ${PER_WEEK_UNIT}` : null}</span><span class="kpi-label">${KPI_LABELS[id]}</span>
    </div>
  `;
}

type ChartKey = keyof typeof CHART_META;

const CHART_KEYS: readonly ChartKey[] = ['cfd', 'throughput', 'cycle', 'aging'];

/** Legend entries of each chart on a typical board (the loaded legend is hidden below two entries). */
const LEGEND_ENTRIES: Readonly<Record<ChartKey, number>> = { cfd: 4, throughput: 0, cycle: 0, aging: 2 };

function legendPlaceholder(entries: number): Template | null {
  if (entries < 2) return null;
  return html`
    <ul class="chart-legend">
      ${Array.from({ length: entries }, () => html`<li class="chart-legend__item">${skeleton({ width: '7em' })}</li>`)}
    </ul>
  `;
}

function chartPlaceholder(key: ChartKey): Template {
  return html`
    <div class="metrics-card">
      <div class="chart">
        <div class="chart__caption">
          <strong class="chart__title">${CHART_META[key].title}</strong>
          <span class="chart__sub">${CHART_META[key].caption}</span>
        </div>
        <div class="chart__plot">${skeleton({ shape: 'block', height: `${CHART_META[key].plotHeight}px`, className: 'skeleton-chart' })}</div>
        ${legendPlaceholder(LEGEND_ENTRIES[key])}
        <div class="chart__foot"><div class="chart-toggle">${skeleton({ width: '5em' })}</div></div>
      </div>
      <p class="metrics-help">${CHART_HELPS[key]}</p>
    </div>
  `;
}

/** The loaded body's boxes: KPI tiles, chart cards and footnote. */
function bodyPlaceholder(): Template {
  return html`
    <div class="kpi-row">${KPI_IDS.map(kpiPlaceholder)}</div>
    <div class="metrics-grid">${CHART_KEYS.map(chartPlaceholder)}</div>
    <p class="metrics-note">${METRICS_NOTE}</p>
  `;
}

/** The body alone: what the page shows while the numbers load. */
export function MetricsBodySkeleton(): HTMLElement {
  return loadingRegion(bodyPlaceholder(), { className: 'skeleton-metrics', label: 'Cargando métricas…' });
}

/** The whole view (real title and period picker, then the body), for the app's first load. */
export function MetricsSkeleton(): HTMLElement {
  const region = loadingRegion(
    html`
      <section class="metrics-view">
        ${MetricsHeader()}
        <div class="metrics-body">${bodyPlaceholder()}</div>
      </section>
    `,
    { className: 'skeleton-metrics', label: 'Cargando métricas…' },
  );
  // the picker shows the period the loaded view starts on
  requireElement<HTMLSelectElement>(region, '#metrics-range').value = DEFAULT_RANGE;
  return region;
}
