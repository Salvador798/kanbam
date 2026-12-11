export interface SettleOrigin {
  readonly left: number;
  readonly top: number;
}

type FrameScheduler = (callback: () => void) => void;

const MAX_FRAMES = 3;
const SETTLE_MS = 200;
/** Same curve as the `--ease-out` token; WAAPI cannot read CSS variables. */
const SETTLE_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)';

function escapeId(id: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id;
}

/**
 * FLIP after a pointer drop: once the board has re-rendered, glides the card from where the drop
 * indicator was to its final slot. Gives up silently when the card never shows up.
 */
export function settleCard(
  container: HTMLElement,
  taskId: string,
  from: SettleOrigin,
  raf: FrameScheduler = (callback) => {
    requestAnimationFrame(() => callback());
  },
): void {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const attempt = (framesLeft: number) => {
    raf(() => {
      const card = container.querySelector<HTMLElement>(
        `.task-card[data-task-id="${escapeId(taskId)}"]`,
      );
      if (!card) {
        if (framesLeft > 1) attempt(framesLeft - 1);
        return;
      }
      if (typeof card.animate !== 'function') return;

      const rect = card.getBoundingClientRect();
      const dx = from.left - rect.left;
      const dy = from.top - rect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

      card.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)`, opacity: 0.6 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: SETTLE_MS, easing: SETTLE_EASING },
      );
    });
  };
  attempt(MAX_FRAMES);
}
