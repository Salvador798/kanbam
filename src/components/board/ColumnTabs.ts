import { html, on, render } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';

export interface ColumnTab {
  readonly id: string;
  readonly title: string;
  readonly count: number;
}

export interface ColumnTabsProps {
  readonly columns: readonly ColumnTab[];
  /** The horizontally scrolling board: scroll target of the tabs and root of the visibility tracking. */
  readonly board: HTMLElement;
}

export interface ColumnTabsHandle {
  readonly element: HTMLElement;
  /** Stops tracking which column is in view. */
  dispose(): void;
}

/** Breathing room kept between the active tab and the strip edge (clear of the right-edge fade). */
const EDGE_GAP = 16;

/** Share of a column that must be inside the board for it to count as the one being read. */
const VISIBLE_THRESHOLD = 0.6;

/** One tab of the strip; `count` may be a placeholder while the real number is not known yet. */
export interface ColumnTabMarkup {
  readonly id: string;
  readonly title: string;
  readonly count: string | Template;
}

/** The tab strip's markup, shared with the loading state (which fills `count` with a skeleton). */
export function columnTabsMarkup(tabs: readonly ColumnTabMarkup[]): Template {
  return html`
    <nav class="column-tabs" aria-label="Columnas">
      ${tabs.map(
        ({ id, title, count }) => html`
          <a class="column-tab" href="#column-${id}" data-action="goto-column" data-column-id="${id}">
            ${title} <span class="column-tab-count">${count}</span>
          </a>
        `,
      )}
    </nav>
  `;
}

/**
 * Phone-only navigation over the board's columns (CSS hides it from 600px up). Links are real anchors
 * (`#column-<id>`) but the click is intercepted: the app's hash router must not see them.
 */
export function ColumnTabs({ columns, board }: ColumnTabsProps): ColumnTabsHandle {
  const nav = render(columnTabsMarkup(columns.map(({ id, title, count }) => ({ id, title, count: String(count) }))));
  const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('.column-tab'));

  const prefersReducedMotion = (): boolean =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /** Right-edge fade hint, shown only while the strip can still scroll further right. */
  const syncFade = (): void => {
    nav.classList.toggle('has-more', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1);
  };

  /** Scrolls the strip itself (never the page) just enough to show the whole tab. */
  const revealTab = (link: HTMLElement): void => {
    const strip = nav.getBoundingClientRect();
    const tab = link.getBoundingClientRect();
    let delta = 0;
    if (tab.right + EDGE_GAP > strip.right) delta = tab.right + EDGE_GAP - strip.right;
    else if (tab.left - EDGE_GAP < strip.left) delta = tab.left - EDGE_GAP - strip.left;
    if (delta === 0) return;
    const left = Math.max(0, nav.scrollLeft + delta);
    if (typeof nav.scrollTo === 'function') nav.scrollTo({ left, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    else nav.scrollLeft = left;
  };

  const setCurrent = (columnId: string | undefined, reveal = false): void => {
    for (const link of links) {
      if (link.dataset.columnId === columnId) {
        link.setAttribute('aria-current', 'true');
        if (reveal) revealTab(link);
      } else link.removeAttribute('aria-current');
    }
  };
  setCurrent(columns[0]?.id);
  nav.addEventListener('scroll', syncFade, { passive: true });
  window.addEventListener('resize', syncFade);
  const firstFrame = requestAnimationFrame(syncFade);

  const columnElement = (columnId: string): HTMLElement | undefined =>
    Array.from(board.querySelectorAll<HTMLElement>('.column')).find((el) => el.id === `column-${columnId}`);

  on(nav, {
    'goto-column': (link, event) => {
      event.preventDefault();
      const columnId = link.dataset.columnId;
      if (columnId === undefined) return;
      columnElement(columnId)?.scrollIntoView({
        inline: 'start',
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      setCurrent(columnId, true);
    },
  });

  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    const ratios = new Map<Element, number>();
    const sections = columns.flatMap(({ id }) => columnElement(id) ?? []);
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        let best: HTMLElement | undefined;
        let bestRatio = 0;
        for (const section of sections) {
          const ratio = ratios.get(section) ?? 0;
          if (ratio > bestRatio) {
            best = section;
            bestRatio = ratio;
          }
        }
        if (best !== undefined) setCurrent(best.id.slice('column-'.length), true);
      },
      { root: board, threshold: VISIBLE_THRESHOLD },
    );
    for (const section of sections) observer.observe(section);
  }

  return {
    element: nav,
    dispose() {
      observer?.disconnect();
      observer = null;
      cancelAnimationFrame(firstFrame);
      window.removeEventListener('resize', syncFade);
    },
  };
}
