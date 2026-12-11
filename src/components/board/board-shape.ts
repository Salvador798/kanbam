import { shapeFromColumns } from '../../lib/board-shape.ts';
import type { BoardShape, TitleLines } from '../../lib/board-shape.ts';

/** Lines the card title takes, from layout: 1 when there is no layout to measure (e.g. hidden). */
export function measureTitleLines(card: HTMLElement): TitleLines {
  const title = card.querySelector<HTMLElement>('.task-open') ?? card.querySelector<HTMLElement>('.task-title');
  if (title === null) return 1;
  const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
  const height = title.getBoundingClientRect().height;
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || height <= 0) return 1;
  return height / lineHeight > 1.5 ? 2 : 1;
}

/** Reads the rendered `.board` into a shape: cards per lane and the title lines of each card. */
export function readBoardShape(
  board: ParentNode,
  titleLines: (card: HTMLElement) => TitleLines = measureTitleLines,
): BoardShape {
  const lanes = Array.from(board.querySelectorAll<HTMLElement>('.column'));
  return shapeFromColumns(
    lanes.map((lane) => Array.from(lane.querySelectorAll<HTMLElement>('.task-card'), (card) => titleLines(card))),
  );
}
