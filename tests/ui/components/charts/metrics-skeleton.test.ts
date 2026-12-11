import { describe, expect, it } from 'vitest';
import { MetricsBodySkeleton, MetricsSkeleton } from '../../../../src/components/charts/MetricsSkeleton.ts';
import { CHART_HELPS, DEFAULT_RANGE, KPI_LABELS, METRICS_NOTE, toKpis } from '../../../../src/components/charts/map.ts';

const region = (): HTMLElement => MetricsBodySkeleton();

describe('MetricsSkeleton', () => {
  it('is a busy region with a screen-reader status', () => {
    const element = region();
    expect(element.getAttribute('aria-busy')).toBe('true');
    expect(element.querySelector('[role="status"]')?.textContent).toBe('Cargando métricas…');
    expect(element.querySelector('.skeleton-content')?.hasAttribute('inert')).toBe(true);
  });

  it('draws the real KPI labels and skeletons only the values', () => {
    const tiles = Array.from(region().querySelectorAll('.kpi'));
    expect(tiles.map((tile) => tile.querySelector('.kpi-label')?.textContent)).toEqual(Object.values(KPI_LABELS));
    expect(tiles.every((tile) => tile.querySelectorAll('.kpi-value .skeleton').length === 1)).toBe(true);
  });

  it('keeps the KPI ids and labels of the loaded tiles', () => {
    const loaded = toKpis({ completed: 1, medianCycleDays: 2, avgCycleDays: 2, throughputLast4Weeks: 4, wip: 3, blocked: 0 });
    const ids = Array.from(region().querySelectorAll('.kpi'), (tile) => tile.getAttribute('data-kpi'));
    expect(ids).toEqual(loaded.map((kpi) => kpi.id));
  });

  it('draws one chart card per help text, with the real help and a skeleton plot', () => {
    const cards = Array.from(region().querySelectorAll('.metrics-grid > .metrics-card'));
    expect(cards.map((card) => card.querySelector('.metrics-help')?.textContent)).toEqual(Object.values(CHART_HELPS));
    for (const card of cards) {
      expect(card.querySelector('.chart .chart__plot .skeleton-chart')).not.toBeNull();
      expect(card.querySelectorAll('.chart__caption .skeleton')).toHaveLength(2);
    }
  });

  it('ends with the real footnote', () => {
    expect(region().querySelector('.metrics-note')?.textContent).toBe(METRICS_NOTE);
  });
});

describe('MetricsSkeleton (whole view)', () => {
  const view = MetricsSkeleton();

  it('is one busy region, with the real title and period picker around the same body', () => {
    expect(view.getAttribute('aria-busy')).toBe('true');
    expect(view.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(view.querySelector('.skeleton-content[inert] .metrics-view > .metrics-head .metrics-title')?.textContent).toBe('Métricas de flujo');
    expect(view.querySelectorAll('#metrics-range option')).toHaveLength(4);
    expect(view.querySelector<HTMLSelectElement>('#metrics-range')?.value).toBe(DEFAULT_RANGE);
    expect(view.querySelectorAll('.metrics-body > .kpi-row .kpi')).toHaveLength(Object.values(KPI_LABELS).length);
    expect(view.querySelectorAll('.metrics-body > .metrics-grid > .metrics-card')).toHaveLength(Object.values(CHART_HELPS).length);
  });
});
