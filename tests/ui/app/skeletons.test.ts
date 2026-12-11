import { describe, expect, it } from 'vitest';
import { skeletonFor } from '../../../src/app/skeletons.ts';
import type { ViewMode } from '../../../src/services/ports.ts';

const REGION_BY_VIEW: Readonly<Record<ViewMode, string>> = {
  board: '.skeleton-board',
  list: '.skeleton-list',
  calendar: '.skeleton-calendar',
  metrics: '.skeleton-metrics',
};
const VIEWS = Object.keys(REGION_BY_VIEW) as ViewMode[];

describe('skeletonFor', () => {
  it.each(VIEWS)('draws only the skeleton of the %s view', (view) => {
    const frame = skeletonFor(view, null);
    expect(frame.querySelectorAll('.skeleton-region')).toHaveLength(1);
    expect(frame.querySelector(`.app-shell > .app-page > ${REGION_BY_VIEW[view]}[aria-busy="true"]`)).not.toBeNull();
  });

  it.each(VIEWS)('wraps the %s skeleton in the inert toolbar with that view checked', (view) => {
    const toolbar = skeletonFor(view, null).querySelector('.app-shell > .toolbar');
    expect(toolbar?.hasAttribute('inert')).toBe(true);
    expect(toolbar?.querySelector('h1')?.textContent).toBe('Kanbam');
    expect(toolbar?.querySelector('input[type="search"]')).not.toBeNull();
    const options = Array.from(toolbar?.querySelectorAll('.view-option') ?? []);
    expect(options.map((option) => option.textContent?.trim())).toEqual(['Tablero', 'Lista', 'Calendario', 'Métricas']);
    expect(options.filter((option) => option.getAttribute('aria-checked') === 'true').map((option) => option.getAttribute('data-view'))).toEqual([view]);
  });

  it('skeletons only the board name in the toolbar', () => {
    const toolbar = skeletonFor('list', null).querySelector('.toolbar');
    expect(toolbar?.querySelectorAll('.skeleton')).toHaveLength(1);
    expect(toolbar?.querySelector('.board-trigger .board-trigger-name .skeleton')).not.toBeNull();
    for (const panel of toolbar?.querySelectorAll('.disclosure-panel') ?? []) expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('sizes the list from the saved board shape, six rows without one', () => {
    const card = { lines: 1, size: 'short', labels: 0, due: false, subtasks: false, description: false, blocked: false } as const;
    expect(skeletonFor('list', null).querySelectorAll('tbody tr')).toHaveLength(6);
    const shape = { columns: [{ title: 'A', cards: [card, card, card] }] };
    expect(skeletonFor('list', shape).querySelectorAll('tbody tr')).toHaveLength(3);
  });

  it('keeps the saved board shape for the board skeleton', () => {
    const shape = { columns: [{ title: 'Solo', cards: [] }] };
    expect(skeletonFor('board', shape).querySelector('.column-title')?.textContent).toBe('Solo');
  });
});
