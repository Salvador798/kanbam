import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { MetricsHeader } from './MetricsHeader.ts';
import { CHART_HELPS, DEFAULT_RANGE, KPI_IDS, KPI_LABELS, METRICS_NOTE, PER_WEEK_UNIT } from './map.ts';

/**
 * Loading state of the metrics body: the real KPI tiles with their labels and units (static text) and a
 * skeleton only for the number, and one real chart card per help text with a skeleton for the
 * caption and the plot. Same classes as the loaded view, so the boxes line up.
 */

function kpiPlaceholder(id: (typeof KPI_IDS)[number]): Template {
  return html`
    <div class="kpi" data-kpi="${id}">
      <span class="kpi-value">${skeleton({ width: '2ch', height: '0.7em' })}${id === 'throughput' ? ` ${PER_WEEK_UNIT}` : null}</span><span class="kpi-label">${KPI_LABELS[id]}</span>
    </div>
  `;
}

function chartPlaceholder(help: string): Template {
  return html`
    <div class="metrics-card">
      <div class="chart">
        <div class="chart__caption">
          <strong class="chart__title">${skeleton({ width: '40%' })}</strong>
          <span class="chart__sub">${skeleton({ width: '65%' })}</span>
        </div>
        <div class="chart__plot">${skeleton({ shape: 'block', className: 'skeleton-chart' })}</div>
      </div>
      <p class="metrics-help">${help}</p>
    </div>
  `;
}

/** The loaded body's boxes: KPI tiles, chart cards and footnote. */
function bodyPlaceholder(): Template {
  return html`
    <div class="kpi-row">${KPI_IDS.map(kpiPlaceholder)}</div>
    <div class="metrics-grid">${Object.values(CHART_HELPS).map(chartPlaceholder)}</div>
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
