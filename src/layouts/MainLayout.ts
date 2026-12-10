import { MOVE_HELP_ID } from '../components/board/TaskCard.ts';
import { html, render } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';

export interface MainLayoutHandle {
  /** The whole frame; dialogs and toasts can be appended here. */
  readonly element: HTMLElement;
  /** The single column (header, page, bulk bar): owner of sticky bars. */
  readonly main: HTMLElement;
  /** Where the current page is mounted; focusable so route changes can move focus here. */
  readonly outlet: HTMLElement;
  /** Places the header (toolbar with board and view switchers) above the page. */
  mountHeader(header: HTMLElement): void;
}

/** App frame: header (toolbar, view switchers), page outlet and the keyboard-move help text. */
export function MainLayout(): MainLayoutHandle {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-shell">
        <p id="${MOVE_HELP_ID}" class="visually-hidden">
          Para mover la tarjeta enfocada usa Alt más las flechas: izquierda y derecha cambian de
          columna, arriba y abajo cambian el orden.
        </p>
        <div class="app-page" data-slot="board" tabindex="-1"></div>
      </div>
    </div>
  `);
  const shell = requireElement<HTMLElement>(frame, '.app-shell');
  const outlet = requireElement<HTMLElement>(shell, '[data-slot="board"]');
  return {
    element: frame,
    main: shell,
    outlet,
    mountHeader: (header) => shell.prepend(header),
  };
}
