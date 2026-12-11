import { describe, expect, it } from 'vitest';
import {
  BoardSkeleton,
  FrameSkeleton,
  MetricsSkeleton,
  skeletonBlock,
} from '../../../../src/components/ui/Skeleton.ts';

describe('Skeleton', () => {
  it('renders decorative blocks', () => {
    const el = document.createElement('div');
    el.append(BoardSkeleton());
    expect(el.querySelectorAll('.skeleton[aria-hidden="true"]').length).toBeGreaterThan(5);
    expect(skeletonBlock).toBeTypeOf('function');
  });

  it('falls back to 4 lanes of 2 cards without a saved shape', () => {
    const region = BoardSkeleton();
    const lanes = Array.from(region.querySelectorAll('.column'));
    expect(lanes).toHaveLength(4);
    for (const lane of lanes) expect(lane.querySelectorAll('.task-card')).toHaveLength(2);
  });

  it('reproduces the saved shape: lane count, cards per lane and title lines', () => {
    const region = BoardSkeleton({
      columns: [
        { cards: 3, titleLines: [1, 2, 1] },
        { cards: 0, titleLines: [] },
        { cards: 1, titleLines: [2] },
      ],
    });
    const lanes = Array.from(region.querySelectorAll('.column'));
    expect(lanes.map((lane) => lane.querySelectorAll('.task-card').length)).toEqual([3, 0, 1]);
    const titles = Array.from(lanes[0]?.querySelectorAll('.task-title') ?? []);
    expect(titles.map((title) => title.querySelectorAll('.skeleton-line').length)).toEqual([1, 2, 1]);
    expect(titles.map((title) => title.classList.contains('skeleton-title-2'))).toEqual([false, true, false]);
  });

  it('draws the empty-state slot for an empty lane, and no cards', () => {
    const region = BoardSkeleton({ columns: [{ cards: 0, titleLines: [] }] });
    expect(region.querySelectorAll('.column .column-empty')).toHaveLength(1);
    expect(region.querySelectorAll('.task-card')).toHaveLength(0);
  });

  it.each([
    ['board', BoardSkeleton, '.column'],
    ['metrics', MetricsSkeleton, '.skeleton-chart'],
  ])('%s is a busy region with a screen-reader-only status', (_name, make, shape) => {
    const region = make();
    expect(region.getAttribute('aria-busy')).toBe('true');
    const status = region.querySelector('.visually-hidden[role="status"]');
    expect(status?.textContent).toBe('Cargando…');
    expect(region.querySelector(shape)).not.toBeNull();
  });

  it('wraps content in a frame with the board shell and nothing else around it', () => {
    const frame = FrameSkeleton(BoardSkeleton());
    expect(frame.classList.contains('app-frame')).toBe(true);
    expect(frame.querySelector('.app-shell .skeleton-board')).not.toBeNull();
    expect(frame.querySelector('.app-shell .skeleton-board > .toolbar')).not.toBeNull();
    expect(frame.querySelector('.app-shell .skeleton-board > .app-page .board-page > .board')).not.toBeNull();
    expect(frame.children).toHaveLength(1);
  });

  it('sizes the search placeholder like the real field, taller than the button-sized fillers', () => {
    const board = BoardSkeleton();
    expect(board.querySelectorAll('.toolbar-search > .skeleton-control.skeleton-search')).toHaveLength(1);
    expect(board.querySelectorAll('.skeleton-search')).toHaveLength(1);
  });

  it('mirrors the loaded board structure: toolbar areas, nav row, four lanes and uniform cards', () => {
    const board = BoardSkeleton();
    for (const area of ['brand', 'actions', 'search', 'filters', 'history', 'views']) {
      expect(board.querySelectorAll(`.toolbar > .toolbar-${area}`)).toHaveLength(1);
    }
    expect(board.querySelectorAll('.board-nav')).toHaveLength(1);
    const lanes = [...board.querySelectorAll('.board > .column')];
    expect(lanes.map((lane) => lane.querySelectorAll('.column-list > .task-card').length)).toEqual([2, 2, 2, 2]);
    for (const lane of lanes) {
      expect(lane.querySelectorAll('.column-header > .skeleton')).toHaveLength(2);
    }
    for (const card of board.querySelectorAll('.task-card')) {
      expect(card.querySelectorAll(':scope > .task-title, :scope > .task-meta')).toHaveLength(3);
      expect(card.querySelectorAll('.skeleton-actions')).toHaveLength(1);
    }
  });
});
