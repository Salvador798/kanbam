// Runtime guards and sanitizers for the v3 model. Every invariant of docs/fase5-diseno.md §1 is
// enforced here independently of the domain validators (storage and import are untrusted input).
import type { BoardEvent, EventOrigin } from '../../domain/events.ts';
import {
  BLOCK_REASON_MAX_LENGTH,
  BOARD_NAME_MAX_LENGTH,
  COLUMN_TITLE_MAX_LENGTH,
  COMMENT_MAX_LENGTH,
  ESTIMATE_MAX,
  LABEL_COLORS,
  LABEL_NAME_MAX_LENGTH,
  MAX_COLUMNS,
  MIN_COLUMNS,
  PRIORITIES,
  TEMPLATE_NAME_MAX_LENGTH,
} from '../../domain/model.ts';
import type {
  Board,
  CardTemplate,
  Column,
  Comment,
  Label,
  LabelColor,
  Priority,
  Subtask,
  Task,
  Workspace,
} from '../../domain/model.ts';

const TITLE_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 2000;
const SUBTASK_TITLE_MAX_LENGTH = 120;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isBoundedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || isTimestamp(value);
}

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
  );
}

function isNullableCalendarDate(value: unknown): value is string | null {
  return value === null || isCalendarDate(value);
}

function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value);
}

export function isLabelColor(value: unknown): value is LabelColor {
  return typeof value === 'string' && (LABEL_COLORS as readonly string[]).includes(value);
}

function hasUniqueIds(items: readonly { readonly id: string }[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

function isArrayOf<T>(value: unknown, guard: (item: unknown) => item is T): value is readonly T[] {
  return Array.isArray(value) && value.every(guard);
}

function isStringArray(value: unknown): value is readonly string[] {
  return isArrayOf(value, (item): item is string => typeof item === 'string');
}

function isUniqueStringArray(value: unknown): value is readonly string[] {
  return isStringArray(value) && new Set(value).size === value.length;
}

// --- Leaf entities --------------------------------------------------------

export function isSubtask(value: unknown): value is Subtask {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.title, SUBTASK_TITLE_MAX_LENGTH) &&
    typeof value.completed === 'boolean'
  );
}

export function isComment(value: unknown): value is Comment {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.body, COMMENT_MAX_LENGTH) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isColumn(value: unknown): value is Column {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.title, COLUMN_TITLE_MAX_LENGTH) &&
    (value.wipLimit === null ||
      (typeof value.wipLimit === 'number' && Number.isInteger(value.wipLimit) && value.wipLimit >= 1)) &&
    typeof value.isDone === 'boolean'
  );
}

export function isLabel(value: unknown): value is Label {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.name, LABEL_NAME_MAX_LENGTH) &&
    isLabelColor(value.color)
  );
}

function isBlocked(value: unknown): value is { readonly reason: string; readonly since: string } {
  return (
    value === null ||
    (isRecord(value) &&
      isBoundedText(value.reason, BLOCK_REASON_MAX_LENGTH) &&
      isTimestamp(value.since))
  );
}

function isEstimate(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= ESTIMATE_MAX)
  );
}

export function isTask(value: unknown): value is Task {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.title, TITLE_MAX_LENGTH) &&
    typeof value.description === 'string' &&
    value.description.length <= DESCRIPTION_MAX_LENGTH &&
    isNonEmptyString(value.columnId) &&
    isNonNegativeInteger(value.order) &&
    isPriority(value.priority) &&
    isUniqueStringArray(value.labelIds) &&
    isNullableCalendarDate(value.dueDate) &&
    isNullableCalendarDate(value.startDate) &&
    isEstimate(value.estimate) &&
    isBlocked(value.blocked) &&
    isNullableTimestamp(value.archivedAt) &&
    isArrayOf(value.subtasks, isSubtask) &&
    hasUniqueIds(value.subtasks) &&
    isArrayOf(value.comments, isComment) &&
    hasUniqueIds(value.comments) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt)
  );
}

export function isCardTemplate(value: unknown): value is CardTemplate {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.name, TEMPLATE_NAME_MAX_LENGTH) &&
    isBoundedText(value.title, TITLE_MAX_LENGTH) &&
    typeof value.description === 'string' &&
    value.description.length <= DESCRIPTION_MAX_LENGTH &&
    isPriority(value.priority) &&
    isUniqueStringArray(value.labelIds) &&
    isArrayOf(value.subtasks, (item): item is string => isBoundedText(item, SUBTASK_TITLE_MAX_LENGTH))
  );
}

