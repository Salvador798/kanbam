import { MOVE_HELP_ID } from '../components/board/TaskCard.ts';
import { htmlToElement, requireElement } from '../lib/utils/dom.ts';

export interface MainLayoutHandle {
  readonly element: HTMLElement;
  /** Where the current page is mounted; focusable so route changes can move focus here. */
  readonly outlet: HTMLElement;
  /** Places the header (toolbar with board and view switchers) above the page. */
  mountHeader(header: HTMLElement): void;
}

/** App frame: header (toolbar, board and view switchers), page outlet and footer. */
export function MainLayout(): MainLayoutHandle {
  const shell = htmlToElement(`
    <div class="app-shell">
      <p id="${MOVE_HELP_ID}" class="visually-hidden">
        Para mover la tarjeta enfocada usa Alt más las flechas: izquierda y derecha cambian de
        columna, arriba y abajo cambian el orden.
      </p>
      <div class="app-page" data-slot="board" tabindex="-1"></div>
      <footer class="app-footer">
        <details class="shortcuts-help">
          <summary>Atajos de teclado</summary>
          <dl class="shortcuts-list">
            <dt><kbd>N</kbd></dt><dd>Nueva tarjeta</dd>
            <dt><kbd>/</kbd></dt><dd>Buscar</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Z</kbd></dt><dd>Deshacer</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Y</kbd> o <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></dt><dd>Rehacer</dd>
            <dt><kbd>Alt</kbd> + <kbd>←</kbd> <kbd>→</kbd></dt><dd>Mover la tarjeta enfocada de columna</dd>
            <dt><kbd>Alt</kbd> + <kbd>↑</kbd> <kbd>↓</kbd></dt><dd>Reordenar la tarjeta enfocada</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>K</kbd></dt><dd>Paleta de comandos (Ctrl+K)</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>A</kbd></dt><dd>Seleccionar todas las tarjetas visibles</dd>
            <dt><kbd>Esc</kbd></dt><dd>Cerrar diálogos o limpiar la selección</dd>
          </dl>
        </details>
      </footer>
    </div>
  `);
  const outlet = requireElement<HTMLElement>(shell, '[data-slot="board"]');
  return { element: shell, outlet, mountHeader: (header) => shell.prepend(header) };
}
