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
    ['board', BoardSkeleton, '.skeleton-column'],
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
    expect(frame.children).toHaveLength(1);
  });
});