// --- Board and workspace --------------------------------------------------

function hasUniqueLabelNames(labels: readonly Label[]): boolean {
  return new Set(labels.map((label) => label.name.trim().toLowerCase())).size === labels.length;
}

function hasContiguousOrder(tasks: readonly Task[]): boolean {
  const byColumn = new Map<string, number[]>();
  for (const task of tasks) {
    if (task.archivedAt === null) {
      byColumn.set(task.columnId, [...(byColumn.get(task.columnId) ?? []), task.order]);
    }
  }
  return [...byColumn.values()].every((orders) =>
    orders.sort((a, b) => a - b).every((order, index) => order === index),
  );
}

function referencesOnly(ids: readonly string[], known: ReadonlySet<string>): boolean {
  return ids.every((id) => known.has(id));
}

function isConsistentBoard(board: Board): boolean {
  const columnIds = new Set(board.columns.map((column) => column.id));
  const labelIds = new Set(board.labels.map((label) => label.id));
  return (
    board.columns.length >= MIN_COLUMNS &&
    board.columns.length <= MAX_COLUMNS &&
    hasUniqueIds(board.columns) &&
    board.columns.filter((column) => column.isDone).length === 1 &&
    hasUniqueIds(board.labels) &&
    hasUniqueLabelNames(board.labels) &&
    hasUniqueIds(board.tasks) &&
    board.tasks.every(
      (task) =>
        (task.archivedAt !== null || columnIds.has(task.columnId)) &&
        referencesOnly(task.labelIds, labelIds),
    ) &&
    hasContiguousOrder(board.tasks) &&
    hasUniqueIds(board.templates) &&
    board.templates.every((template) => referencesOnly(template.labelIds, labelIds))
  );
}

export function isBoard(value: unknown): value is Board {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isBoundedText(value.name, BOARD_NAME_MAX_LENGTH) &&
    isNonNegativeInteger(value.rev) &&
    isArrayOf(value.columns, isColumn) &&
    isArrayOf(value.labels, isLabel) &&
    isArrayOf(value.tasks, isTask) &&
    isArrayOf(value.templates, isCardTemplate) &&
    isTimestamp(value.createdAt) &&
    isTimestamp(value.updatedAt) &&
    isNullableTimestamp(value.archivedAt) &&
    isConsistentBoard(value as unknown as Board)
  );
}

export function isWorkspace(value: unknown): value is Workspace {
  if (
    !isRecord(value) ||
    !isArrayOf(value.boards, isBoard) ||
    value.boards.length < 1 ||
    !hasUniqueIds(value.boards) ||
    !isNonEmptyString(value.activeBoardId)
  ) {
    return false;
  }
  const active = value.boards.find((board) => board.id === value.activeBoardId);
  return active !== undefined && active.archivedAt === null;
}

// --- Events ---------------------------------------------------------------

const EVENT_ORIGINS: readonly EventOrigin[] = ['user', 'undo', 'redo', 'migration', 'import'];

const BARE_TYPES = ['board.created', 'board.archived', 'board.restored', 'board.deleted'];
const COLUMN_TITLE_TYPES = ['column.added', 'column.removed'];
const TASK_TITLE_TYPES = ['task.created', 'task.deleted'];
const TASK_COLUMN_TYPES = ['task.archived', 'task.restored'];
const COMMENT_TYPES = ['task.commented', 'task.commentEdited', 'task.commentDeleted'];

function hasStrings(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => typeof value[key] === 'string');
}

function hasIds(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => isNonEmptyString(value[key]));
}

