import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  BOARD_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
} from '../../src/services/persistence/v2/schema.ts';
import {
  createLocalStorageBoardRepository,
  createSeedBoard,
  importBoardFromJson,
  migrateBoardPayload,
} from './support/v2-survival.ts';
import {
  isBoardState,
  isColumnDefinition,
  isExportedBoardEnvelope,
  isPersistedBoardEnvelope,
  isSubtask,
  isTask,
} from '../../src/services/persistence/v2/guards.ts';
import type {
  StorageAdapter,
} from '../../src/services/persistence/v2/storage.ts';
import {
  createBoard,
  createTask,
  getDueDateEvaluation,
  isValidColumnId,
  isValidPriority,
  validateDescription,
  validateDueDate,
  validateSubtaskTitle,
  validateTags,
  validateTaskTitle,
} from './support/v2-domain/index.ts';
import type {
  Result,
  Task,
} from './support/v2-domain/index.ts';

function unwrapOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

function unwrapErr<T, E>(result: Result<T, E>): E {
  if (result.ok) {
    throw new Error(`Expected error result, got ok: ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

function createMemoryStorage(initial: Record<string, string> = {}): {
  readonly adapter: StorageAdapter;
  readonly dump: () => Record<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    adapter: {
      getItem: (key: string): string | null => store.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        store.set(key, value);
      },
      removeItem: (key: string): void => {
        store.delete(key);
      },
    },
    dump: (): Record<string, string> => Object.fromEntries(store.entries()),
  };
}

function createFailingStorage(options: {
  readonly onGetItem?: () => string | null;
  readonly onSetItem?: (key: string, value: string) => void;
  readonly onRemoveItem?: (key: string) => void;
}): StorageAdapter {
  return {
    getItem: (_key: string): string | null => {
      if (options.onGetItem) {
        return options.onGetItem();
      }
      return null;
    },
    setItem: (key: string, value: string): void => {
      if (options.onSetItem) {
        options.onSetItem(key, value);
      }
    },
    removeItem: (key: string): void => {
      if (options.onRemoveItem) {
        options.onRemoveItem(key);
      }
    },
  };
}

function makeTask(overrides: Partial<Task> & { readonly id: string }): Task {
  return {
    id: overrides.id,
    title: overrides.title ?? `Tarea ${overrides.id}`,
    description: overrides.description ?? '',
    columnId: overrides.columnId ?? 'todo',
    order: overrides.order ?? 0,
    priority: overrides.priority ?? 'medium',
    tags: overrides.tags ?? [],
    dueDate: overrides.dueDate ?? null,
    subtasks: overrides.subtasks ?? [],
    createdAt: overrides.createdAt ?? '2026-11-01T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-11-01T10:00:00.000Z',
  };
}

describe('Tier 2 v2 persistence (relocated)', () => {
    it('T2-35: handles storage: null safely on load, save, and resetDemo without throwing', () => {
      const repo = createLocalStorageBoardRepository({
        storage: null,
        referenceDate: () => new Date('2026-11-27T12:00:00.000Z'),
      });

      const loaded = repo.load();
      expect(loaded.status).toBe('recovered_from_storage_error');
      expect(loaded.board.tasks).toHaveLength(7);
      expect(loaded.warning?.length).toBeGreaterThan(0);

      const saveErr = unwrapErr(repo.save(loaded.board));
      expect(saveErr.code).toBe('STORAGE_UNAVAILABLE');

      const resetRes = repo.resetDemo();
      expect(resetRes.ok).toBe(false);
      if (!resetRes.ok) {
        expect(resetRes.error.code).toBe('STORAGE_UNAVAILABLE');
      }
    });

    it('T2-36: catches SecurityError from storage.getItem on load() and falls back to 7-card seed', () => {
      const failingStorage = createFailingStorage({
        onGetItem: () => {
          const securityErr = new Error('Access denied');
          securityErr.name = 'SecurityError';
          throw securityErr;
        },
      });
      const repo = createLocalStorageBoardRepository({ storage: failingStorage });

      const loaded = repo.load();
      expect(loaded.status).toBe('recovered_from_storage_error');
      expect(loaded.board.tasks).toHaveLength(7);
      expect(loaded.warning?.length).toBeGreaterThan(0);
    });

    it('T2-37: catches QuotaExceededError from storage.setItem on save()', () => {
      const quotaStorage = createFailingStorage({
        onSetItem: () => {
          const quotaErr = new Error('Storage quota exceeded');
          quotaErr.name = 'QuotaExceededError';
          throw quotaErr;
        },
      });
      const repo = createLocalStorageBoardRepository({ storage: quotaStorage });

      const err = unwrapErr(repo.save(createBoard()));
      expect(err.code).toBe('STORAGE_QUOTA_EXCEEDED');
    });

    it('T2-38: catches generic write failure from storage.setItem on save()', () => {
      const ioStorage = createFailingStorage({
        onSetItem: () => {
          throw new Error('I/O failure');
        },
      });
      const repo = createLocalStorageBoardRepository({ storage: ioStorage });

      const err = unwrapErr(repo.save(createBoard()));
      expect(err.code).toBe('STORAGE_WRITE_FAILED');
    });

    it('T2-39: recovers safely with 7-card seed when stored JSON string is corrupt', () => {
      const mem = createMemoryStorage({
        [BOARD_STORAGE_KEY]: '{broken-json',
      });
      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        referenceDate: () => new Date('2026-11-27T12:00:00.000Z'),
      });

      const loaded = repo.load();
      expect(loaded.status).toBe('recovered_from_corruption');
      expect(loaded.board.tasks).toHaveLength(7);
      expect(loaded.warning?.length).toBeGreaterThan(0);
    });

    it('T2-40: produces deterministic seed output for a fixed referenceDate', () => {
      const ref = new Date('2026-11-27T00:00:00.000Z');
      const first = createSeedBoard(ref);
      const second = createSeedBoard(ref);

      expect(first).toEqual(second);
    });

    it('T2-41: adapts seed due dates relative to supplied referenceDate', () => {
      const refEarly = new Date('2025-01-10T12:00:00.000Z');
      const refLate = new Date('2027-06-15T12:00:00.000Z');

      const seedEarly = createSeedBoard(refEarly);
      const seedLate = createSeedBoard(refLate);

      const earlyDueDates = seedEarly.tasks.map((t) => t.dueDate).filter((d) => d !== null);
      const lateDueDates = seedLate.tasks.map((t) => t.dueDate).filter((d) => d !== null);
      expect(earlyDueDates).not.toEqual(lateDueDates);

      const lateStatuses = new Set(
        seedLate.tasks.map((t) => getDueDateEvaluation(t.dueDate, refLate).status),
      );
      expect(lateStatuses.has('on_track')).toBe(true);
      expect(lateStatuses.has('due_soon') || lateStatuses.has('overdue')).toBe(true);
    });

    it('T2-42: resetDemo recovers cleanly even when storage currently holds corrupt data', () => {
      const mem = createMemoryStorage({
        [BOARD_STORAGE_KEY]: 'not-valid-json{{{',
      });
      const fixedRef = new Date('2026-11-27T12:00:00.000Z');
      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        referenceDate: () => fixedRef,
      });

      const resetRes = repo.resetDemo(fixedRef);
      expect(resetRes.ok).toBe(true);

      const reloaded = repo.load();
      expect(reloaded.status).toBe('loaded');
      expect(reloaded.board.tasks).toHaveLength(7);
    });

    it('T2-43: resetDemo surfaces storage error cleanly without throwing when setItem fails', () => {
      const quotaStorage = createFailingStorage({
        onSetItem: () => {
          const err = new Error('Quota exceeded');
          err.name = 'QuotaExceededError';
          throw err;
        },
      });
      const repo = createLocalStorageBoardRepository({ storage: quotaStorage });

      const result = repo.resetDemo(new Date('2026-11-27T12:00:00.000Z'));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('STORAGE_QUOTA_EXCEEDED');
      }
    });

    it('T2-44: ensures every task and subtask in createSeedBoard passes domain validators', () => {
      const seed = createSeedBoard(new Date('2026-11-27T12:00:00.000Z'));

      for (const task of seed.tasks) {
        expect(isValidColumnId(task.columnId)).toBe(true);
        expect(isValidPriority(task.priority)).toBe(true);
        expect(validateTaskTitle(task.title).ok).toBe(true);
        expect(validateDescription(task.description).ok).toBe(true);
        expect(validateTags(task.tags).ok).toBe(true);
        expect(validateDueDate(task.dueDate).ok).toBe(true);
        for (const sub of task.subtasks) {
          expect(validateSubtaskTitle(sub.title).ok).toBe(true);
        }
      }
    });

    it('T2-45: rejects unknown/future schema versions and recovers via repository load()', () => {
      const validBoard = createBoard();
      for (const futureVersion of [3, 99, 999]) {
        const err = unwrapErr(
          migrateBoardPayload({
            schemaVersion: futureVersion,
            updatedAt: '2026-11-27T12:00:00.000Z',
            board: validBoard,
          }),
        );
        expect(err.code).toBe('UNSUPPORTED_SCHEMA_VERSION');
      }

      const mem = createMemoryStorage({
        [BOARD_STORAGE_KEY]: JSON.stringify({
          schemaVersion: 99,
          updatedAt: '2026-11-27T12:00:00.000Z',
          board: validBoard,
        }),
      });
      const repo = createLocalStorageBoardRepository({ storage: mem.adapter });
      const loaded = repo.load();
      expect(loaded.status).toBe('recovered_from_corruption');
      expect(loaded.board.tasks).toHaveLength(7);
    });

    it('T2-46: rejects negative, zero, non-integer, NaN, and non-numeric schemaVersion values', () => {
      const validBoard = createBoard();
      for (const badVersion of [-1, 0, 1.5, '2', Number.NaN, null]) {
        const err = unwrapErr(
          migrateBoardPayload({
            schemaVersion: badVersion,
            updatedAt: '2026-11-27T12:00:00.000Z',
            board: validBoard,
          }),
        );
        expect(['UNSUPPORTED_SCHEMA_VERSION', 'INVALID_SCHEMA']).toContain(err.code);
      }
    });

    it('T2-47: rejects primitive, null, undefined, and array roots across guards and migrateBoardPayload', () => {
      for (const root of [null, undefined, 42, 'str', []]) {
        expect(isSubtask(root)).toBe(false);
        expect(isColumnDefinition(root)).toBe(false);
        expect(isTask(root)).toBe(false);
        expect(isBoardState(root)).toBe(false);
        expect(isPersistedBoardEnvelope(root)).toBe(false);
        expect(isExportedBoardEnvelope(root)).toBe(false);

        const err = unwrapErr(migrateBoardPayload(root));
        expect(err.code).toBe('INVALID_SCHEMA');
      }
    });

    it('T2-48: rejects tasks with invalid dueDate, invalid priority, or >10 tags', () => {
      const badDueDate = makeTask({ id: 't-date', dueDate: '2026-02-30' });
      const badPriority = { ...makeTask({ id: 't-prio' }), priority: 'critical' };
      const tooManyTags = makeTask({
        id: 't-tags',
        tags: Array.from({ length: 11 }, (_, i) => `t-${i}`),
      });

      for (const badTask of [badDueDate, badPriority, tooManyTags]) {
        expect(isTask(badTask)).toBe(false);
        const badBoard = { columns: createBoard().columns, tasks: [badTask] };
        expect(isBoardState(badBoard)).toBe(false);
        expect(
          unwrapErr(
            migrateBoardPayload({
              schemaVersion: CURRENT_SCHEMA_VERSION,
              updatedAt: '2026-11-27T12:00:00.000Z',
              board: badBoard,
            }),
          ).code,
        ).toBe('INVALID_SCHEMA');
      }
    });

    it('T2-49: rejects duplicate task IDs, duplicate subtask IDs, and duplicate column IDs in isBoardState', () => {
      const defaultCols = createBoard().columns;

      const dupTasks = {
        columns: defaultCols,
        tasks: [makeTask({ id: 'dup-id', order: 0 }), makeTask({ id: 'dup-id', order: 1 })],
      };
      expect(isBoardState(dupTasks)).toBe(false);

      const dupSubtasks = {
        columns: defaultCols,
        tasks: [
          makeTask({
            id: 't-1',
            subtasks: [
              { id: 'sub-dup', title: 'A', completed: false },
              { id: 'sub-dup', title: 'B', completed: true },
            ],
          }),
        ],
      };
      expect(isBoardState(dupSubtasks)).toBe(false);

      const dupColumns = {
        columns: [defaultCols[0], defaultCols[0], defaultCols[2], defaultCols[3]],
        tasks: [],
      };
      expect(isBoardState(dupColumns)).toBe(false);
    });

    it('T2-50: rejects missing required columns or invalid column wipLimit in isBoardState', () => {
      const defaultCols = createBoard().columns;

      const missingCol = {
        columns: defaultCols.filter((c) => c.id !== 'in_review'),
        tasks: [],
      };
      expect(isBoardState(missingCol)).toBe(false);

      const zeroWipCol = {
        columns: defaultCols.map((c) => (c.id === 'in_progress' ? { ...c, wipLimit: 0 } : c)),
        tasks: [],
      };
      expect(isBoardState(zeroWipCol)).toBe(false);
    });

    it('T2-51: rejects malformed v0 and v1 migration payloads', () => {
      const badV0NonArray = unwrapErr(migrateBoardPayload({ tasks: 'not-an-array' }));
      expect(['INVALID_SCHEMA', 'MIGRATION_FAILED']).toContain(badV0NonArray.code);

      const badV0EmptyTitle = unwrapErr(
        migrateBoardPayload({ tasks: [{ id: '1', title: '' }] }),
      );
      expect(['INVALID_SCHEMA', 'MIGRATION_FAILED']).toContain(badV0EmptyTitle.code);

      const badV1Board = unwrapErr(
        migrateBoardPayload({
          schemaVersion: 1,
          updatedAt: '2026-11-27T12:00:00.000Z',
          board: { columns: 'bad', tasks: [] },
        }),
      );
      expect(['INVALID_SCHEMA', 'MIGRATION_FAILED']).toContain(badV1Board.code);
    });

    it('T2-52: rejects empty, whitespace-only, malformed, and truncated JSON strings', () => {
      for (const raw of ['', '   ', '{bad json', '{"app":"kanbam"']) {
        expect(unwrapErr(importBoardFromJson(raw)).code).toBe('INVALID_JSON');
      }
    });

    it('T2-53: rejects missing or mismatched app identifier on import', () => {
      const board = createBoard();
      const wrongApp = JSON.stringify({
        app: 'other-app',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt: '2026-11-27T12:00:00.000Z',
        board,
      });
      const missingApp = JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt: '2026-11-27T12:00:00.000Z',
        board,
      });

      expect(unwrapErr(importBoardFromJson(wrongApp)).code).toBe('INVALID_SCHEMA');
      expect(unwrapErr(importBoardFromJson(missingApp)).code).toBe('INVALID_SCHEMA');
    });

    it('T2-54: rejects unsupported, future, negative, and non-integer schemaVersion on import', () => {
      const board = createBoard();
      for (const badVersion of [3, -1, 2.5]) {
        const raw = JSON.stringify({
          app: 'kanbam',
          schemaVersion: badVersion,
          exportedAt: '2026-11-27T12:00:00.000Z',
          board,
        });
        expect(unwrapErr(importBoardFromJson(raw)).code).toBe('UNSUPPORTED_SCHEMA_VERSION');
      }
    });

    it('T2-55: rejects valid JSON envelope containing tampered task, invalid date, or duplicate IDs', () => {
      const baseCols = createBoard().columns;
      const payloads = [
        {
          app: 'kanbam',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          exportedAt: '2026-11-27T12:00:00.000Z',
          board: { columns: baseCols, tasks: [makeTask({ id: 't-1', title: '   ' })] },
        },
        {
          app: 'kanbam',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          exportedAt: '2026-11-27T12:00:00.000Z',
          board: { columns: baseCols, tasks: [makeTask({ id: 't-1', dueDate: '2026-02-30' })] },
        },
        {
          app: 'kanbam',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          exportedAt: '2026-11-27T12:00:00.000Z',
          board: {
            columns: baseCols,
            tasks: [makeTask({ id: 'dup', order: 0 }), makeTask({ id: 'dup', order: 1 })],
          },
        },
      ];

      for (const payload of payloads) {
        expect(unwrapErr(importBoardFromJson(JSON.stringify(payload))).code).toBe('INVALID_SCHEMA');
      }
    });

    it('T2-56: leaves existing repository state completely untouched after failed JSON import', () => {
      const mem = createMemoryStorage();
      const repo = createLocalStorageBoardRepository({ storage: mem.adapter });
      const savedBoard = unwrapOk(
        createTask(createBoard(), {
          title: 'Trabajo guardado',
          columnId: 'todo',
          priority: 'high',
        }),
      );
      expect(repo.save(savedBoard).ok).toBe(true);

      const failedImport = importBoardFromJson('{"app":"kanbam","schemaVersion":99}');
      expect(failedImport.ok).toBe(false);

      const loaded = repo.load();
      expect(loaded.status).toBe('loaded');
      expect(loaded.board).toEqual(savedBoard);
    });
});
