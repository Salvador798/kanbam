import { MOVE_HELP_ID } from '../components/board/TaskCard.ts';
import { HOME_HASH } from '../app/router.ts';
import { html, render } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';

export interface MainLayoutHandle {
  /** The whole frame: sidebar next to the main column; dialogs and toasts can be appended here. */
  readonly element: HTMLElement;
  /** The main column (account bar, breadcrumb, header, page, footer): owner of sticky bars. */
  readonly main: HTMLElement;
  /** Where the current page is mounted; focusable so route changes can move focus here. */
  readonly outlet: HTMLElement;
  /** Places the header (toolbar with board and view switchers) above the page. */
  mountHeader(header: HTMLElement): void;
  /** Places the sidebar beside the page and its toggle and the breadcrumb in the top bar. */
  mountNavigation(navigation: { sidebar: HTMLElement; toggle: HTMLElement; breadcrumb: HTMLElement }): void;
  /** Home shows the sidebar and its toggle; every other route removes both and offers "Volver al inicio". */
  setSidebarVisible(visible: boolean): void;
}

export interface MainLayoutOptions {
  /** Account menu (email + sign out), shown in a bar above the header. */
  readonly account?: HTMLElement;
  /** Board-only frame (demo visitors): never a sidebar, toggle, breadcrumb or link back to the dashboard. */
  readonly boardOnly?: boolean;
}

/** App frame: sidebar, account bar, breadcrumb, header (toolbar, view switchers), page outlet and footer. */
export function MainLayout(options: MainLayoutOptions = {}): MainLayoutHandle {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-sidebar-slot" data-slot="sidebar"></div>
      <div class="app-shell">
        <div class="app-topbar" data-slot="topbar"></div>
        <p id="${MOVE_HELP_ID}" class="visually-hidden">
          Para mover la tarjeta enfocada usa Alt más las flechas: izquierda y derecha cambian de
          columna, arriba y abajo cambian el orden.
        </p>
        <div class="app-page" data-slot="board" tabindex="-1"></div>
      </div>
    </div>
  `);
  const shell = requireElement<HTMLElement>(frame, '.app-shell');
  const sidebarSlot = requireElement<HTMLElement>(frame, '[data-slot="sidebar"]');
  const topbar = requireElement<HTMLElement>(frame, '[data-slot="topbar"]');
  const outlet = requireElement<HTMLElement>(shell, '[data-slot="board"]');
  const accountBar = options.account === undefined ? null : render(html`<div class="app-account"></div>`);
  if (accountBar !== null && options.account !== undefined) {
    accountBar.append(options.account);
    shell.prepend(accountBar);
  }
  const backLink = render<HTMLAnchorElement>(
    html`<a class="app-back" href="${HOME_HASH}" aria-label="Volver al inicio"><span aria-hidden="true">←</span> Inicio</a>`,
  );
  let navigation: { sidebar: HTMLElement; toggle: HTMLElement; breadcrumb: HTMLElement } | null = null;
  const place = (visible: boolean): void => {
    if (navigation === null) return;
    if (options.boardOnly === true) {
      frame.classList.add('app-frame-no-sidebar');
      sidebarSlot.replaceChildren();
      topbar.replaceChildren();
      topbar.hidden = true;
      return;
    }
    frame.classList.toggle('app-frame-no-sidebar', !visible);
    if (visible) {
      sidebarSlot.replaceChildren(navigation.sidebar);
      topbar.replaceChildren(navigation.toggle, navigation.breadcrumb);
    } else {
      sidebarSlot.replaceChildren();
      topbar.replaceChildren(backLink);
    }
  };
  return {
    element: frame,
    main: shell,
    outlet,
    mountHeader: (header) => topbar.after(header),
    mountNavigation: (next) => {
      navigation = next;
      place(true);
    },
    setSidebarVisible: place,
  };
}
