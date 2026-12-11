import { DEFAULT_BOARD_SHAPE } from '../../lib/board-shape.ts';
import type { BoardShape, CardShape, ColumnShape, TitleSize } from '../../lib/board-shape.ts';
import { html, render } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { BoardSwitcherLoading } from '../management/BoardSwitcher.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { PagerControls } from './BoardPager.ts';
import { emptyMessage } from './Column.ts';
import { columnTabsMarkup } from './ColumnTabs.ts';
import { ToolbarChrome } from './Toolbar.ts';
import { ViewSwitcher } from './ViewSwitcher.ts';

/**
 * Loading state of the board view. The real toolbar, nav row, lanes and cards lay everything out,
 * and what is already known is drawn for real: the toolbar chrome, the column titles and every
 * card's anatomy as last seen (`BoardShape`). Only the unknown is a skeleton: the board name, the
 * counts and the card text, each sized after the text it stands in for, and absent where the real
 * card had nothing, so the placeholder holds no more ink than the loaded page.
 */

/** Width of a one-line title bar after the length class of the title it stands in for. */
const TITLE_WIDTH: Readonly<Record<TitleSize, string>> = { short: '40%', medium: '65%', long: '90%' };

/** The wrapped two-line title: a nearly full first line and a partial second one. */
const TWO_LINE_WIDTHS = ['96%', '55%'] as const;

function cardPlaceholder({ lines, size, labels, due, subtasks, description, blocked }: CardShape): Template {
  return html`
    <div class="task-card">
      <span class="task-select"><span class="task-select-mark"></span></span>
      <div class="task-title">
        ${(lines === 2 ? TWO_LINE_WIDTHS : [TITLE_WIDTH[size]]).map((width) => skeleton({ width }))}
      </div>
      <div class="task-meta">
        <span class="task-priority">${skeleton({ width: '3em' })}</span>
        ${blocked ? skeleton({ width: '5em' }) : null}
        ${Array.from({ length: labels }, () => skeleton({ shape: 'pill', width: '3.5em' }))}
      </div>
      <div class="task-meta task-meta-detail">
        ${due ? skeleton({ width: '6em' }) : null}
        ${subtasks ? skeleton({ width: '4em' }) : null}
        ${description ? html`<span class="task-has-desc">${skeleton({ shape: 'pill', width: '14px', height: '0.6em' })}</span>` : null}
      </div>
      <div class="skeleton-actions"></div>
    </div>
  `;
}

function lanePlaceholder({ title, cards }: ColumnShape): Template {
  return html`
    <section class="column">
      <div class="column-header">
        <h2 class="column-title">${title}</h2>
        <span class="column-meta"><span class="column-count">${skeleton({ width: '0.55em', height: '0.65em' })}</span></span>
      </div>
      <div class="column-list">
        ${cards.length === 0 ? html`<p class="column-empty">${emptyMessage(false)}</p>` : cards.map(cardPlaceholder)}
      </div>
    </section>
  `;
}

/** The real header chrome, inert; only the board name is unknown. */
function toolbarPlaceholder(): HTMLElement {
  const header = ToolbarChrome({ resettable: false });
  requireElement<HTMLElement>(header, '.toolbar-brand').append(BoardSwitcherLoading());
  const views = ViewSwitcher({ getView: () => 'board', onSelect: () => undefined });
  requireElement<HTMLElement>(header, '[data-slot="views"]').append(views.element);
  return header;
}

/** Phone tabs (real titles, counts unknown) and the tablet pager (real arrows, disabled). */
function navPlaceholder(columns: readonly ColumnShape[]): HTMLElement {
  const nav = render(html`<div class="board-nav"></div>`);
  const tabs = render(
    columnTabsMarkup(
      columns.map(({ title }, index) => ({ id: `loading-${index}`, title, count: skeleton({ width: '1ch', height: '0.7em' }) })),
    ),
  );
  tabs.querySelector('.column-tab')?.setAttribute('aria-current', 'true');
  const pager = PagerControls('board');
  for (const button of pager.querySelectorAll('.board-pager-btn')) button.setAttribute('aria-disabled', 'true');
  requireElement<HTMLElement>(pager, '.board-pager-status').textContent = `1–2 de ${columns.length}`;
  nav.append(tabs, pager);
  return nav;
}

/** `shape` is the last board the visitor saw (see `lib/board-shape`); without one, a typical board. */
export function BoardSkeleton(shape: BoardShape = DEFAULT_BOARD_SHAPE): HTMLElement {
  const region = loadingRegion(
    html`
      <div data-slot="toolbar"></div>
      <div class="app-page">
        <div class="board-page">
          <div data-slot="nav"></div>
          <div class="board">${shape.columns.map(lanePlaceholder)}</div>
        </div>
      </div>
    `,
    { className: 'skeleton-board', label: 'Cargando el tablero…' },
  );
  requireElement<HTMLElement>(region, '[data-slot="toolbar"]').replaceWith(toolbarPlaceholder());
  requireElement<HTMLElement>(region, '[data-slot="nav"]').replaceWith(navPlaceholder(shape.columns));
  return region;
}

/** App frame around the board skeleton, shaped like the real one so nothing jumps when the board arrives. */
export function FrameSkeleton(content: HTMLElement): HTMLElement {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-shell"></div>
    </div>
  `);
  requireElement<HTMLElement>(frame, '.app-shell').append(content);
  return frame;
}
