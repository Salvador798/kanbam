import { html, on, render } from '../../lib/html.ts';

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

/** Share of a column that must be inside the board for it to count as the one being read. */
const VISIBLE_THRESHOLD = 0.6;

/**
 * Phone-only navigation over the board's columns (CSS hides it from 600px up). Links are real anchors
 * (`#column-<id>`) but the click is intercepted: the app's hash router must not see them.
 */
export function ColumnTabs({ columns, board }: ColumnTabsProps): ColumnTabsHandle {
  const nav = render(html`
    <nav class="column-tabs" aria-label="Columnas">
      ${columns.map(
        ({ id, title, count }) => html`
          <a class="column-tab" href="#column-${id}" data-action="goto-column" data-column-id="${id}">
            ${title} <span class="column-tab-count">${String(count)}</span>
          </a>
        `,
      )}
    </nav>
  `);
  const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('.column-tab'));

  const setCurrent = (columnId: string | undefined): void => {
    for (const link of links) {
      if (link.dataset.columnId === columnId) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  setCurrent(columns[0]?.id);

  const columnElement = (columnId: string): HTMLElement | undefined =>
    Array.from(board.querySelectorAll<HTMLElement>('.column')).find((el) => el.id === `column-${columnId}`);

  on(nav, {
    'goto-column': (link, event) => {
      event.preventDefault();
      const columnId = link.dataset.columnId;
      if (columnId === undefined) return;
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      columnElement(columnId)?.scrollIntoView({
        inline: 'start',
        block: 'nearest',
        behavior: reduced ? 'auto' : 'smooth',
      });
      setCurrent(columnId);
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
        if (best !== undefined) setCurrent(best.id.slice('column-'.length));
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
    },
  };
}
