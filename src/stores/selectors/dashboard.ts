import { getDueDateEvaluation } from '../../domain/index.ts';
import type { Board, Priority, Task } from '../../domain/index.ts';

export interface ColumnShare {
  readonly columnName: string;
  readonly count: number;
  readonly isDone: boolean;
}

export interface BoardSummary {
  readonly id: string;
  readonly name: string;
  readonly totalCards: number;
  readonly overdueCards: number;
  readonly doneCards: number;
  /** Live cards per column, in column order. */
  readonly columns: readonly ColumnShare[];
  /** Share of live cards sitting in a done column, rounded; 0 for an empty board. */
  readonly completionPercent: number;
  /** Columns holding more cards than their WIP limit. */
  readonly wipOverLimit: number;
}

export interface DueSoonItem {
  readonly taskId: string;
  readonly title: string;
  readonly boardId: string;
  readonly boardName: string;
  /** `YYYY-MM-DD`. */
  readonly dueDate: string;
  readonly priority: Priority;
}

export interface DueSoonGroups {
  readonly today: readonly DueSoonItem[];
  readonly tomorrow: readonly DueSoonItem[];
  /** From the day after tomorrow through the end of the look-ahead window. */
  readonly thisWeek: readonly DueSoonItem[];
}

export interface DashboardStatus {
  readonly overdue: number;
  readonly dueThisWeek: number;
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
    const columns = board.columns.map((column) => ({
      columnName: column.title,
      count: live.filter((task) => task.columnId === column.id).length,
      isDone: column.isDone,
    }));
    const wipOverLimit = board.columns.filter(
      (column) => column.wipLimit !== null && live.filter((task) => task.columnId === column.id).length > column.wipLimit,
    ).length;
    return {
      id: board.id,
      name: board.name,
      columns,
      completionPercent: live.length === 0 ? 0 : Math.round(((live.length - open.length) / live.length) * 100),
      wipOverLimit,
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
        priority: task.priority,
      });
    }
  }
  items.sort(byDueDate);
  return items.slice(0, limit);
}

function byDueDate(a: DueSoonItem, b: DueSoonItem): number {
  return (
    a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title) || a.boardName.localeCompare(b.boardName)
  );
}

/** Open cards past their due date across active boards, the oldest first. */
export function overdueItems(boards: readonly Board[], referenceDate: Date): readonly DueSoonItem[] {
  const items: DueSoonItem[] = [];
  for (const board of activeBoards(boards)) {
    for (const task of openTasks(board)) {
      if (task.dueDate === null) continue;
      if (getDueDateEvaluation(task.dueDate, referenceDate).status !== 'overdue') continue;
      items.push({
        taskId: task.id,
        title: task.title,
        boardId: board.id,
        boardName: board.name,
        dueDate: task.dueDate,
        priority: task.priority,
      });
    }
  }
  return items.sort(byDueDate);
}

/** Upcoming cards (today through `days` ahead) grouped relative to `referenceDate`. */
export function dueSoonGroups(
  boards: readonly Board[],
  referenceDate: Date,
  days = DEFAULT_DAYS,
): DueSoonGroups {
  const upcoming = dueSoon(boards, referenceDate, { days, limit: Number.POSITIVE_INFINITY });
  const remaining = (item: DueSoonItem): number | null =>
    getDueDateEvaluation(item.dueDate, referenceDate).daysRemaining;
  return {
    today: upcoming.filter((item) => remaining(item) === 0),
    tomorrow: upcoming.filter((item) => remaining(item) === 1),
    thisWeek: upcoming.filter((item) => (remaining(item) ?? 0) >= 2),
  };
}

/** Counts behind the dashboard's status sentence. */
export function dashboardStatus(boards: readonly Board[], referenceDate: Date, days = DEFAULT_DAYS): DashboardStatus {
  return {
    overdue: overdueItems(boards, referenceDate).length,
    dueThisWeek: dueSoon(boards, referenceDate, { days, limit: Number.POSITIVE_INFINITY }).length,
  };
}
