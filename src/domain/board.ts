import { validateDueDate, validateStartDate } from './due-date.ts';
import {
  activeInColumn,
  commit,
  domainFail,
  findTask,
  freshId,
  idCollision,
  isActive,
  pickId,
  renumber,
  replaceTask,
  taskArchived,
  taskNotFound,
} from './internal.ts';
import type {
  Board,
  Column,
  ColumnId,
  Comment,
  Ctx,
  DomainError,
  Priority,
  Result,
  Subtask,
  SubtaskProgress,
  Task,
  WipEvaluation,
} from './model.ts';
import {
  isValidColumnId,
  isValidPriority,
  validateBlockReason,
  validateComment,
  validateDescription,
  validateEstimate,
  validateLabelIds,
  validateSubtaskTitle,
  validateTaskTitle,
} from './validation.ts';

export interface SubtaskInput {
  readonly id?: string;
  readonly title: string;
  readonly completed?: boolean;
}

export interface CreateTaskInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  /** Defaults to the first column of the board. */
  readonly columnId?: ColumnId;
  readonly priority?: Priority;
  readonly labelIds?: readonly string[];
  readonly dueDate?: string | null;
  readonly startDate?: string | null;
  readonly estimate?: number | null;
  readonly subtasks?: readonly SubtaskInput[];
}

export interface UpdateTaskPatch {
  readonly title?: string;
  readonly description?: string;
  readonly columnId?: ColumnId;
  readonly priority?: Priority;
  readonly labelIds?: readonly string[];
  readonly dueDate?: string | null;
  readonly startDate?: string | null;
  readonly estimate?: number | null;
}

export type AddSubtaskInput = SubtaskInput;

export interface WipOptions {
  readonly enforceWipLimit?: boolean;
}

export interface MoveOptions extends WipOptions {
  /** Target index inside the destination column; defaults to the end. */
  readonly index?: number;
}

type BoardResult = Result<Board, DomainError>;

// --- Construction and queries ---------------------------------------------

export function createDefaultColumns(ctx: Ctx): readonly Column[] {
  const specs: readonly { title: string; wipLimit: number | null; isDone: boolean }[] = [
    { title: 'Por hacer', wipLimit: null, isDone: false },
    { title: 'En progreso', wipLimit: 3, isDone: false },
    { title: 'En revisión', wipLimit: 2, isDone: false },
    { title: 'Completado', wipLimit: null, isDone: true },
  ];
  return specs.map((spec) => ({ id: ctx.newId(), ...spec }));
}

export function createBoard(
  ctx: Ctx,
  options: { readonly id?: string; readonly name?: string; readonly columns?: readonly Column[] } = {},
): Board {
  return {
    id: options.id ?? ctx.newId(),
    name: options.name ?? 'Mi tablero',
    rev: 0,
    columns: options.columns ?? createDefaultColumns(ctx),
    labels: [],
    tasks: [],
    templates: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    archivedAt: null,
  };
}

export function getColumnWipEvaluation(column: Column, taskCount: number): WipEvaluation {
  const count = Math.max(0, Math.trunc(taskCount));
  const limit = column.wipLimit;

  if (limit === null) {
    return { status: 'unlimited', count, limit: null, isAtOrOverLimit: false, wouldExceedOnAdd: false };
  }
  if (count < limit) {
    return { status: 'within_limit', count, limit, isAtOrOverLimit: false, wouldExceedOnAdd: false };
  }
  return {
    status: count === limit ? 'at_limit' : 'exceeded',
    count,
    limit,
    isAtOrOverLimit: true,
    wouldExceedOnAdd: true,
  };
}

/** WIP evaluation per column id; archived tasks do not count. */
export function getBoardWipEvaluations(board: Board): Record<string, WipEvaluation> {
  const counts = new Map<string, number>();
  for (const task of board.tasks) {
    if (isActive(task)) {
      counts.set(task.columnId, (counts.get(task.columnId) ?? 0) + 1);
    }
  }
  const evaluations: Record<string, WipEvaluation> = {};
  for (const column of board.columns) {
    evaluations[column.id] = getColumnWipEvaluation(column, counts.get(column.id) ?? 0);
  }
  return evaluations;
}

