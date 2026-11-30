// Thin adapters that keep the v2-era call shape used by the tier suites
// (`op(board, ...args, { now?, enforceWipLimit? })`) while exercising the v3 domain API.
import {
  LABEL_COLORS,
  addLabel,
  addSubtask as addSubtaskV3,
  createTask as createTaskV3,
  deleteTask as deleteTaskV3,
  moveTask as moveTaskV3,
  removeSubtask as removeSubtaskV3,
  toggleSubtask as toggleSubtaskV3,
  updateSubtaskTitle as updateSubtaskTitleV3,
  updateTask as updateTaskV3,
} from '../../src/domain/index.ts';
import type {
  AddSubtaskInput,
  Board,
  ColumnId,
  CreateTaskInput,
  DomainError,
  Result,
  Task,
  UpdateTaskPatch,
} from '../../src/domain/index.ts';
import { FIXED_NOW, emptyBoard } from '../support/v3.ts';

let idSequence = 0;

/** Context with a shared, monotonically increasing id source (`kit-1`, `kit-2`, ...). */
function at(now: string | undefined): { readonly now: string; readonly newId: () => string } {
  return {
    now: now ?? FIXED_NOW,
    newId: () => {
      idSequence += 1;
      return `kit-${idSequence}`;
    },
  };
}

interface Options {
  readonly now?: string;
  readonly enforceWipLimit?: boolean;
}

type R = Result<Board, DomainError>;

/** Default 4-column board (`todo`, `in_progress`, `in_review`, `done`), optionally pre-loaded with tasks. */
export function createBoard(tasks: readonly Task[] = []): Board {
  return emptyBoard({ tasks });
}

export function createTask(board: Board, input: CreateTaskInput, options: Options = {}): R {
  return createTaskV3(board, input, at(options.now), options);
}

export function updateTask(board: Board, taskId: string, patch: UpdateTaskPatch, options: Options = {}): R {
  return updateTaskV3(board, taskId, patch, at(options.now), options);
}

export function deleteTask(board: Board, taskId: string, now?: string): R {
  return deleteTaskV3(board, taskId, at(now));
}

export function moveTask(
  board: Board,
  taskId: string,
  targetColumnId: ColumnId,
  index?: number,
  options: Options = {},
): R {
  return moveTaskV3(board, taskId, targetColumnId, at(options.now), {
    ...(index === undefined ? {} : { index }),
    ...(options.enforceWipLimit === undefined ? {} : { enforceWipLimit: options.enforceWipLimit }),
  });
}

export function addSubtask(board: Board, taskId: string, input: AddSubtaskInput, options: Options = {}): R {
  return addSubtaskV3(board, taskId, input, at(options.now));
}

export function updateSubtaskTitle(
  board: Board,
  taskId: string,
  subtaskId: string,
  title: string,
  now?: string,
): R {
  return updateSubtaskTitleV3(board, taskId, subtaskId, title, at(now));
}

export function toggleSubtask(board: Board, taskId: string, subtaskId: string, now?: string): R {
  return toggleSubtaskV3(board, taskId, subtaskId, at(now));
}

export function removeSubtask(board: Board, taskId: string, subtaskId: string, now?: string): R {
  return removeSubtaskV3(board, taskId, subtaskId, at(now));
}

/** Task factory with v3 defaults; every field can be overridden. */
export function makeTask(overrides: Partial<Task> & { readonly id: string }): Task {
  return {
    title: `Tarea ${overrides.id}`,
    description: '',
    columnId: 'todo',
    order: 0,
    priority: 'medium',
    labelIds: [],
    dueDate: null,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: [],
    comments: [],
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

/** Adds one label per name (color cycles through LABEL_COLORS) and returns the board plus name -> id. */
export function withLabels(
  board: Board,
  names: readonly string[],
): { readonly board: Board; readonly ids: Readonly<Record<string, string>> } {
  let current = board;
  const ids: Record<string, string> = {};
  names.forEach((name, index) => {
    const color = LABEL_COLORS[index % LABEL_COLORS.length] ?? 'gray';
    const result = addLabel(current, { name, color }, at(undefined));
    if (!result.ok) {
      throw new Error(`Could not add label ${name}: ${result.error.code}`);
    }
    current = result.value;
    const created = current.labels.find((label) => label.name === name);
    ids[name] = created?.id ?? '';
  });
  return { board: current, ids };
}

/** Returns the error of a failed result, failing loudly otherwise. */
export function unwrapErr<T, E>(result: Result<T, E>): E {
  if (result.ok) {
    throw new Error(`Expected error result, got ok: ${JSON.stringify(result.value)}`);
  }
  return result.error;
}
