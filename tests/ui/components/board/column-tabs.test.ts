import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnTabs } from '../../../../src/components/board/ColumnTabs.ts';
import type { ColumnTabsHandle } from '../../../../src/components/board/ColumnTabs.ts';

interface FakeObserver {
  readonly callback: IntersectionObserverCallback;
  readonly options: IntersectionObserverInit | undefined;
  readonly observed: Element[];
  disconnected: boolean;
}

const COLUMNS = [
  { id: 'a', title: 'Por hacer', count: 2 },
  { id: 'b', title: 'En progreso', count: 0 },
  { id: 'c', title: 'Completado', count: 5 },
] as const;

let observers: FakeObserver[];
let scrollIntoView: ReturnType<typeof vi.fn>;

function mount(): { tabs: ColumnTabsHandle; board: HTMLElement; links: HTMLAnchorElement[] } {
  const board = document.createElement('main');
  board.className = 'board';
  for (const column of COLUMNS) {
    const section = document.createElement('section');
    section.className = 'column';
    section.id = `column-${column.id}`;
    board.append(section);
  }
  const tabs = ColumnTabs({ columns: COLUMNS, board });
  document.body.replaceChildren(tabs.element, board);
  return { tabs, board, links: Array.from(tabs.element.querySelectorAll('a')) };
}

function entry(target: Element, ratio: number): IntersectionObserverEntry {
  return { target, isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry;
}

beforeEach(() => {
  observers = [];
  scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly record: FakeObserver;
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.record = { callback, options, observed: [], disconnected: false };
        observers.push(this.record);
      }
      observe(target: Element): void {
        this.record.observed.push(target);
      }
      disconnect(): void {
        this.record.disconnected = true;
      }
      unobserve(): void {}
    },
  );
  window.location.hash = '#/tablero';
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('ColumnTabs', () => {
  it('renders a labelled nav with one link per column and its count', () => {
    const { tabs, links } = mount();
    expect(tabs.element.tagName).toBe('NAV');
    expect(tabs.element.getAttribute('aria-label')).toBe('Columnas');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#column-a', '#column-b', '#column-c']);
    expect(links.map((link) => link.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Por hacer 2',
      'En progreso 0',
      'Completado 5',
    ]);
  });

  it('scrolls the board to the clicked column without touching the hash', () => {
    const { board, links } = mount();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[2]?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.hash).toBe('#/tablero');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(board.querySelector('#column-c'));
    expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'start', block: 'nearest', behavior: 'smooth' });
  });

  it('skips the smooth animation under reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const { links } = mount();
    links[1]?.click();
    expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'start', block: 'nearest', behavior: 'auto' });
  });

  it('observes every column inside the board scroller at a 0.6 threshold', () => {
    const { board } = mount();
    const [observer] = observers;
    expect(observer?.options?.root).toBe(board);
    expect(observer?.options?.threshold).toBe(0.6);
    expect(observer?.observed.map((node) => node.id)).toEqual(['column-a', 'column-b', 'column-c']);
  });

  it('marks the first tab current until the observer reports', () => {
    const { links } = mount();
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(['true', null, null]);
  });

  it('marks the most visible column as the current tab', () => {
    const { board, links } = mount();
    const [observer] = observers;
    const [a, b, c] = Array.from(board.querySelectorAll('.column'));
    if (!a || !b || !c) throw new Error('missing columns');
    observer?.callback([entry(a, 0.1), entry(b, 0.7), entry(c, 0.2)], {} as IntersectionObserver);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    observer?.callback([entry(b, 0), entry(c, 1)], {} as IntersectionObserver);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([null, null, 'true']);
  });

  describe('tab strip', () => {
    function stub(tabs: ColumnTabsHandle, links: HTMLAnchorElement[], clientWidth: number, scrollWidth: number) {
      const strip = tabs.element;
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: clientWidth });
      Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: scrollWidth });
      strip.getBoundingClientRect = () => ({ left: 0, right: clientWidth, width: clientWidth }) as DOMRect;
      links.forEach((link, index) => {
        // tabs are 150px wide, laid out left to right, shifted by the strip's scroll
        link.getBoundingClientRect = () =>
          ({ left: index * 150 - strip.scrollLeft, right: index * 150 + 150 - strip.scrollLeft, width: 150 }) as DOMRect;
      });
    }

    it('scrolls the strip, not the page, so the active tab is fully visible', () => {
      const { tabs, board, links } = mount();
      stub(tabs, links, 300, 450);
      const scrollTo = vi.fn();
      tabs.element.scrollTo = scrollTo as unknown as typeof tabs.element.scrollTo;
      const [observer] = observers;
      const c = board.querySelector('#column-c');
      if (!c) throw new Error('missing column');
      observer?.callback([entry(c, 1)], {} as IntersectionObserver);
      expect(scrollTo).toHaveBeenCalledWith({ left: 166, behavior: 'smooth' });
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('keeps the strip still when the active tab is already visible', () => {
      const { tabs, links } = mount();
      stub(tabs, links, 320, 450);
      const scrollTo = vi.fn();
      tabs.element.scrollTo = scrollTo as unknown as typeof tabs.element.scrollTo;
      links[1]?.click();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('fades the right edge only while the strip can scroll further right', () => {
      const { tabs, links } = mount();
      stub(tabs, links, 300, 450);
      tabs.element.dispatchEvent(new Event('scroll'));
      expect(tabs.element.classList.contains('has-more')).toBe(true);
      tabs.element.scrollLeft = 150;
      tabs.element.dispatchEvent(new Event('scroll'));
      expect(tabs.element.classList.contains('has-more')).toBe(false);
    });
  });

  it('disconnects the observer on dispose', () => {
    const { tabs } = mount();
    tabs.dispose();
    expect(observers[0]?.disconnected).toBe(true);
  });
});