function isTypedPayload(value: Record<string, unknown>, type: string): boolean {
  if (BARE_TYPES.includes(type)) return true;
  if (type === 'board.renamed') return hasStrings(value, ['from', 'to']);
  if (COLUMN_TITLE_TYPES.includes(type)) return hasIds(value, ['columnId']) && hasStrings(value, ['title']);
  if (type === 'column.renamed') return hasIds(value, ['columnId']) && hasStrings(value, ['from', 'to']);
  if (type === 'column.doneChanged') return hasIds(value, ['from', 'to']);
  if (TASK_TITLE_TYPES.includes(type)) {
    return hasIds(value, ['taskId', 'columnId']) && hasStrings(value, ['title']);
  }
  if (type === 'task.moved') return hasIds(value, ['taskId', 'from', 'to']);
  if (type === 'task.updated') return hasIds(value, ['taskId']) && isStringArray(value.fields);
  if (type === 'task.blocked') return hasIds(value, ['taskId']) && hasStrings(value, ['reason']);
  if (type === 'task.unblocked') return hasIds(value, ['taskId']);
  if (TASK_COLUMN_TYPES.includes(type)) return hasIds(value, ['taskId', 'columnId']);
  if (COMMENT_TYPES.includes(type)) return hasIds(value, ['taskId', 'commentId']);
  return false;
}

export function isBoardEvent(value: unknown): value is BoardEvent {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.boardId) &&
    isTimestamp(value.at) &&
    typeof value.origin === 'string' &&
    (EVENT_ORIGINS as readonly string[]).includes(value.origin) &&
    typeof value.type === 'string' &&
    isTypedPayload(value, value.type)
  );
}

/** Keys carried by each event type besides `id`, `boardId`, `at`, `origin`, `type`. */
function payloadKeys(type: string): readonly string[] {
  if (BARE_TYPES.includes(type)) return [];
  if (type === 'board.renamed' || type === 'column.doneChanged') return ['from', 'to'];
  if (type === 'task.moved') return ['taskId', 'from', 'to'];
  if (COLUMN_TITLE_TYPES.includes(type)) return ['columnId', 'title'];
  if (type === 'column.renamed') return ['columnId', 'from', 'to'];
  if (TASK_TITLE_TYPES.includes(type)) return ['taskId', 'columnId', 'title'];
  if (type === 'task.updated') return ['taskId', 'fields'];
  if (type === 'task.blocked') return ['taskId', 'reason'];
  if (type === 'task.unblocked') return ['taskId'];
  if (TASK_COLUMN_TYPES.includes(type)) return ['taskId', 'columnId'];
  return ['taskId', 'commentId'];
}

/** Rebuilds a validated event keeping only its known fields. */
export function sanitizeEvent(event: BoardEvent): BoardEvent {
  const source: Record<string, unknown> = { ...event };
  const clean: Record<string, unknown> = {
    id: event.id,
    boardId: event.boardId,
    at: event.at,
    origin: event.origin,
    type: event.type,
  };
  for (const key of payloadKeys(event.type)) {
    const item = source[key];
    clean[key] = Array.isArray(item) ? [...(item as readonly unknown[])] : item;
  }
  return clean as unknown as BoardEvent;
}

// --- Sanitizers (rebuild with known fields only) --------------------------

export function sanitizeBoard(board: Board): Board {
  return {
    id: board.id,
    name: board.name,
    rev: board.rev,
    columns: board.columns.map((column) => ({
      id: column.id,
      title: column.title,
      wipLimit: column.wipLimit,
      isDone: column.isDone,
    })),
    labels: board.labels.map((label) => ({ id: label.id, name: label.name, color: label.color })),
    tasks: board.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      columnId: task.columnId,
      order: task.order,
      priority: task.priority,
      labelIds: [...task.labelIds],
      dueDate: task.dueDate,
      startDate: task.startDate,
      estimate: task.estimate,
      blocked: task.blocked === null ? null : { reason: task.blocked.reason, since: task.blocked.since },
      archivedAt: task.archivedAt,
      subtasks: task.subtasks.map((subtask) => ({
        id: subtask.id,
        title: subtask.title,
        completed: subtask.completed,
      })),
      comments: task.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt,
        updatedAt: comment.updatedAt,
      })),
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    })),
    templates: board.templates.map((template) => ({
      id: template.id,
      name: template.name,
      title: template.title,
      description: template.description,
      priority: template.priority,
      labelIds: [...template.labelIds],
      subtasks: [...template.subtasks],
    })),
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    archivedAt: board.archivedAt,
  };
}

export function sanitizeWorkspace(workspace: Workspace): Workspace {
  return { boards: workspace.boards.map(sanitizeBoard), activeBoardId: workspace.activeBoardId };
}
