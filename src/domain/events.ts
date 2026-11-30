// Event log contract (see docs/fase5-diseno.md §2).
import type { Board, Ctx, Task } from './model.ts';

export type EventOrigin = 'user' | 'undo' | 'redo' | 'migration' | 'import';

interface Base {
  readonly id: string;
  readonly boardId: string;
  readonly at: string;
  readonly origin: EventOrigin;
}

export type BoardEvent = Base &
  (
    | { readonly type: 'board.created' | 'board.archived' | 'board.restored' | 'board.deleted' }
    | { readonly type: 'board.renamed'; readonly from: string; readonly to: string }
    | {
        readonly type: 'column.added' | 'column.removed';
        readonly columnId: string;
        readonly title: string;
      }
    | {
        readonly type: 'column.renamed';
        readonly columnId: string;
        readonly from: string;
        readonly to: string;
      }
    | { readonly type: 'column.doneChanged'; readonly from: string; readonly to: string }
    | {
        readonly type: 'task.created' | 'task.deleted';
        readonly taskId: string;
        readonly columnId: string;
        readonly title: string;
      }
    | {
        readonly type: 'task.moved';
        readonly taskId: string;
        readonly from: string;
        readonly to: string;
      }
    | {
        readonly type: 'task.updated';
        readonly taskId: string;
        readonly fields: readonly string[];
      }
    | { readonly type: 'task.blocked'; readonly taskId: string; readonly reason: string }
    | { readonly type: 'task.unblocked'; readonly taskId: string }
    | {
        readonly type: 'task.archived' | 'task.restored';
        readonly taskId: string;
        readonly columnId: string;
      }
    | {
        readonly type: 'task.commented' | 'task.commentEdited' | 'task.commentDeleted';
        readonly taskId: string;
        readonly commentId: string;
      }
  );

interface Meta {
  readonly ctx: Ctx;
  readonly origin: EventOrigin;
}

/** Distributive helper so callers can omit the shared base fields. */
type EventBody = BoardEvent extends infer E
  ? E extends BoardEvent
    ? Omit<E, keyof Base>
    : never
  : never;

type Emit = (body: EventBody) => void;

/** Fields of a task whose change is reported as `task.updated` (names are the `fields` values). */
const TRACKED_FIELDS = [
  'title',
  'description',
  'priority',
  'dueDate',
  'startDate',
  'estimate',
] as const;

function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function changedFields(before: Task, after: Task, labelIds: ReadonlySet<string>): string[] {
  const fields: string[] = TRACKED_FIELDS.filter((field) => before[field] !== after[field]);
  // Label CRUD is not logged: ignore ids of labels that no longer exist on the board.
  const surviving = (task: Task): string[] => task.labelIds.filter((id) => labelIds.has(id));
  if (!sameList(surviving(before), surviving(after))) {
    fields.push('labelIds');
  }
  if (!sameJson(before.subtasks, after.subtasks)) {
    fields.push('subtasks');
  }
  return fields;
}

function diffColumns(before: Board, after: Board, emit: Emit): void {
  const beforeById = new Map(before.columns.map((column) => [column.id, column]));
  const afterIds = new Set(after.columns.map((column) => column.id));

  for (const column of after.columns) {
    const previous = beforeById.get(column.id);
    if (previous === undefined) {
      emit({ type: 'column.added', columnId: column.id, title: column.title });
    } else if (previous.title !== column.title) {
      emit({ type: 'column.renamed', columnId: column.id, from: previous.title, to: column.title });
    }
  }
  for (const column of before.columns) {
    if (!afterIds.has(column.id)) {
      emit({ type: 'column.removed', columnId: column.id, title: column.title });
    }
  }

  const beforeDone = before.columns.find((column) => column.isDone)?.id;
  const afterDone = after.columns.find((column) => column.isDone)?.id;
  if (beforeDone !== undefined && afterDone !== undefined && beforeDone !== afterDone) {
    emit({ type: 'column.doneChanged', from: beforeDone, to: afterDone });
  }
}

