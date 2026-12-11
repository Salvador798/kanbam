import type { ViewMode } from '../services/ports.ts';
import type { BoardShape } from '../lib/board-shape.ts';
import { listRowCount } from '../lib/board-shape.ts';
import { BoardSkeleton } from '../components/board/BoardSkeleton.ts';
import { CalendarSkeleton } from '../components/calendar/CalendarSkeleton.ts';
import { MetricsSkeleton } from '../components/charts/MetricsSkeleton.ts';
import { ListSkeleton } from '../components/list/ListSkeleton.ts';
import { FrameSkeleton } from './FrameSkeleton.ts';

/** `shape` is the last board the visitor saw, when there is one (see `lib/board-shape`). */
type PageSkeleton = (shape: BoardShape | null) => HTMLElement;

/** Each view's own loading page. Typed over every `ViewMode`: a view without a skeleton does not compile. */
const PAGE_SKELETONS: Readonly<Record<ViewMode, PageSkeleton>> = {
  board: (shape) => BoardSkeleton(shape ?? undefined),
  list: (shape) => ListSkeleton(listRowCount(shape)),
  calendar: () => CalendarSkeleton(),
  metrics: () => MetricsSkeleton(),
};

/** The whole loading screen of `view`: the app frame around that view's skeleton. */
export function skeletonFor(view: ViewMode, shape: BoardShape | null): HTMLElement {
  return FrameSkeleton(view, PAGE_SKELETONS[view](shape));
}
