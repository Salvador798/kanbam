import { afterEach, describe, expect, it, vi } from 'vitest';
import { measureScrollEdges, watchScrollEdges } from '../../../src/lib/utils/scroll-edges.ts';

function scroller(metrics: { scrollTop: number; scrollHeight: number; clientHeight: number }): HTMLElement {
  const el = document.createElement('div');
  for (const [key, value] of Object.entries(metrics)) {
    Object.defineProperty(el, key, { configurable: true, writable: true, value });
  }
  return el;
}

afterEach(() => vi.restoreAllMocks());

describe('measureScrollEdges', () => {
  it('reports no edges when the content fits', () => {
    expect(measureScrollEdges({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 })).toEqual({ top: false, bottom: false });
  });

  it('reports content below at the top of the scroll', () => {
    expect(measureScrollEdges({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 })).toEqual({ top: false, bottom: true });
  });

  it('reports both edges in the middle', () => {
    expect(measureScrollEdges({ scrollTop: 200, scrollHeight: 900, clientHeight: 300 })).toEqual({ top: true, bottom: true });
  });

  it('reports content above at the end, tolerating sub-pixel rounding', () => {
    expect(measureScrollEdges({ scrollTop: 599.4, scrollHeight: 900, clientHeight: 300 })).toEqual({ top: true, bottom: false });
  });
});

describe('watchScrollEdges', () => {
  it('sets data attributes immediately and on scroll', () => {
    const el = scroller({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 });
    watchScrollEdges(el);
    expect(el.hasAttribute('data-scroll-top')).toBe(false);
    expect(el.hasAttribute('data-scroll-bottom')).toBe(true);

    Object.defineProperty(el, 'scrollTop', { configurable: true, value: 200 });
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scroll-top')).toBe(true);
    expect(el.hasAttribute('data-scroll-bottom')).toBe(true);

    Object.defineProperty(el, 'scrollTop', { configurable: true, value: 600 });
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scroll-top')).toBe(true);
    expect(el.hasAttribute('data-scroll-bottom')).toBe(false);
  });

  it('re-measures when the content changes', async () => {
    const el = scroller({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 });
    watchScrollEdges(el);
    expect(el.hasAttribute('data-scroll-bottom')).toBe(false);
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 900 });
    el.append(document.createElement('p'));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(el.hasAttribute('data-scroll-bottom')).toBe(true);
  });

  it('stops observing after dispose', () => {
    const el = scroller({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 });
    const stop = watchScrollEdges(el);
    stop();
    Object.defineProperty(el, 'scrollTop', { configurable: true, value: 200 });
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scroll-top')).toBe(false);
  });
});
