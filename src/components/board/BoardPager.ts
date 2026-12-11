import { html, on, render } from '../../lib/html.ts';
import { createIcon } from '../../lib/utils/icons.ts';
import type { IconName } from '../../lib/utils/icons.ts';

export interface BoardPagerProps {
  /** The horizontally scrolling board; it must have an `id` (the buttons `aria-controls` it). */
  readonly board: HTMLElement;
}

export interface BoardPagerHandle {
  readonly element: HTMLElement;
  /** Removes the scroll/resize listeners; call before the page is replaced. */
  dispose(): void;
}

/** Scroll position tolerance (px) for sub-pixel layouts. */
const EDGE_TOLERANCE = 1;

const BUTTONS: ReadonlyArray<{ action: 'pager-prev' | 'pager-next'; icon: IconName; label: string; direction: -1 | 1 }> = [
  { action: 'pager-prev', icon: 'arrow-left', label: 'Columna anterior', direction: -1 },
  { action: 'pager-next', icon: 'arrow-right', label: 'Columna siguiente', direction: 1 },
];

/** The buttons and position label, without behavior (the loading state shows them disabled). */
export function PagerControls(boardId: string): HTMLElement {
  const element = render(html`
    <div class="board-pager">
      ${BUTTONS.map(
        ({ action, label }) => html`
          <button
            type="button"
            class="board-pager-btn"
            aria-label="${label}"
            aria-controls="${boardId}"
            data-action="${action}"
          ></button>
        `,
      )}
      <span class="board-pager-status" aria-live="polite"></span>
    </div>
  `);
  for (const { action, icon } of BUTTONS) {
    element.querySelector(`[data-action="${action}"]`)?.append(createIcon(icon));
  }
  return element;
}

/**
 * Previous/next column buttons overlaid on a horizontally scrolling board. They scroll by exactly
 * one lane (the snap points follow), disable at the ends and hide entirely when nothing overflows.
 */
export function BoardPager({ board }: BoardPagerProps): BoardPagerHandle {
  const element = PagerControls(board.id);
  const buttons = new Map<string, HTMLButtonElement>();
  for (const { action } of BUTTONS) {
    const button = element.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    if (button === null) throw new Error(`BoardPager: missing ${action}`);
    buttons.set(action, button);
  }

  const status = element.querySelector<HTMLElement>('.board-pager-status');

  const prefersReducedMotion = (): boolean =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /** Distance between the start of two consecutive lanes (column width plus gap). */
  const laneWidth = (): number => {
    const [first, second] = Array.from(board.querySelectorAll<HTMLElement>('.column'));
    if (first === undefined) return board.clientWidth;
    if (second !== undefined && second.offsetLeft > first.offsetLeft) return second.offsetLeft - first.offsetLeft;
    const gap = Number.parseFloat(getComputedStyle(board).columnGap);
    return first.offsetWidth + (Number.isNaN(gap) ? 0 : gap);
  };

  const sync = (): void => {
    element.hidden = board.scrollWidth <= board.clientWidth + EDGE_TOLERANCE;
    const atStart = board.scrollLeft <= EDGE_TOLERANCE;
    const atEnd = board.scrollLeft + board.clientWidth >= board.scrollWidth - EDGE_TOLERANCE;
    const prev = buttons.get('pager-prev');
    const next = buttons.get('pager-next');
    // aria-disabled (not `disabled`) so a focused button keeps focus when it reaches an edge
    for (const [button, off] of [[prev, atStart], [next, atEnd]] as const) {
      if (off) button?.setAttribute('aria-disabled', 'true');
      else button?.removeAttribute('aria-disabled');
    }
    if (status !== null) status.textContent = describeVisible();
  };

  /** "1–2 de 4": the columns showing at least half of their width inside the board. */
  const describeVisible = (): string => {
    const columns = Array.from(board.querySelectorAll<HTMLElement>('.column'));
    const origin = columns[0]?.offsetLeft ?? 0;
    const visible = columns.flatMap((column, index) => {
      const start = column.offsetLeft - origin - board.scrollLeft;
      const overlap = Math.min(start + column.offsetWidth, board.clientWidth) - Math.max(start, 0);
      return overlap >= column.offsetWidth / 2 ? [index + 1] : [];
    });
    const first = visible[0];
    const last = visible[visible.length - 1];
    if (first === undefined || last === undefined) return '';
    return first === last ? `${first} de ${columns.length}` : `${first}–${last} de ${columns.length}`;
  };

  let frame = 0;
  let pending = false;
  const schedule = (): void => {
    if (pending) return;
    pending = true;
    frame = requestAnimationFrame(() => {
      pending = false;
      sync();
    });
  };

  const handlers: Record<string, (control: HTMLElement) => void> = {};
  for (const { action, direction } of BUTTONS) {
    handlers[action] = (control) => {
      if (control.getAttribute('aria-disabled') === 'true') return;
      const left = direction * laneWidth();
      const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
      if (typeof board.scrollBy === 'function') board.scrollBy({ left, behavior });
      else board.scrollLeft += left;
    };
  }
  const offActions = on(element, handlers);

  board.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  schedule();

  return {
    element,
    dispose() {
      offActions();
      board.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
      pending = true; // a frame already queued must not touch the page after disposal
    },
  };
}
