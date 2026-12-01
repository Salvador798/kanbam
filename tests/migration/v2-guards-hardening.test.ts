import { describe, expect, it } from 'vitest';
import { isBoardState } from '../../src/services/persistence/v2/guards.ts';
import { createLocalStorageBoardRepository } from '../../src/services/persistence/v2/repository.ts';
import { BOARD_STORAGE_KEY } from '../../src/services/persistence/v2/schema.ts';
import { createSeedBoard } from '../../src/services/persistence/v2/seed.ts';
import { exportBoardToJson, importBoardFromJson } from '../../src/services/persistence/v2/serialization.ts';
import type { StorageAdapter } from '../../src/services/persistence/v2/storage.ts';
import type { BoardState } from '../../src/services/persistence/v2/types.ts';
import { migrateV2ToV3 } from '../../src/services/persistence/migrate-v3.ts';
import { isWorkspace } from '../../src/services/persistence/guards-v3.ts';
import { ctx } from '../support/v3.ts';

/** Every v2 result must still migrate to a valid v3 workspace. */
function expectSurvivesV3(board: BoardState): void {
  const { workspace } = migrateV2ToV3(
    { schemaVersion: 2, updatedAt: '2026-03-10T12:00:00.000Z', board },
    ctx('2026-06-01T00:00:00.000Z'),
  );
  expect(isWorkspace(workspace)).toBe(true);
  expect(workspace.boards[0]?.tasks).toHaveLength(board.tasks.length);
}

const REFERENCE = new Date('2026-03-10T12:00:00.000Z');

const TASK_KEYS = [
  'columnId',
  'createdAt',
  'description',
  'dueDate',
  'id',
  'order',
  'priority',
  'subtasks',
  'tags',
  'title',
  'updatedAt',
];
const SUBTASK_KEYS = ['completed', 'id', 'title'];
const COLUMN_KEYS = ['id', 'order', 'title', 'wipLimit'];

function dirtyBoardJson(): string {
  const board = createSeedBoard(REFERENCE);
  const dirty = {
    ...board,
    extra: 1,
    columns: board.columns.map((column) => ({ ...column, extra: 'x' })),
    tasks: board.tasks.map((task) => ({
      ...task,
      extra: true,
      subtasks: task.subtasks.map((subtask) => ({ ...subtask, extra: [] })),
    })),
  };
  return JSON.stringify({
    app: JSON.parse(exportBoardToJson(board)).app,
    schemaVersion: 2,
    exportedAt: '2026-03-10T12:00:00.000Z',
    board: dirty,
  });
}

function expectOnlyKnownKeys(board: BoardState): void {
  expect(Object.keys(board).sort()).toEqual(['columns', 'tasks']);
  board.columns.forEach((column) => expect(Object.keys(column).sort()).toEqual(COLUMN_KEYS));
  board.tasks.forEach((task) => {
    expect(Object.keys(task).sort()).toEqual(TASK_KEYS);
    task.subtasks.forEach((subtask) => expect(Object.keys(subtask).sort()).toEqual(SUBTASK_KEYS));
  });
}

function withDuplicateOrder(board: BoardState): BoardState {
  const [first, second, ...rest] = board.tasks.filter((task) => task.columnId === 'todo');
  if (!first || !second) throw new Error('seed needs two todo tasks');
  const clash = { ...second, order: first.order };
  const others = board.tasks.filter((task) => task.columnId !== 'todo');
  return { ...board, tasks: [...others, first, clash, ...rest] };
}

describe('board guards hardening', () => {
  it('strips unknown properties from imported boards', () => {
    const result = importBoardFromJson(dirtyBoardJson());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expectOnlyKnownKeys(result.value);
      expectSurvivesV3(result.value);
    }
  });

  it('strips unknown properties from boards loaded from storage', () => {
    const board = createSeedBoard(REFERENCE);
    const dirty = { ...board, tasks: board.tasks.map((task) => ({ ...task, extra: 1 })) };
    const raw = JSON.stringify({
      schemaVersion: 2,
      updatedAt: '2026-03-10T12:00:00.000Z',
      board: dirty,
    });
    const data = new Map([[BOARD_STORAGE_KEY, raw]]);
    const storage: StorageAdapter = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
    };

    const loaded = createLocalStorageBoardRepository({ storage }).load();

    expectOnlyKnownKeys(loaded.board);
    expectSurvivesV3(loaded.board);
  });

  it('rejects two tasks sharing an order inside the same column', () => {
    const board = withDuplicateOrder(createSeedBoard(REFERENCE));

    expect(isBoardState(board)).toBe(false);
    expect(importBoardFromJson(exportBoardToJson(board)).ok).toBe(false);
  });

  it('accepts equal orders in different columns', () => {
    expect(isBoardState(createSeedBoard(REFERENCE))).toBe(true);
    expectSurvivesV3(createSeedBoard(REFERENCE));
  });
});
