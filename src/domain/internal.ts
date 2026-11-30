// Shared helpers for domain operations (not part of the public barrel).
import type { Board, Ctx, DomainError, DomainErrorCode, Result, Task } from './model.ts';

const MAX_ID_ATTEMPTS = 1000;

export function domainFail(
  code: DomainErrorCode,
  message: string,
  field?: string,
): Result<never, DomainError> {
  return {
    ok: false,
    error: field === undefined ? { code, message } : { code, message, field },
  };
}

/** Returns a new board with `rev + 1` and `updatedAt = ctx.now` applied on top of `changes`. */
export function commit(board: Board, changes: Partial<Board>, ctx: Ctx): Result<Board, DomainError> {
  return {
    ok: true,
    value: { ...board, ...changes, rev: board.rev + 1, updatedAt: ctx.now },
  };
}

/** Draws ids from `ctx` until one is not in `taken`; null if the source keeps colliding. */
export function freshId(ctx: Ctx, taken: ReadonlySet<string>): string | null {
  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
    const candidate = ctx.newId();
    if (candidate.length > 0 && !taken.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function idCollision(): Result<never, DomainError> {
  return domainFail('DUPLICATE_ID', 'No se pudo generar un identificador único.');
}

/** Uses the provided id when valid and unused, otherwise draws one from `ctx`. */
export function pickId(
  preferred: string | undefined,
  ctx: Ctx,
  taken: ReadonlySet<string>,
): string | null {
  const trimmed = preferred?.trim();
  if (trimmed !== undefined && trimmed.length > 0 && !taken.has(trimmed)) {
    return trimmed;
  }
  return freshId(ctx, taken);
}

export function isActive(task: Task): boolean {
  return task.archivedAt === null;
}

/** Active tasks of a column sorted by `order`. */
export function activeInColumn(tasks: readonly Task[], columnId: string): Task[] {
  return tasks.filter((task) => isActive(task) && task.columnId === columnId).sort(byOrder);
}

export function byOrder(a: Task, b: Task): number {
  return a.order - b.order;
}

/**
 * Makes `order` contiguous (0..n-1) per column among active tasks, preserving the
 * relative order. Archived tasks and the array position of tasks are untouched.
 */
export function renumber(tasks: readonly Task[]): Task[] {
  const positions = new Map<string, number>();
  const sorted = tasks.filter(isActive).sort(byOrder);
  const next = new Map<string, number>();
  for (const task of sorted) {
    const index = positions.get(task.columnId) ?? 0;
    next.set(task.id, index);
    positions.set(task.columnId, index + 1);
  }
  return tasks.map((task) => {
    const order = next.get(task.id);
    return order === undefined || order === task.order ? task : { ...task, order };
  });
}

export function findTask(board: Board, taskId: string): Task | undefined {
  return board.tasks.find((task) => task.id === taskId);
}

export function taskNotFound(): Result<never, DomainError> {
  return domainFail('TASK_NOT_FOUND', 'No se encontró la tarea solicitada.');
}

export function taskArchived(): Result<never, DomainError> {
  return domainFail('TASK_ARCHIVED', 'La tarea está archivada; restáurala para modificarla.');
}

export function replaceTask(tasks: readonly Task[], updated: Task): Task[] {
  return tasks.map((task) => (task.id === updated.id ? updated : task));
}
