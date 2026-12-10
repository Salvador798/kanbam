import { getDueDateEvaluation } from '../../domain/index.ts';
import type { Board, Task } from '../../domain/index.ts';

export interface BoardSummary {
  readonly id: string;
  readonly name: string;
  readonly totalCards: number;
  readonly overdueCards: number;
  readonly doneCards: number;
}

export interface DueSoonItem {
  readonly taskId: string;
  readonly title: string;
  readonly boardId: string;
  readonly boardName: string;
  /** `YYYY-MM-DD`. */
  readonly dueDate: string;
}

export interface DueSoonOptions {
  /** Look-ahead window in days, today included. */
  readonly days?: number;
  readonly limit?: number;
}

const DEFAULT_DAYS = 7;
const DEFAULT_LIMIT = 10;

const activeBoards = (boards: readonly Board[]): readonly Board[] =>
  boards.filter((board) => board.archivedAt === null);

/** Open cards: neither archived nor sitting in a done column. */
function openTasks(board: Board): readonly Task[] {
  const doneColumns = new Set(board.columns.filter((column) => column.isDone).map((column) => column.id));
  return board.tasks.filter((task) => task.archivedAt === null && !doneColumns.has(task.columnId));
}

/** Card counters of every non-archived board, in the given order. */
export function boardSummaries(boards: readonly Board[], referenceDate: Date): readonly BoardSummary[] {
  return activeBoards(boards).map((board) => {
    const live = board.tasks.filter((task) => task.archivedAt === null);
    const open = openTasks(board);
    return {
      id: board.id,
      name: board.name,
      totalCards: live.length,
      overdueCards: open.filter((task) => getDueDateEvaluation(task.dueDate, referenceDate).status === 'overdue')
        .length,
      doneCards: live.length - open.length,
    };
  });
}

/** Open cards due from today through the next `days` days across boards, soonest first. */
export function dueSoon(
  boards: readonly Board[],
  referenceDate: Date,
  { days = DEFAULT_DAYS, limit = DEFAULT_LIMIT }: DueSoonOptions = {},
): readonly DueSoonItem[] {
  const items: DueSoonItem[] = [];
  for (const board of activeBoards(boards)) {
    for (const task of openTasks(board)) {
      if (task.dueDate === null) continue;
      const remaining = getDueDateEvaluation(task.dueDate, referenceDate).daysRemaining;
      if (remaining === null || remaining < 0 || remaining > days) continue;
      items.push({
        taskId: task.id,
        title: task.title,
        boardId: board.id,
        boardName: board.name,
        dueDate: task.dueDate,
      });
    }
  }
  items.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title) || a.boardName.localeCompare(b.boardName),
  );
  return items.slice(0, limit);
}
