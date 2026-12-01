import type { Chart } from './types.ts';
import { createFrame, drawWidth } from './frame.ts';
import type { FrameView } from './frame.ts';

export interface ChartOptions {
  readonly title: string;
  readonly caption: string;
  readonly modifier: string;
}

/** Wires a data -> FrameView builder to a frame. Returning null from `build` renders the empty state. */
export function makeChart<T>(options: ChartOptions, build: (data: T, width: number) => FrameView | null): Chart<T> {
  const frame = createFrame(options);
  let current: T | null = null;
  let drawn = 0;
  const draw = (): void => {
    drawn = drawWidth(frame);
    frame.render(current === null ? null : build(current, drawn));
    // first paint may happen before layout (fallback width); redraw once at the real width so the viewBox matches
    const real = frame.availableWidth();
    if (current !== null && real > 0 && Math.abs(Math.max(real, 320) - drawn) > 1) {
      drawn = Math.max(real, 320);
      frame.render(build(current, drawn));
    }
  };
  draw();
  return {
    element: frame.element,
    update(data) {
      current = data;
      draw();
    },
    resize() {
      if (current !== null) draw();
    },
  };
}