function diffComments(before: Task, after: Task, emit: Emit): void {
  const beforeById = new Map(before.comments.map((comment) => [comment.id, comment]));
  const afterIds = new Set(after.comments.map((comment) => comment.id));
  for (const comment of after.comments) {
    const previous = beforeById.get(comment.id);
    if (previous === undefined) {
      emit({ type: 'task.commented', taskId: after.id, commentId: comment.id });
    } else if (previous.body !== comment.body) {
      emit({ type: 'task.commentEdited', taskId: after.id, commentId: comment.id });
    }
  }
  for (const comment of before.comments) {
    if (!afterIds.has(comment.id)) {
      emit({ type: 'task.commentDeleted', taskId: after.id, commentId: comment.id });
    }
  }
}

function diffTask(before: Task, after: Task, labelIds: ReadonlySet<string>, emit: Emit): void {
  const wasArchived = before.archivedAt !== null;
  const isArchived = after.archivedAt !== null;

  if (!wasArchived && isArchived) {
    emit({ type: 'task.archived', taskId: after.id, columnId: after.columnId });
  } else if (wasArchived && !isArchived) {
    emit({ type: 'task.restored', taskId: after.id, columnId: after.columnId });
  } else if (before.columnId !== after.columnId) {
    emit({ type: 'task.moved', taskId: after.id, from: before.columnId, to: after.columnId });
  }

  const fields = changedFields(before, after, labelIds);
  if (fields.length > 0) {
    emit({ type: 'task.updated', taskId: after.id, fields });
  }

  if (after.blocked !== null && before.blocked?.reason !== after.blocked.reason) {
    emit({ type: 'task.blocked', taskId: after.id, reason: after.blocked.reason });
  } else if (after.blocked === null && before.blocked !== null) {
    emit({ type: 'task.unblocked', taskId: after.id });
  }

  diffComments(before, after, emit);
}

function diffTasks(before: Board, after: Board, emit: Emit): void {
  const beforeById = new Map(before.tasks.map((task) => [task.id, task]));
  const afterIds = new Set(after.tasks.map((task) => task.id));
  const labelIds = new Set(after.labels.map((label) => label.id));

  for (const task of after.tasks) {
    const previous = beforeById.get(task.id);
    if (previous === undefined) {
      emit({ type: 'task.created', taskId: task.id, columnId: task.columnId, title: task.title });
    } else {
      diffTask(previous, task, labelIds, emit);
    }
  }
  for (const task of before.tasks) {
    if (!afterIds.has(task.id)) {
      emit({ type: 'task.deleted', taskId: task.id, columnId: task.columnId, title: task.title });
    }
  }
}

function diffBoardLevel(before: Board, after: Board, emit: Emit): void {
  if (before.name !== after.name) {
    emit({ type: 'board.renamed', from: before.name, to: after.name });
  }
  if (before.archivedAt === null && after.archivedAt !== null) {
    emit({ type: 'board.archived' });
  } else if (before.archivedAt !== null && after.archivedAt === null) {
    emit({ type: 'board.restored' });
  }
}

/**
 * Pure diff between two board snapshots (one event per change kind).
 * Not logged: in-column reorder, column reorder, WIP limit edits, label CRUD.
 * `before === null` means creation, `after === null` means deletion.
 */
export function diffBoard(
  before: Board | null,
  after: Board | null,
  meta: Meta,
): readonly BoardEvent[] {
  const boardId = (before ?? after)?.id;
  if (boardId === undefined) {
    return [];
  }
  const events: BoardEvent[] = [];
  const emit: Emit = (body) => {
    events.push({
      id: meta.ctx.newId(),
      boardId,
      at: meta.ctx.now,
      origin: meta.origin,
      ...body,
    } as BoardEvent);
  };

  if (before === null && after !== null) {
    emit({ type: 'board.created' });
    for (const task of after.tasks) {
      emit({ type: 'task.created', taskId: task.id, columnId: task.columnId, title: task.title });
    }
  } else if (before !== null && after === null) {
    emit({ type: 'board.deleted' });
  } else if (before !== null && after !== null) {
    diffBoardLevel(before, after, emit);
    diffColumns(before, after, emit);
    diffTasks(before, after, emit);
  }
  return events;
}
