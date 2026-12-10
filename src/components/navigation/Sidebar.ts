import { HOME_HASH, VIEW_ROUTES, viewHash } from '../../app/router.ts';
import type { ResolvedRoute } from '../../app/router.ts';
import type { ViewMode, SidebarPersistence } from '../../services/ports.ts';
import type { Board } from '../../domain/index.ts';
import type { BoardStore } from '../../stores/index.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';

export interface SidebarProps {
  readonly store: BoardStore;
  readonly onOpenBoard: (boardId: string) => void;
  readonly onNewBoard: () => void;
  /** Remembers the collapsed state on wide screens; without it the state lives in memory. */
  readonly preference?: SidebarPersistence;
  /** Narrow screens show the sidebar off-canvas: closed by default and not persisted. */
  readonly isNarrow?: () => boolean;
}

export interface SidebarHandle {
  /** The panel (with its backdrop); hidden while collapsed. */
  readonly element: HTMLElement;
  /** Button that collapses/expands the panel; the layout places it next to the breadcrumb. */
  readonly toggle: HTMLButtonElement;
  /** Re-renders the links for the current route and store state. */
  sync(route: ResolvedRoute | null): void;
}

const SIDEBAR_ID = 'app-sidebar';
const NARROW_QUERY = '(max-width: 719px)';
const VIEWS = Object.keys(VIEW_ROUTES) as ViewMode[];

const defaultIsNarrow = (): boolean => globalThis.matchMedia?.(NARROW_QUERY).matches ?? false;

function link(label: string, href: string, current: boolean): Template {
  return current
    ? html`<li><a class="sidebar-link" href="${href}" aria-current="page">${label}</a></li>`
    : html`<li><a class="sidebar-link" href="${href}">${label}</a></li>`;
}

function boardLink(board: Board, active: boolean): Template {
  return active
    ? html`<li><a class="sidebar-link" href="${viewHash('board')}" data-action="open-board" data-board-id="${board.id}" aria-current="true">${board.name}</a></li>`
    : html`<li><a class="sidebar-link" href="${viewHash('board')}" data-action="open-board" data-board-id="${board.id}">${board.name}</a></li>`;
}

export function createSidebar({
  store,
  onOpenBoard,
  onNewBoard,
  preference,
  isNarrow = defaultIsNarrow,
}: SidebarProps): SidebarHandle {
  const shell = render(html`
    <div class="sidebar-shell" id="${SIDEBAR_ID}">
      <div class="sidebar-backdrop" data-action="close-sidebar"></div>
      <aside class="sidebar">
        <nav aria-label="Navegación principal">
          <ul class="sidebar-list" data-role="home"></ul>
          <h2 class="sidebar-heading" id="sidebar-boards-title">Tableros</h2>
          <ul class="sidebar-list" data-role="boards" aria-labelledby="sidebar-boards-title"></ul>
          <button type="button" class="btn btn-ghost sidebar-new" data-action="new-board">Nuevo tablero</button>
          <div data-role="views"></div>
        </nav>
      </aside>
    </div>
  `);
  const toggle = render<HTMLButtonElement>(html`
    <button
      type="button"
      class="btn btn-ghost sidebar-toggle"
      aria-controls="${SIDEBAR_ID}"
      aria-label="Menú lateral"
    ><span aria-hidden="true">☰</span></button>
  `);
  const homeList = requireElement<HTMLElement>(shell, '[data-role="home"]');
  const boardList = requireElement<HTMLElement>(shell, '[data-role="boards"]');
  const viewsHost = requireElement<HTMLElement>(shell, '[data-role="views"]');

  let expanded = isNarrow() ? false : !(preference?.loadCollapsed() ?? false);

  const apply = (): void => {
    shell.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
  };
  const setExpanded = (next: boolean): void => {
    expanded = next;
    apply();
    if (!isNarrow()) preference?.saveCollapsed(!next);
  };
  const closeOffCanvas = (): void => {
    if (isNarrow() && expanded) setExpanded(false);
  };
  apply();

  toggle.addEventListener('click', () => setExpanded(!expanded));
  shell.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isNarrow() || !expanded) return;
    setExpanded(false);
    toggle.focus();
  });
  // choosing any destination closes the off-canvas panel
  shell.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a') !== null) closeOffCanvas();
  });

  on(shell, {
    'close-sidebar': closeOffCanvas,
    'new-board': () => {
      closeOffCanvas();
      onNewBoard();
    },
    'open-board': (anchor, event) => {
      event.preventDefault();
      onOpenBoard(anchor.dataset.boardId ?? '');
    },
  });

  return {
    element: shell,
    toggle,
    sync(route) {
      const activeId = store.getActiveBoardId();
      homeList.replaceChildren(renderFragment(link('Inicio', HOME_HASH, route?.kind === 'home')));
      boardList.replaceChildren(
        renderFragment(html`${store.getBoards().map((board) => boardLink(board, board.id === activeId))}`),
      );
      viewsHost.replaceChildren(
        route?.kind === 'view'
          ? renderFragment(html`
              <h2 class="sidebar-heading" id="sidebar-views-title">Vistas</h2>
              <ul class="sidebar-list" aria-labelledby="sidebar-views-title">
                ${VIEWS.map((view) =>
                  link(VIEW_ROUTES[view].title, viewHash(view), route.view === view),
                )}
              </ul>
            `)
          : renderFragment(html``),
      );
    },
  };
}
