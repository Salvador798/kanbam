import { describe, expect, it } from 'vitest';
import { MetricsSkeleton } from '../../../../src/components/charts/MetricsSkeleton.ts';
import { KPI_LABELS, toKpis } from '../../../../src/components/charts/map.ts';

const region = (): HTMLElement => MetricsSkeleton({ helps: ['uno', 'dos', 'tres', 'cuatro'], note: 'nota' });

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
    expect(cards.map((card) => card.querySelector('.metrics-help')?.textContent)).toEqual(['uno', 'dos', 'tres', 'cuatro']);
    for (const card of cards) {
      expect(card.querySelector('.chart .chart__plot .skeleton-chart')).not.toBeNull();
      expect(card.querySelectorAll('.chart__caption .skeleton')).toHaveLength(2);
    }
  });

  it('ends with the real footnote', () => {
    expect(region().querySelector('.metrics-note')?.textContent).toBe('nota');
  });
});