export function getSubtaskProgress(subtasks: readonly Subtask[]): SubtaskProgress {
  const total = subtasks.length;
  const completed = subtasks.reduce((acc, subtask) => (subtask.completed ? acc + 1 : acc), 0);
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { completed, total, percentage, label: `${completed}/${total}` };
}

/** Active (non-archived) tasks of a column sorted by `order`. */
export function getTasksByColumn(board: Board, columnId: ColumnId): readonly Task[] {
  return activeInColumn(board.tasks, columnId);
}

export function getArchivedTasks(board: Board): readonly Task[] {
  return board.tasks.filter((task) => !isActive(task));
}

function wipExceeded(board: Board, columnId: ColumnId): Result<never, DomainError> | null {
  const column = board.columns.find((col) => col.id === columnId);
  if (column === undefined) {
    return null;
  }
  const evaluation = getColumnWipEvaluation(column, activeInColumn(board.tasks, columnId).length);
  if (!evaluation.wouldExceedOnAdd) {
    return null;
  }
  return domainFail(
    'WIP_LIMIT_EXCEEDED',
    `La columna "${column.title}" alcanzó su límite WIP (${column.wipLimit}).`,
    'columnId',
  );
}

function invalidColumn(message = 'La columna especificada no es válida.'): Result<never, DomainError> {
  return domainFail('INVALID_COLUMN', message, 'columnId');
}

// --- Tasks ----------------------------------------------------------------

function buildSubtasks(
  inputs: readonly SubtaskInput[],
  ctx: Ctx,
): Result<readonly Subtask[], DomainError> {
  const ids = new Set<string>();
  const subtasks: Subtask[] = [];
  for (const input of inputs) {
    const title = validateSubtaskTitle(input.title);
    if (!title.ok) {
      return title;
    }
    const id = pickId(input.id, ctx, ids);
    if (id === null) {
      return idCollision();
    }
    ids.add(id);
    subtasks.push({ id, title: title.value, completed: Boolean(input.completed) });
  }
  return { ok: true, value: subtasks };
}

export function createTask(
  board: Board,
  input: CreateTaskInput,
  ctx: Ctx,
  options: WipOptions = {},
): BoardResult {
  const columnId = input.columnId ?? board.columns[0]?.id;
  if (columnId === undefined || !isValidColumnId(board, columnId)) {
    return invalidColumn();
  }
  const priority = input.priority ?? 'medium';
  if (!isValidPriority(priority)) {
    return domainFail('INVALID_PRIORITY', 'La prioridad especificada no es válida.', 'priority');
  }

  const title = validateTaskTitle(input.title);
  if (!title.ok) return title;
  const description = validateDescription(input.description ?? '');
  if (!description.ok) return description;
  const labelIds = validateLabelIds(board, input.labelIds ?? []);
  if (!labelIds.ok) return labelIds;
  const dueDate = validateDueDate(input.dueDate ?? null);
  if (!dueDate.ok) return dueDate;
  const startDate = validateStartDate(input.startDate ?? null);
  if (!startDate.ok) return startDate;
  const estimate = validateEstimate(input.estimate ?? null);
  if (!estimate.ok) return estimate;
  const subtasks = buildSubtasks(input.subtasks ?? [], ctx);
  if (!subtasks.ok) return subtasks;

  if (options.enforceWipLimit === true) {
    const exceeded = wipExceeded(board, columnId);
    if (exceeded !== null) return exceeded;
  }

  const id = pickId(input.id, ctx, new Set(board.tasks.map((task) => task.id)));
  if (id === null) {
    return idCollision();
  }

  const task: Task = {
    id,
    title: title.value,
    description: description.value,
    columnId,
    order: activeInColumn(board.tasks, columnId).length,
    priority,
    labelIds: labelIds.value,
    dueDate: dueDate.value,
    startDate: startDate.value,
    estimate: estimate.value,
    blocked: null,
    archivedAt: null,
    subtasks: subtasks.value,
    comments: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };

  return commit(board, { tasks: [...board.tasks, task] }, ctx);
}

