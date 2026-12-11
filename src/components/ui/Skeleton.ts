import { html, render, type Template } from '../../lib/html.ts';

type Block = Template;

/** One shimmering placeholder block; purely decorative. */
export function skeletonBlock(className = ''): Block {
  return html`<span class="skeleton ${className}" aria-hidden="true"></span>`;
}

const repeat = (count: number, make: (index: number) => Block): Block[] =>
  Array.from({ length: count }, (_, index) => make(index));

/**
 * Wraps placeholder content in a busy region: screen readers get a hidden "Cargando…" status,
 * sighted users see only the blocks.
 */
function region(className: string, content: Block): HTMLElement {
  return render(html`
    <div class="skeleton-region ${className}" aria-busy="true">
      <span class="visually-hidden" role="status">Cargando…</span>
      ${content}
    </div>
  `);
}

/** Cards per lane in the loading board: a believable, uneven distribution. */
const LANE_CARDS: readonly number[] = [3, 2, 2, 1];

/** Same anatomy as `.task-card`: two-line title slot, two meta rows, and the touch action row. */
function cardPlaceholder(): Block {
  return html`
    <div class="task-card skeleton-card" aria-hidden="true">
      <div class="task-title">${skeletonBlock('skeleton-line')}</div>
      <div class="task-meta">${skeletonBlock('skeleton-line skeleton-meta-line')}</div>
      <div class="task-meta task-meta-detail">${skeletonBlock('skeleton-line skeleton-meta-line skeleton-meta-short')}</div>
      <div class="skeleton-actions">${skeletonBlock('skeleton-actions-bar')}</div>
    </div>
  `;
}

function lanePlaceholder(cards: number): Block {
  return html`
    <section class="column" aria-hidden="true">
      <div class="column-header">
        ${skeletonBlock('skeleton-title')}
        ${skeletonBlock('skeleton-count')}
      </div>
      <div class="column-list">${repeat(cards, cardPlaceholder)}</div>
    </section>
  `;
}

/**
 * Board view shape, built from the real layout primitives (`.toolbar`, `.app-page`, `.board-nav`,
 * `.board`, `.column`, `.task-card`) so every box lands where the loaded UI will put it.
 * The region itself is `display: contents`, so toolbar and page are direct children of the shell.
 */
export function BoardSkeleton(): HTMLElement {
  return region(
    'skeleton-board',
    html`
      <header class="toolbar" aria-hidden="true">
        <div class="toolbar-brand">${skeletonBlock('skeleton-control skeleton-brand')}</div>
        <div class="toolbar-actions">
          ${skeletonBlock('skeleton-control skeleton-new')}
          ${skeletonBlock('skeleton-control skeleton-square')}
        </div>
        <div class="toolbar-search">${skeletonBlock('skeleton-control skeleton-search')}</div>
        <div class="toolbar-filters">${skeletonBlock('skeleton-control skeleton-filters')}</div>
        <div class="toolbar-history">
          ${skeletonBlock('skeleton-control skeleton-square')}
          ${skeletonBlock('skeleton-control skeleton-square')}
        </div>
        <div class="toolbar-views">${skeletonBlock('skeleton-control skeleton-views')}</div>
      </header>
      <div class="app-page">
        <div class="board-page">
          <div class="board-nav skeleton-nav" aria-hidden="true">
            ${skeletonBlock('skeleton-nav-arrow skeleton-nav-prev')}
            ${skeletonBlock('skeleton-nav-tabs')}
            ${skeletonBlock('skeleton-nav-status')}
            ${skeletonBlock('skeleton-nav-arrow skeleton-nav-next')}
          </div>
          <div class="board">${LANE_CARDS.map(lanePlaceholder)}</div>
        </div>
      </div>
    `,
  );
}

/** Metrics shape: KPI tiles and chart panels. */
export function MetricsSkeleton(): HTMLElement {
  return region(
    'skeleton-metrics',
    html`
      <div class="skeleton-kpis">${repeat(4, () => skeletonBlock('skeleton-kpi'))}</div>
      <div class="skeleton-charts">${repeat(4, () => skeletonBlock('skeleton-chart'))}</div>
    `,
  );
}

/** App frame around the board skeleton, shaped like the real one so nothing jumps when the board arrives. */
export function FrameSkeleton(content: HTMLElement): HTMLElement {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-shell"></div>
    </div>
  `);
  frame.querySelector('.app-shell')?.append(content);
  return frame;
}
