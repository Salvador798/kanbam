import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { KPI_IDS, KPI_LABELS } from './map.ts';

/**
 * Loading state of the metrics body: the real KPI tiles with their labels (static text) and a
 * skeleton only for the value, and one real chart card per help text with a skeleton for the
 * caption and the plot. Same classes as the loaded view, so the boxes line up.
 */

function kpiPlaceholder(id: (typeof KPI_IDS)[number]): Template {
  return html`
    <div class="kpi" data-kpi="${id}">
      <span class="kpi-value">${skeleton({ width: '2ch', height: '0.7em' })}</span><span class="kpi-label">${KPI_LABELS[id]}</span>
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

export interface MetricsSkeletonProps {
  /** The chart cards' help texts, in order: one placeholder card per text. */
  readonly helps: readonly string[];
  /** The footnote under the grid. */
  readonly note: string;
}

export function MetricsSkeleton({ helps, note }: MetricsSkeletonProps): HTMLElement {
  return loadingRegion(
    html`
      <div class="kpi-row">${KPI_IDS.map(kpiPlaceholder)}</div>
      <div class="metrics-grid">${helps.map(chartPlaceholder)}</div>
      <p class="metrics-note">${note}</p>
    `,
    { className: 'skeleton-metrics', label: 'Cargando métricas…' },
  );
}
