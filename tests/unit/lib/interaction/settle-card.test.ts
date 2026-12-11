// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settleCard } from '../../../../src/lib/interaction/settle-card.ts';

type FrameCallback = () => void;

function setup(cardRect: { left: number; top: number }) {
  const container = document.createElement('div');
  const card = document.createElement('article');
  card.className = 'task-card';
  card.dataset.taskId = 't-1';
  card.getBoundingClientRect = () => ({ left: cardRect.left, top: cardRect.top }) as DOMRect;
  const animate = vi.fn();
  (card as unknown as { animate: unknown }).animate = animate;
  container.append(card);

  const frames: FrameCallback[] = [];
  const raf = (callback: FrameCallback) => {
    frames.push(callback);
  };
  const flush = () => frames.shift()?.();
  return { container, card, animate, frames, raf, flush };
}

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
}

describe('settleCard', () => {
  beforeEach(() => {
    stubReducedMotion(false);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('animates the card from the indicator position to its slot', () => {
    const { container, animate, raf, flush } = setup({ left: 100, top: 300 });
    settleCard(container, 't-1', { left: 40, top: 220 }, raf);
    flush();
    expect(animate).toHaveBeenCalledTimes(1);
    const [keyframes, options] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions];
    expect(keyframes[0]).toMatchObject({ transform: 'translate(-60px, -80px)', opacity: 0.6 });
    expect(keyframes[1]).toMatchObject({ transform: 'none', opacity: 1 });
    expect(options).toMatchObject({ duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  });

  it('skips when the delta is under 1px on both axes', () => {
    const { container, animate, raf, flush } = setup({ left: 100, top: 300 });
    settleCard(container, 't-1', { left: 100.4, top: 299.6 }, raf);
    flush();
    expect(animate).not.toHaveBeenCalled();
  });

  it('skips under prefers-reduced-motion', () => {
    stubReducedMotion(true);
    const { container, animate, frames, raf } = setup({ left: 100, top: 300 });
    settleCard(container, 't-1', { left: 0, top: 0 }, raf);
    expect(frames).toHaveLength(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it('retries on the next frame while the card is not rendered yet', () => {
    const { container, card, animate, raf, flush } = setup({ left: 100, top: 300 });
    card.remove();
    settleCard(container, 't-1', { left: 0, top: 0 }, raf);
    flush();
    container.append(card);
    flush();
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it('gives up silently after 3 frames', () => {
    const { container, card, animate, frames, raf, flush } = setup({ left: 100, top: 300 });
    card.remove();
    settleCard(container, 't-1', { left: 0, top: 0 }, raf);
    flush();
    flush();
    flush();
    expect(frames).toHaveLength(0);
    container.append(card);
    expect(animate).not.toHaveBeenCalled();
  });

  it('does nothing when the browser has no Web Animations API', () => {
    const { container, card, raf, flush } = setup({ left: 100, top: 300 });
    (card as unknown as { animate: unknown }).animate = undefined;
    settleCard(container, 't-1', { left: 0, top: 0 }, raf);
    expect(() => flush()).not.toThrow();
  });
});
