import { getDueDateEvaluation, getSubtaskProgress } from '../../domain/index.ts';
import type {
  Board,
  DueDateStatus,
  Label,
  Priority,
  SubtaskProgress,
  Task,
} from '../../domain/index.ts';
import { effectiveFilters, filterTasks } from './filters.ts';
import type { BoardFilters } from './filters.ts';
import type { SortSpec } from '../../services/ports.ts';

/** A visible, non-archived task with the fields the list view needs already derived. */
export interface TaskRow {
  readonly task: Task;
  readonly columnTitle: string;
  readonly columnIndex: number;
  readonly labels: readonly Label[];
  readonly dueStatus: DueDateStatus;
  readonly subtaskProgress: SubtaskProgress;
  readonly blocked: boolean;
  readonly commentCount: number;
}

/** Visible tasks of the board (column order, then card order inside each column). */
function visibleTasks(board: Board, filters: BoardFilters, referenceDate: Date): readonly Task[] {
  const active = board.tasks.filter((task) => task.archivedAt === null);
  return filterTasks(active, effectiveFilters(board, filters), referenceDate);
}

export function listRows(
  board: Board,
  filters: BoardFilters,
  referenceDate: Date,
): readonly TaskRow[] {
  const labelsById = new Map(board.labels.map((label) => [label.id, label]));
  const rows: TaskRow[] = [];
  board.columns.forEach((column, columnIndex) => {
    const inColumn = visibleTasks(board, filters, referenceDate)
      .filter((task) => task.columnId === column.id)
      .sort((a, b) => a.order - b.order);
    for (const task of inColumn) {
      rows.push({
        task,
        columnTitle: column.title,
        columnIndex,
        labels: task.labelIds.flatMap((id) => {
          const label = labelsById.get(id);
          return label === undefined ? [] : [label];
        }),
        dueStatus: getDueDateEvaluation(task.dueDate, referenceDate).status,
        subtaskProgress: getSubtaskProgress(task.subtasks),
        blocked: task.blocked !== null,
        commentCount: task.comments.length,
      });
    }
  });
  return rows;
}

const PRIORITY_RANK: Readonly<Record<Priority, number>> = { low: 0, medium: 1, high: 2 };
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

function compareNullable<T>(a: T | null, b: T | null, compare: (x: T, y: T) => number, sign: number): number {
  if (a === null || b === null) {
    if (a === b) return 0;
    return a === null ? 1 : -1; // nulls last, whatever the direction
  }
  return compare(a, b) * sign;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Stable sort (ties keep their input order). Nulls in due date / estimate always go last. */
export function sortRows(rows: readonly TaskRow[], sort: SortSpec): readonly TaskRow[] {
  const sign = sort.direction === 'asc' ? 1 : -1;
  const compare = (a: TaskRow, b: TaskRow): number => {
    switch (sort.key) {
      case 'title':
        return collator.compare(a.task.title, b.task.title) * sign;
      case 'column':
        return (a.columnIndex - b.columnIndex) * sign;
      case 'priority':
        return (PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority]) * sign;
      case 'dueDate':
        return compareNullable(a.task.dueDate, b.task.dueDate, compareText, sign);
      case 'updatedAt':
        return compareText(a.task.updatedAt, b.task.updatedAt) * sign;
      case 'estimate':
        return compareNullable(a.task.estimate, b.task.estimate, (x, y) => x - y, sign);
    }
  };
  return [...rows].sort(compare);
}

// ---- calendar -----------------------------------------------------------------------------

export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly inMonth: boolean;
}

export interface DateRange {
  /** Inclusive `YYYY-MM-DD` bounds. */
  readonly from: string;
  readonly to: string;
}

const DAY_MS = 86_400_000;

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * 6 weeks x 7 days covering `month` (1-12). `weekStartsOn`: 0 = Sunday ... 6 = Saturday.
 * Pure date arithmetic in UTC; no clock involved.
 */
export function monthGrid(
  year: number,
  month: number,
  weekStartsOn: number = 1,
): readonly (readonly CalendarDay[])[] {
  const first = Date.UTC(year, month - 1, 1);
  const firstWeekday = new Date(first).getUTCDay();
  const offset = (firstWeekday - weekStartsOn + 7) % 7;
  const start = first - offset * DAY_MS;
  const monthKey = toIso(first).slice(0, 7);
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const date = toIso(start + (week * 7 + day) * DAY_MS);
      return { date, inMonth: date.startsWith(monthKey) };
    }),
  );
}

/** Visible tasks grouped by due date, only dates inside `range` (inclusive). */
export function tasksByDueDate(
  board: Board,
  filters: BoardFilters,
  range: DateRange,
  referenceDate: Date,
): ReadonlyMap<string, readonly Task[]> {
  const grouped = new Map<string, Task[]>();
  for (const task of visibleTasks(board, filters, referenceDate)) {
    const due = task.dueDate;
    if (due === null || due < range.from || due > range.to) continue;
    const list = grouped.get(due);
    if (list === undefined) grouped.set(due, [task]);
    else list.push(task);
  }
  return grouped;
}

/** Visible, non-archived tasks that have no due date (not shown in the calendar grid). */
export function undatedCount(board: Board, filters: BoardFilters, referenceDate: Date): number {
  return visibleTasks(board, filters, referenceDate).filter((task) => task.dueDate === null).length;
}