interface ValidatedPatch {
  readonly title: string;
  readonly description: string;
  readonly priority: Priority;
  readonly labelIds: readonly string[];
  readonly dueDate: string | null;
  readonly startDate: string | null;
  readonly estimate: number | null;
}

function validatePatch(
  board: Board,
  existing: Task,
  patch: UpdateTaskPatch,
): Result<ValidatedPatch, DomainError> {
  const title = patch.title === undefined ? { ok: true as const, value: existing.title } : validateTaskTitle(patch.title);
  if (!title.ok) return title;
  const description =
    patch.description === undefined ? { ok: true as const, value: existing.description } : validateDescription(patch.description);
  if (!description.ok) return description;
  if (patch.priority !== undefined && !isValidPriority(patch.priority)) {
    return domainFail('INVALID_PRIORITY', 'La prioridad especificada no es válida.', 'priority');
  }
  const labelIds =
    patch.labelIds === undefined ? { ok: true as const, value: existing.labelIds } : validateLabelIds(board, patch.labelIds);
  if (!labelIds.ok) return labelIds;
  const dueDate = patch.dueDate === undefined ? { ok: true as const, value: existing.dueDate } : validateDueDate(patch.dueDate);
  if (!dueDate.ok) return dueDate;
  const startDate =
    patch.startDate === undefined ? { ok: true as const, value: existing.startDate } : validateStartDate(patch.startDate);
  if (!startDate.ok) return startDate;
  const estimate =
    patch.estimate === undefined ? { ok: true as const, value: existing.estimate } : validateEstimate(patch.estimate);
  if (!estimate.ok) return estimate;

  return {
    ok: true,
    value: {
      title: title.value,
      description: description.value,
      priority: patch.priority ?? existing.priority,
      labelIds: labelIds.value,
      dueDate: dueDate.value,
      startDate: startDate.value,
      estimate: estimate.value,
    },
  };
}

/** Rewrites `order` of the given column lists and merges them back into `tasks`. */
function applyColumnLists(tasks: readonly Task[], lists: readonly (readonly Task[])[]): Task[] {
  const updated = new Map<string, Task>();
  for (const list of lists) {
    list.forEach((task, index) => {
      updated.set(task.id, task.order === index ? task : { ...task, order: index });
    });
  }
  return tasks.map((task) => updated.get(task.id) ?? task);
}

export function updateTask(
  board: Board,
  taskId: string,
  patch: UpdateTaskPatch,
  ctx: Ctx,
  options: WipOptions = {},
): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();

  const validated = validatePatch(board, existing, patch);
  if (!validated.ok) return validated;

  const nextColumnId = patch.columnId ?? existing.columnId;
  if (patch.columnId !== undefined && !isValidColumnId(board, patch.columnId)) {
    return invalidColumn();
  }
  const isColumnChanging = nextColumnId !== existing.columnId;
  if (isColumnChanging && options.enforceWipLimit === true) {
    const exceeded = wipExceeded(board, nextColumnId);
    if (exceeded !== null) return exceeded;
  }

  const updated: Task = { ...existing, ...validated.value, columnId: nextColumnId, updatedAt: ctx.now };
  if (!isColumnChanging) {
    return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
  }

  const source = activeInColumn(board.tasks, existing.columnId).filter((task) => task.id !== taskId);
  const target = [...activeInColumn(board.tasks, nextColumnId), updated];
  return commit(
    board,
    { tasks: applyColumnLists(replaceTask(board.tasks, updated), [source, target]) },
    ctx,
  );
}

export function deleteTask(board: Board, taskId: string, ctx: Ctx): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  const remaining = board.tasks.filter((task) => task.id !== taskId);
  return commit(board, { tasks: renumber(remaining) }, ctx);
}

