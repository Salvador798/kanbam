import { activeInColumn, commit, domainFail, freshId, idCollision } from './internal.ts';
import { MAX_COLUMNS, MIN_COLUMNS } from './model.ts';
import type { Board, Column, ColumnId, Ctx, DomainError, Result, Task } from './model.ts';
import { validateColumnTitle, validateWipLimit } from './validation.ts';

type BoardResult = Result<Board, DomainError>;

export interface AddColumnInput {
  readonly title: string;
  readonly wipLimit?: number | null;
  /** Insert position in `board.columns`; defaults to the end. */
  readonly index?: number;
}

function columnNotFound(): Result<never, DomainError> {
  return domainFail('COLUMN_NOT_FOUND', 'No se encontró la columna solicitada.', 'columnId');
}

function findColumn(board: Board, columnId: ColumnId): Column | undefined {
  return board.columns.find((column) => column.id === columnId);
}

function replaceColumn(board: Board, updated: Column): Column[] {
  return board.columns.map((column) => (column.id === updated.id ? updated : column));
}

function invalidPosition(): Result<never, DomainError> {
  return domainFail(
    'INVALID_POSITION',
    'La posición de destino está fuera de los límites permitidos.',
    'index',
  );
}

export function addColumn(board: Board, input: AddColumnInput, ctx: Ctx): BoardResult {
  if (board.columns.length >= MAX_COLUMNS) {
    return domainFail(
      'TOO_MANY_COLUMNS',
      `Un tablero puede tener como máximo ${MAX_COLUMNS} columnas.`,
    );
  }
  const title = validateColumnTitle(input.title);
  if (!title.ok) return title;
  const wipLimit = validateWipLimit(input.wipLimit ?? null);
  if (!wipLimit.ok) return wipLimit;

  const index = input.index ?? board.columns.length;
  if (!Number.isInteger(index) || index < 0 || index > board.columns.length) {
    return invalidPosition();
  }

  const id = freshId(ctx, new Set(board.columns.map((column) => column.id)));
  if (id === null) return idCollision();

  const column: Column = { id, title: title.value, wipLimit: wipLimit.value, isDone: false };
  const columns = [...board.columns.slice(0, index), column, ...board.columns.slice(index)];
  return commit(board, { columns }, ctx);
}

export function renameColumn(board: Board, columnId: ColumnId, title: string, ctx: Ctx): BoardResult {
  const column = findColumn(board, columnId);
  if (column === undefined) return columnNotFound();
  const validated = validateColumnTitle(title);
  if (!validated.ok) return validated;
  return commit(board, { columns: replaceColumn(board, { ...column, title: validated.value }) }, ctx);
}

export function moveColumn(board: Board, columnId: ColumnId, toIndex: number, ctx: Ctx): BoardResult {
  const column = findColumn(board, columnId);
  if (column === undefined) return columnNotFound();
  if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= board.columns.length) {
    return invalidPosition();
  }
  const rest = board.columns.filter((col) => col.id !== columnId);
  const columns = [...rest.slice(0, toIndex), column, ...rest.slice(toIndex)];
  return commit(board, { columns }, ctx);
}

export function setColumnWipLimit(
  board: Board,
  columnId: ColumnId,
  wipLimit: number | null,
  ctx: Ctx,
): BoardResult {
  const column = findColumn(board, columnId);
  if (column === undefined) return columnNotFound();
  const validated = validateWipLimit(wipLimit);
  if (!validated.ok) return validated;
  return commit(board, { columns: replaceColumn(board, { ...column, wipLimit: validated.value }) }, ctx);
}

export function setDoneColumn(board: Board, columnId: ColumnId, ctx: Ctx): BoardResult {
  if (findColumn(board, columnId) === undefined) return columnNotFound();
  const columns = board.columns.map((column) => ({ ...column, isDone: column.id === columnId }));
  return commit(board, { columns }, ctx);
}

/**
 * Removes a column. Non-archived tasks must be relocated through `moveTasksTo`
 * (appended in their current order). Archived tasks keep their `columnId`; if it
 * no longer exists, `restoreTask` falls back to the first column.
 */
export function removeColumn(
  board: Board,
  columnId: ColumnId,
  ctx: Ctx,
  options: { readonly moveTasksTo?: ColumnId } = {},
): BoardResult {
  const column = findColumn(board, columnId);
  if (column === undefined) return columnNotFound();
  if (column.isDone) {
    return domainFail(
      'CANNOT_REMOVE_DONE_COLUMN',
      'No se puede eliminar la columna de completado; elige otra como completado primero.',
      'columnId',
    );
  }
  if (board.columns.length <= MIN_COLUMNS) {
    return domainFail('LAST_COLUMN', 'El tablero debe conservar al menos una columna.', 'columnId');
  }

  const columns = board.columns.filter((col) => col.id !== columnId);
  const leaving = activeInColumn(board.tasks, columnId);
  if (leaving.length === 0) {
    return commit(board, { columns }, ctx);
  }

  const { moveTasksTo } = options;
  if (moveTasksTo === undefined) {
    return domainFail(
      'COLUMN_NOT_EMPTY',
      'La columna tiene tareas; indica a qué columna moverlas.',
      'moveTasksTo',
    );
  }
  if (moveTasksTo === columnId || !columns.some((col) => col.id === moveTasksTo)) {
    return domainFail('COLUMN_NOT_FOUND', 'La columna de destino no es válida.', 'moveTasksTo');
  }

  const base = activeInColumn(board.tasks, moveTasksTo).length;
  const relocated = new Map<string, Task>(
    leaving.map((task, index) => [
      task.id,
      { ...task, columnId: moveTasksTo, order: base + index, updatedAt: ctx.now },
    ]),
  );
  const tasks = board.tasks.map((task) => relocated.get(task.id) ?? task);
  return commit(board, { columns, tasks }, ctx);
}

