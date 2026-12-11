import { DEFAULT_BOARD_SHAPE } from '../../lib/board-shape.ts';
import type { BoardShape, ColumnShape, TitleLines } from '../../lib/board-shape.ts';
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

/**
 * Same anatomy as `.task-card`: title slot (always two lines tall, filled with one or two lines),
 * two meta rows, and the touch action row.
 */
function cardPlaceholder(titleLines: TitleLines): Block {
  const twoLines = titleLines === 2;
  return html`
    <div class="task-card skeleton-card" aria-hidden="true">
      <div class="task-title ${twoLines ? 'skeleton-title-2' : ''}">
        ${skeletonBlock('skeleton-line')}${twoLines ? skeletonBlock('skeleton-line skeleton-line-short') : null}
      </div>
      <div class="task-meta">${skeletonBlock('skeleton-line skeleton-meta-line')}</div>
      <div class="task-meta task-meta-detail">${skeletonBlock('skeleton-line skeleton-meta-line skeleton-meta-short')}</div>
      <div class="skeleton-actions">${skeletonBlock('skeleton-actions-bar')}</div>
    </div>
  `;
}

/** An empty lane keeps the real empty-state slot (`.column-empty`), same box, no text. */
const EMPTY_LANE: Block = html`<div class="column-empty skeleton-empty" aria-hidden="true"></div>`;

function lanePlaceholder({ cards, titleLines }: ColumnShape): Block {
  return html`
    <section class="column" aria-hidden="true">
      <div class="column-header">
        ${skeletonBlock('skeleton-title')}
        ${skeletonBlock('skeleton-count')}
      </div>
      <div class="column-list">
        ${cards === 0 ? EMPTY_LANE : titleLines.slice(0, cards).map(cardPlaceholder)}
      </div>
    </section>
  `;
}

/**
 * Board view shape, built from the real layout primitives (`.toolbar`, `.app-page`, `.board-nav`,
 * `.board`, `.column`, `.task-card`) so every box lands where the loaded UI will put it.
 * The region itself is `display: contents`, so toolbar and page are direct children of the shell.
 * `shape` is the last board the visitor saw (cards per lane, title lines), so lane heights match.
 */
export function BoardSkeleton(shape: BoardShape = DEFAULT_BOARD_SHAPE): HTMLElement {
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
          <div class="board">${shape.columns.map(lanePlaceholder)}</div>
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
