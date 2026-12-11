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

/**
 * Previous/next column buttons overlaid on a horizontally scrolling board. They scroll by exactly
 * one lane (the snap points follow), disable at the ends and hide entirely when nothing overflows.
 */
export function BoardPager({ board }: BoardPagerProps): BoardPagerHandle {
  const element = render(html`
    <div class="board-pager" hidden>
      ${BUTTONS.map(
        ({ action, label }) => html`
          <button
            type="button"
            class="board-pager-btn"
            aria-label="${label}"
            aria-controls="${board.id}"
            data-action="${action}"
          ></button>
        `,
      )}
    </div>
  `);
  const buttons = new Map<string, HTMLButtonElement>();
  for (const { action, icon } of BUTTONS) {
    const button = element.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
    if (button === null) throw new Error(`BoardPager: missing ${action}`);
    button.append(createIcon(icon));
    buttons.set(action, button);
  }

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
    if (prev !== undefined) prev.disabled = atStart;
    if (next !== undefined) next.disabled = atEnd;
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
    handlers[action] = () => {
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
