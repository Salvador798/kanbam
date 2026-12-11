import { shapeFromColumns, titleSizeOf } from '../../lib/board-shape.ts';
import type { BoardShape, CardShape, LabelCount, TitleLines } from '../../lib/board-shape.ts';

/** Lines the card title takes, from layout: 1 when there is no layout to measure (e.g. hidden). */
export function measureTitleLines(card: HTMLElement): TitleLines {
  const title = card.querySelector<HTMLElement>('.task-open') ?? card.querySelector<HTMLElement>('.task-title');
  if (title === null) return 1;
  const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
  const height = title.getBoundingClientRect().height;
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || height <= 0) return 1;
  return height / lineHeight > 1.5 ? 2 : 1;
}

const has = (card: HTMLElement, selector: string): boolean => card.querySelector(selector) !== null;

/** What a rendered card shows, as flags: which parts of its anatomy are filled. */
function readCard(card: HTMLElement, titleLines: (card: HTMLElement) => TitleLines): CardShape {
  const title = card.querySelector('.task-open')?.textContent ?? '';
  const chips = Math.min(card.querySelectorAll('.task-tag').length, 2);
  return {
    lines: titleLines(card),
    size: titleSizeOf(title),
    labels: chips as LabelCount,
    due: has(card, '.task-due'),
    subtasks: has(card, '.subtask-progress'),
    description: has(card, '.task-has-desc'),
    blocked: has(card, '.task-blocked'),
  };
}

/** Reads the rendered `.board` into a shape: each lane's title and, per card, what it shows. */
export function readBoardShape(
  board: ParentNode,
  titleLines: (card: HTMLElement) => TitleLines = measureTitleLines,
): BoardShape {
  const lanes = Array.from(board.querySelectorAll<HTMLElement>('.column'));
  return shapeFromColumns(
    lanes.map((lane) => ({
      title: lane.querySelector('.column-title')?.textContent ?? '',
      cards: Array.from(lane.querySelectorAll<HTMLElement>('.task-card'), (card) => readCard(card, titleLines)),
    })),
  );
}
