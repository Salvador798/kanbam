/**
 * Scroll affordance for regions with a hidden scrollbar: `data-scroll-top` is present while there
 * is content above the viewport and `data-scroll-bottom` while there is content below. CSS turns
 * the attributes into soft fade edges.
 */

export interface ScrollMetrics {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

export interface ScrollEdges {
  readonly top: boolean;
  readonly bottom: boolean;
}

/** Sub-pixel scroll positions must not leave a permanent edge. */
const TOLERANCE_PX = 1;

export function measureScrollEdges({ scrollTop, scrollHeight, clientHeight }: ScrollMetrics): ScrollEdges {
  return {
    top: scrollTop > TOLERANCE_PX,
    bottom: scrollHeight - clientHeight - scrollTop > TOLERANCE_PX,
  };
}

/** Keeps the attributes in sync with scrolling, resizing and content changes. Returns a disposer. */
export function watchScrollEdges(element: HTMLElement): () => void {
  const update = (): void => {
    const edges = measureScrollEdges(element);
    element.toggleAttribute('data-scroll-top', edges.top);
    element.toggleAttribute('data-scroll-bottom', edges.bottom);
  };

  element.addEventListener('scroll', update, { passive: true });
  // size changes (dialog becoming visible, viewport resize) and content changes both move the edges
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  resize?.observe(element);
  const mutation = typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
  mutation?.observe(element, { childList: true, subtree: true, characterData: true });
  update();

  return () => {
    element.removeEventListener('scroll', update);
    resize?.disconnect();
    mutation?.disconnect();
  };
}
