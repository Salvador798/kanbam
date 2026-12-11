import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardPager } from '../../../../src/components/board/BoardPager.ts';
import type { BoardPagerHandle } from '../../../../src/components/board/BoardPager.ts';

const LANE = 300; // column width 280 + gap 20

interface Metrics {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}

let frames: FrameRequestCallback[];
let scrollBy: ReturnType<typeof vi.fn>;
let reducedMotion: boolean;

function define(el: HTMLElement, key: string, value: number): void {
  Object.defineProperty(el, key, { configurable: true, writable: true, value });
}

function mount(metrics: Metrics): { pager: BoardPagerHandle; board: HTMLElement; prev: HTMLButtonElement; next: HTMLButtonElement } {
  const board = document.createElement('main');
  board.id = 'board';
  for (let i = 0; i < 4; i += 1) {
    const column = document.createElement('section');
    column.className = 'column';
    define(column, 'offsetLeft', i * LANE);
    define(column, 'offsetWidth', 280);
    board.append(column);
  }
  define(board, 'scrollLeft', metrics.scrollLeft);
  define(board, 'clientWidth', metrics.clientWidth);
  define(board, 'scrollWidth', metrics.scrollWidth);
  board.scrollBy = scrollBy as unknown as typeof board.scrollBy;
  const pager = BoardPager({ board });
  document.body.replaceChildren(pager.element, board);
  flush();
  return {
    pager,
    board,
    prev: pager.element.querySelector<HTMLButtonElement>('[data-action="pager-prev"]') as HTMLButtonElement,
    next: pager.element.querySelector<HTMLButtonElement>('[data-action="pager-next"]') as HTMLButtonElement,
  };
}

function flush(): void {
  const pending = frames;
  frames = [];
  for (const callback of pending) callback(0);
}

beforeEach(() => {
  frames = [];
  scrollBy = vi.fn();
  reducedMotion = false;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reducedMotion && query.includes('reduce') }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('BoardPager', () => {
  it('ignores clicks while aria-disabled and keeps focus on the button', () => {
    const { prev } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    prev.focus();
    prev.click();
    expect(scrollBy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(prev);
  });

  it('announces which columns are in view, politely', () => {
    const { pager, board } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    const status = pager.element.querySelector('.board-pager-status');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('1–2 de 4');
    define(board, 'scrollLeft', 600);
    board.dispatchEvent(new Event('scroll'));
    flush();
    expect(status?.textContent).toBe('3–4 de 4');
  });

  it('renders labelled previous/next buttons controlling the board', () => {
    const { prev, next } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    expect(prev.getAttribute('aria-label')).toBe('Columna anterior');
    expect(next.getAttribute('aria-label')).toBe('Columna siguiente');
    expect(prev.getAttribute('aria-controls')).toBe('board');
    expect(next.getAttribute('aria-controls')).toBe('board');
    expect(prev.type).toBe('button');
    expect(prev.querySelector('svg')).not.toBeNull();
    expect(next.querySelector('svg')).not.toBeNull();
  });

  it('scrolls exactly one lane smoothly on click', () => {
    const { prev, next } = mount({ scrollLeft: 300, clientWidth: 600, scrollWidth: 1200 });
    next.click();
    expect(scrollBy).toHaveBeenLastCalledWith({ left: LANE, behavior: 'smooth' });
    prev.click();
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -LANE, behavior: 'smooth' });
  });

  it('jumps without animation under prefers-reduced-motion', () => {
    reducedMotion = true;
    const { next } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    next.click();
    expect(scrollBy).toHaveBeenLastCalledWith({ left: LANE, behavior: 'auto' });
  });

  it('disables previous at the start and next at the end', () => {
    const start = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    expect(start.prev.getAttribute('aria-disabled')).toBe('true');
    expect(start.next.hasAttribute('aria-disabled')).toBe(false);
    expect(start.prev.disabled).toBe(false);
    const end = mount({ scrollLeft: 600, clientWidth: 600, scrollWidth: 1200 });
    expect(end.prev.hasAttribute('aria-disabled')).toBe(false);
    expect(end.next.getAttribute('aria-disabled')).toBe('true');
  });

  it('updates the disabled state on scroll, throttled to one frame', () => {
    const { board, prev, next } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    define(board, 'scrollLeft', 600);
    board.dispatchEvent(new Event('scroll'));
    board.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(1);
    flush();
    expect(prev.hasAttribute('aria-disabled')).toBe(false);
    expect(next.getAttribute('aria-disabled')).toBe('true');
  });

  it('is hidden when everything fits and shows again after a resize', () => {
    const { pager, board } = mount({ scrollLeft: 0, clientWidth: 1200, scrollWidth: 1200 });
    expect(pager.element.hidden).toBe(true);
    define(board, 'clientWidth', 600);
    window.dispatchEvent(new Event('resize'));
    flush();
    expect(pager.element.hidden).toBe(false);
  });

  it('is not hidden before the first measurement, so the nav row keeps its space while the page paints', () => {
    const board = document.createElement('main');
    board.id = 'board';
    const pager = BoardPager({ board });
    expect(pager.element.hidden).toBe(false);
  });

  it('removes its listeners on dispose', () => {
    const { pager, board, next } = mount({ scrollLeft: 0, clientWidth: 600, scrollWidth: 1200 });
    const removeBoard = vi.spyOn(board, 'removeEventListener');
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    pager.dispose();
    expect(removeBoard).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith('resize', expect.any(Function));
    define(board, 'scrollLeft', 600);
    board.dispatchEvent(new Event('scroll'));
    expect(frames).toHaveLength(0);
    scrollBy.mockClear();
    next.click();
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
