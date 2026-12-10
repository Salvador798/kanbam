import { describe, expect, it } from 'vitest';
import {
  BoardSkeleton,
  DashboardSkeleton,
  FrameSkeleton,
  LoginSkeleton,
  MetricsSkeleton,
  skeletonBlock,
} from '../../../../src/components/ui/Skeleton.ts';

describe('Skeleton', () => {
  it('renders decorative blocks', () => {
    const el = document.createElement('div');
    el.innerHTML = '';
    const region = DashboardSkeleton();
    el.append(region);
    expect(el.querySelectorAll('.skeleton[aria-hidden="true"]').length).toBeGreaterThan(5);
    expect(skeletonBlock).toBeTypeOf('function');
  });

  it.each([
    ['dashboard', DashboardSkeleton, '.skeleton-board-card'],
    ['board', BoardSkeleton, '.skeleton-column'],
    ['metrics', MetricsSkeleton, '.skeleton-chart'],
    ['login', LoginSkeleton, '.skeleton-field'],
  ])('%s is a busy region with a screen-reader-only status', (_name, make, shape) => {
    const region = make();
    expect(region.getAttribute('aria-busy')).toBe('true');
    const status = region.querySelector('.visually-hidden[role="status"]');
    expect(status?.textContent).toBe('Cargando…');
    expect(region.querySelector(shape)).not.toBeNull();
  });

  it('mirrors the dashboard layout: status line, board cards with a lane bar, and the aside', () => {
    const region = DashboardSkeleton();
    expect(region.querySelector('.skeleton-status')).not.toBeNull();
    expect(region.querySelectorAll('.skeleton-board-card .skeleton-lane')).toHaveLength(4);
    expect(region.querySelector('.skeleton-home-columns > .skeleton-home-aside')).not.toBeNull();
  });

  it('wraps content in a frame, with or without sidebar placeholder', () => {
    expect(FrameSkeleton(BoardSkeleton(), true).querySelector('.skeleton-sidebar')).not.toBeNull();
    const bare = FrameSkeleton(BoardSkeleton(), false);
    expect(bare.classList.contains('app-frame-no-sidebar')).toBe(true);
    expect(bare.querySelector('.app-shell .skeleton-board')).not.toBeNull();
  });
});
