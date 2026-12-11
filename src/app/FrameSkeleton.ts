import type { ViewMode } from '../services/ports.ts';
import { html, render } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';
import { ToolbarChrome } from '../components/board/Toolbar.ts';
import { ViewSwitcher } from '../components/board/ViewSwitcher.ts';
import { BoardSwitcherLoading } from '../components/management/BoardSwitcher.ts';

/** The real header chrome, inert, with the tab of the view being loaded checked; only the board name is unknown. */
function toolbarPlaceholder(view: ViewMode): HTMLElement {
  const header = ToolbarChrome({ resettable: false });
  requireElement<HTMLElement>(header, '.toolbar-brand').append(BoardSwitcherLoading());
  const views = ViewSwitcher({ getView: () => view, onSelect: () => undefined });
  requireElement<HTMLElement>(header, '[data-slot="views"]').append(views.element);
  header.setAttribute('inert', '');
  return header;
}

/**
 * App frame of every loading state, shaped like the real one so nothing jumps when the app arrives:
 * the inert toolbar for `view`, and `page` (that view's own skeleton) where its page will be.
 */
export function FrameSkeleton(view: ViewMode, page: HTMLElement): HTMLElement {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-shell">
        <div data-slot="toolbar"></div>
        <div class="app-page" data-slot="page"></div>
      </div>
    </div>
  `);
  requireElement<HTMLElement>(frame, '[data-slot="toolbar"]').replaceWith(toolbarPlaceholder(view));
  requireElement<HTMLElement>(frame, '[data-slot="page"]').append(page);
  return frame;
}