export function moveTask(
  board: Board,
  taskId: string,
  targetColumnId: ColumnId,
  ctx: Ctx,
  options: MoveOptions = {},
): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  if (!isValidColumnId(board, targetColumnId)) {
    return invalidColumn('La columna de destino no es válida.');
  }

  const isSameColumn = existing.columnId === targetColumnId;
  const sourceTasks = activeInColumn(board.tasks, existing.columnId);
  const targetBase = isSameColumn
    ? sourceTasks.filter((task) => task.id !== taskId)
    : activeInColumn(board.tasks, targetColumnId);

  const { index } = options;
  if (index !== undefined) {
    const maxIndex = targetBase.length;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > maxIndex) {
      return domainFail(
        'INVALID_POSITION',
        'La posición de destino está fuera de los límites permitidos.',
        'order',
      );
    }
  }

  if (!isSameColumn && options.enforceWipLimit === true) {
    const exceeded = wipExceeded(board, targetColumnId);
    if (exceeded !== null) return exceeded;
  }

  const moved: Task = { ...existing, columnId: targetColumnId, updatedAt: ctx.now };
  const insertAt = index ?? targetBase.length;
  const target = [...targetBase.slice(0, insertAt), moved, ...targetBase.slice(insertAt)];
  const lists = isSameColumn ? [target] : [sourceTasks.filter((task) => task.id !== taskId), target];

  return commit(board, { tasks: applyColumnLists(replaceTask(board.tasks, moved), lists) }, ctx);
}

// --- Subtasks -------------------------------------------------------------

function editSubtasks(
  board: Board,
  taskId: string,
  ctx: Ctx,
  edit: (task: Task) => Result<readonly Subtask[], DomainError>,
): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  const subtasks = edit(existing);
  if (!subtasks.ok) return subtasks;
  const updated: Task = { ...existing, subtasks: subtasks.value, updatedAt: ctx.now };
  return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
}

function subtaskNotFound(): Result<never, DomainError> {
  return domainFail('SUBTASK_NOT_FOUND', 'No se encontró la subtarea solicitada.');
}

function mapSubtask(
  task: Task,
  subtaskId: string,
  transform: (subtask: Subtask) => Subtask | null,
): Result<readonly Subtask[], DomainError> {
  if (!task.subtasks.some((sub) => sub.id === subtaskId)) {
    return subtaskNotFound();
  }
  const next: Subtask[] = [];
  for (const sub of task.subtasks) {
    const result = sub.id === subtaskId ? transform(sub) : sub;
    if (result !== null) next.push(result);
  }
  return { ok: true, value: next };
}

export function addSubtask(
  board: Board,
  taskId: string,
  input: AddSubtaskInput,
  ctx: Ctx,
): BoardResult {
  return editSubtasks(board, taskId, ctx, (task) => {
    const title = validateSubtaskTitle(input.title);
    if (!title.ok) return title;
    const id = pickId(input.id, ctx, new Set(task.subtasks.map((sub) => sub.id)));
    if (id === null) return idCollision();
    return {
      ok: true,
      value: [...task.subtasks, { id, title: title.value, completed: Boolean(input.completed) }],
    };
  });
}

export function updateSubtaskTitle(
  board: Board,
  taskId: string,
  subtaskId: string,
  title: string,
  ctx: Ctx,
): BoardResult {
  return editSubtasks(board, taskId, ctx, (task) => {
    if (!task.subtasks.some((sub) => sub.id === subtaskId)) return subtaskNotFound();
    const validated = validateSubtaskTitle(title);
    if (!validated.ok) return validated;
    return mapSubtask(task, subtaskId, (sub) => ({ ...sub, title: validated.value }));
  });
}

export function toggleSubtask(board: Board, taskId: string, subtaskId: string, ctx: Ctx): BoardResult {
  return editSubtasks(board, taskId, ctx, (task) =>
    mapSubtask(task, subtaskId, (sub) => ({ ...sub, completed: !sub.completed })),
  );
}

