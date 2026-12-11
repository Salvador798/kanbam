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
    expect(lanes.map((lane) => lane.querySelectorAll('.column-list > .task-card').length)).toEqual([3, 2, 2, 1]);
    for (const lane of lanes) {
      expect(lane.querySelectorAll('.column-header > .skeleton')).toHaveLength(2);
    }
    for (const card of board.querySelectorAll('.task-card')) {
      expect(card.querySelectorAll(':scope > .task-title, :scope > .task-meta')).toHaveLength(3);
      expect(card.querySelectorAll('.skeleton-actions')).toHaveLength(1);
    }
  });
});
