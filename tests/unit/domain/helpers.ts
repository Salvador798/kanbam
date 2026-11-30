import { createTask } from '../../../src/domain/index.ts';
import type { Board, Ctx, CreateTaskInput, DomainError, Result } from '../../../src/domain/index.ts';
import { ctx, emptyBoard, unwrapOk } from '../../support/v3.ts';

export { ctx, emptyBoard, unwrapOk };

export function unwrapErr<T>(result: Result<T, DomainError>): DomainError {
  if (result.ok) {
    throw new Error(`Expected error result, got ok: ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

/** Adds a task to `board` (default column `todo`) and returns the board plus the new task id. */
export function withTask(
  board: Board,
  input: Partial<CreateTaskInput> & { readonly title: string },
  context: Ctx = ctx(),
): { readonly board: Board; readonly id: string } {
  const next = unwrapOk(createTask(board, { columnId: 'todo', ...input }, context));
  const created = next.tasks[next.tasks.length - 1];
  if (created === undefined) {
    throw new Error('task was not created');
  }
  return { board: next, id: created.id };
}

/** Asserts the structural invariants every reachable board must satisfy. */
export function invariantViolations(board: Board): string[] {
  const problems: string[] = [];
  const columnIds = board.columns.map((c) => c.id);
  if (board.columns.length < 1 || board.columns.length > 20) problems.push('column count');
  if (board.columns.filter((c) => c.isDone).length !== 1) problems.push('exactly one done column');
  if (new Set(columnIds).size !== columnIds.length) problems.push('duplicate column ids');
  const labelIds = board.labels.map((l) => l.id);
  if (new Set(labelIds).size !== labelIds.length) problems.push('duplicate label ids');
  const names = board.labels.map((l) => l.name.toLowerCase());
  if (new Set(names).size !== names.length) problems.push('duplicate label names');
  const taskIds = board.tasks.map((t) => t.id);
  if (new Set(taskIds).size !== taskIds.length) problems.push('duplicate task ids');
  if (columnIds.some((id) => id.length === 0)) problems.push('empty column id');

  const known = new Set(labelIds);
  for (const task of board.tasks) {
    if (task.labelIds.some((id) => !known.has(id))) problems.push(`dangling label on ${task.id}`);
  }
  for (const template of board.templates) {
    if (template.labelIds.some((id) => !known.has(id))) problems.push(`dangling label on ${template.id}`);
  }
  for (const column of board.columns) {
    const orders = board.tasks
      .filter((t) => t.archivedAt === null && t.columnId === column.id)
      .map((t) => t.order)
      .sort((a, b) => a - b);
    if (!orders.every((order, index) => order === index)) problems.push(`order in ${column.id}`);
  }
  const active = board.tasks.filter((t) => t.archivedAt === null);
  if (active.some((t) => !columnIds.includes(t.columnId))) problems.push('active task in missing column');
  return problems;
}