export function removeSubtask(board: Board, taskId: string, subtaskId: string, ctx: Ctx): BoardResult {
  return editSubtasks(board, taskId, ctx, (task) => mapSubtask(task, subtaskId, () => null));
}

// --- Blocking -------------------------------------------------------------

export function blockTask(board: Board, taskId: string, reason: string, ctx: Ctx): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  const validated = validateBlockReason(reason);
  if (!validated.ok) return validated;
  const updated: Task = {
    ...existing,
    blocked: { reason: validated.value, since: existing.blocked?.since ?? ctx.now },
    updatedAt: ctx.now,
  };
  return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
}

export function unblockTask(board: Board, taskId: string, ctx: Ctx): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  if (existing.blocked === null) {
    return domainFail('TASK_NOT_BLOCKED', 'La tarea no está bloqueada.');
  }
  const updated: Task = { ...existing, blocked: null, updatedAt: ctx.now };
  return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
}

// --- Archiving ------------------------------------------------------------

export function archiveTask(board: Board, taskId: string, ctx: Ctx): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  const updated: Task = { ...existing, archivedAt: ctx.now, updatedAt: ctx.now };
  return commit(board, { tasks: renumber(replaceTask(board.tasks, updated)) }, ctx);
}

/** Restores into its column (appended), or the first column when it no longer exists. */
export function restoreTask(board: Board, taskId: string, ctx: Ctx): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (isActive(existing)) {
    return domainFail('TASK_NOT_ARCHIVED', 'La tarea no está archivada.');
  }
  const columnId = isValidColumnId(board, existing.columnId) ? existing.columnId : board.columns[0]?.id;
  if (columnId === undefined) return invalidColumn();
  const updated: Task = {
    ...existing,
    columnId,
    order: activeInColumn(board.tasks, columnId).length,
    archivedAt: null,
    updatedAt: ctx.now,
  };
  return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
}

// --- Comments -------------------------------------------------------------

function commentNotFound(): Result<never, DomainError> {
  return domainFail('COMMENT_NOT_FOUND', 'No se encontró el comentario solicitado.');
}

function editComments(
  board: Board,
  taskId: string,
  ctx: Ctx,
  edit: (task: Task) => Result<readonly Comment[], DomainError>,
): BoardResult {
  const existing = findTask(board, taskId);
  if (existing === undefined) return taskNotFound();
  if (!isActive(existing)) return taskArchived();
  const comments = edit(existing);
  if (!comments.ok) return comments;
  const updated: Task = { ...existing, comments: comments.value, updatedAt: ctx.now };
  return commit(board, { tasks: replaceTask(board.tasks, updated) }, ctx);
}

export function addComment(board: Board, taskId: string, body: string, ctx: Ctx): BoardResult {
  return editComments(board, taskId, ctx, (task) => {
    const validated = validateComment(body);
    if (!validated.ok) return validated;
    const id = freshId(ctx, new Set(task.comments.map((comment) => comment.id)));
    if (id === null) return idCollision();
    const comment: Comment = { id, body: validated.value, createdAt: ctx.now, updatedAt: ctx.now };
    return { ok: true, value: [...task.comments, comment] };
  });
}

export function editComment(
  board: Board,
  taskId: string,
  commentId: string,
  body: string,
  ctx: Ctx,
): BoardResult {
  return editComments(board, taskId, ctx, (task) => {
    if (!task.comments.some((comment) => comment.id === commentId)) return commentNotFound();
    const validated = validateComment(body);
    if (!validated.ok) return validated;
    return {
      ok: true,
      value: task.comments.map((comment) =>
        comment.id === commentId ? { ...comment, body: validated.value, updatedAt: ctx.now } : comment,
      ),
    };
  });
}

export function deleteComment(board: Board, taskId: string, commentId: string, ctx: Ctx): BoardResult {
  return editComments(board, taskId, ctx, (task) => {
    if (!task.comments.some((comment) => comment.id === commentId)) return commentNotFound();
    return { ok: true, value: task.comments.filter((comment) => comment.id !== commentId) };
  });
}
