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
  exportBoardToJson,
} from '../../src/services/persistence/v2/serialization.ts';
import {
  isBoardState,
  isColumnDefinition,
  isExportedBoardEnvelope,
  isPersistedBoardEnvelope,
  isSubtask,
  isTask,
} from '../../src/services/persistence/v2/guards.ts';
import type {
  ExportedBoardEnvelope,
  PersistedBoardEnvelope,
} from '../../src/services/persistence/v2/schema.ts';
import type {
  StorageAdapter,
} from '../../src/services/persistence/v2/storage.ts';
import {
  COLUMN_IDS,
  COLUMN_TITLES,
  DEFAULT_COLUMNS,
  addSubtask,
  createBoard,
  createTask,
  getDueDateEvaluation,
  getTasksByColumn,
  toggleSubtask,
} from './support/v2-domain/index.ts';
import type {
  BoardState,
  ColumnDefinition,
  ColumnId,
  Result,
  Subtask,
  Task,
} from './support/v2-domain/index.ts';

function unwrapOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  return result.value;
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

describe('Tier 1 v2 persistence (relocated)', () => {
  const fixedRef = new Date('2026-11-27T12:00:00.000Z');

    it('T1-32: seeds 7-card Spanish demo board and persists v2 envelope on empty storage', () => {
      const mem = createMemoryStorage();
      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        referenceDate: () => new Date('2026-11-27T12:00:00.000Z'),
        now: () => '2026-11-27T12:00:00.000Z',
      });

      const loaded = repo.load();
      expect(loaded.status).toBe('seeded');
      expect(loaded.board.tasks).toHaveLength(7);

      const rawPersisted = mem.dump()[BOARD_STORAGE_KEY];
      expect(rawPersisted).toBeDefined();
      const parsed: unknown = JSON.parse(rawPersisted ?? '{}');
      expect(isPersistedBoardEnvelope(parsed)).toBe(true);
      if (isPersistedBoardEnvelope(parsed)) {
        expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
        expect(parsed.board).toEqual(loaded.board);
      }
    });

    it('T1-33: performs save and reload round-trip across repository instances', () => {
      const mem = createMemoryStorage();
      const repoA = createLocalStorageBoardRepository({
        storage: mem.adapter,
        now: () => '2026-11-27T13:00:00.000Z',
      });
      const modified = unwrapOk(
        createTask(createBoard(), {
          title: 'Persistir tablero',
          columnId: 'in_progress',
          priority: 'high',
          tags: ['Feature'],
        }),
      );
      const saveResult = repoA.save(modified);
      expect(saveResult.ok).toBe(true);

      const repoB = createLocalStorageBoardRepository({ storage: mem.adapter });
      const reloaded = repoB.load();
      expect(reloaded.status).toBe('loaded');
      expect(reloaded.board).toEqual(modified);
    });

    it('T1-34: respects custom storageKey, now, and referenceDate dependencies', () => {
      const mem = createMemoryStorage();
      const customKey = 'kanbam:custom-e2e';
      const fixedNow = '2026-11-27T14:15:00.000Z';
      const fixedRef = new Date('2026-08-10T10:00:00.000Z');

      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        storageKey: customKey,
        now: () => fixedNow,
        referenceDate: () => fixedRef,
      });

      const loaded = repo.load();
      expect(loaded.status).toBe('seeded');
      expect(mem.dump()[BOARD_STORAGE_KEY]).toBeUndefined();

      const raw = mem.dump()[customKey];
      expect(raw).toBeDefined();
      const parsed: unknown = JSON.parse(raw ?? '{}');
      expect(isPersistedBoardEnvelope(parsed)).toBe(true);
      if (isPersistedBoardEnvelope(parsed)) {
        expect(parsed.updatedAt).toBe(fixedNow);
        expect(parsed.board).toEqual(createSeedBoard(fixedRef));
      }
    });

    it('T1-35: migrates valid v1 payload on load and persists upgraded v2 envelope', () => {
      const v1Board = unwrapOk(
        createTask(createBoard(), {
          title: 'Tarjeta v1 migrada',
          columnId: 'todo',
          priority: 'medium',
          tags: ['Docs'],
        }),
      );
      const v1Payload = {
        schemaVersion: 1,
        updatedAt: '2026-10-01T10:00:00.000Z',
        board: v1Board,
      };
      const mem = createMemoryStorage({
        [BOARD_STORAGE_KEY]: JSON.stringify(v1Payload),
      });

      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        now: () => '2026-11-27T15:00:00.000Z',
      });
      const loaded = repo.load();

      expect(loaded.status).toBe('migrated');
      expect(loaded.board.tasks).toHaveLength(1);
      expect(loaded.board.tasks[0]?.title).toBe('Tarjeta v1 migrada');

      const persisted: unknown = JSON.parse(mem.dump()[BOARD_STORAGE_KEY] ?? '{}');
      expect(isPersistedBoardEnvelope(persisted)).toBe(true);
      if (isPersistedBoardEnvelope(persisted)) {
        expect(persisted.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      }
    });

    it('T1-36: resetDemo replaces custom state with fresh 7-card seed board', () => {
      const mem = createMemoryStorage();
      const fixedRef = new Date('2026-11-27T12:00:00.000Z');
      const repo = createLocalStorageBoardRepository({
        storage: mem.adapter,
        referenceDate: () => fixedRef,
      });

      const custom = unwrapOk(
        createTask(createBoard(), { title: 'Única tarjeta temporal', columnId: 'todo', priority: 'low' }),
      );
      expect(repo.save(custom).ok).toBe(true);
      expect(repo.load().board.tasks).toHaveLength(1);

      const resetResult = repo.resetDemo(fixedRef);
      expect(resetResult.ok).toBe(true);

      const afterReset = repo.load();
      expect(afterReset.status).toBe('loaded');
      expect(afterReset.board.tasks).toHaveLength(7);
      expect(afterReset.board).toEqual(createSeedBoard(fixedRef));
    });

    it('T1-37: createSeedBoard produces exactly 7 valid tasks with unique IDs and contiguous orders', () => {
      const board = createSeedBoard(fixedRef);

      expect(board.tasks).toHaveLength(7);
      expect(isBoardState(board)).toBe(true);

      const uniqueIds = new Set(board.tasks.map((t) => t.id));
      expect(uniqueIds.size).toBe(7);

      for (const columnId of COLUMN_IDS) {
        const colTasks = getTasksByColumn(board, columnId);
        expect(colTasks.map((t) => t.order)).toEqual(colTasks.map((_, idx) => idx));
      }
    });

    it('T1-38: seed covers all 4 workflow columns', () => {
      const board = createSeedBoard(fixedRef);

      for (const columnId of COLUMN_IDS) {
        expect(getTasksByColumn(board, columnId).length).toBeGreaterThanOrEqual(1);
      }
    });

    it('T1-39: seed covers all 3 priorities and multiple tags', () => {
      const board = createSeedBoard(fixedRef);
      const priorities = new Set(board.tasks.map((t) => t.priority));

      expect(priorities.has('low')).toBe(true);
      expect(priorities.has('medium')).toBe(true);
      expect(priorities.has('high')).toBe(true);

      const tasksWithTags = board.tasks.filter((t) => t.tags.length > 0);
      expect(tasksWithTags.length).toBeGreaterThanOrEqual(4);
    });

    it('T1-40: seed includes enriched subtasks with both completed and incomplete states', () => {
      const board = createSeedBoard(fixedRef);
      const allSubtasks = board.tasks.flatMap((t) => t.subtasks);

      expect(allSubtasks.length).toBeGreaterThanOrEqual(4);
      expect(allSubtasks.some((s) => s.completed)).toBe(true);
      expect(allSubtasks.some((s) => !s.completed)).toBe(true);
    });

    it('T1-41: seed covers varied due-date statuses and neutral Spanish copy', () => {
      const board = createSeedBoard(fixedRef);
      const statuses = new Set(
        board.tasks.map((t) => getDueDateEvaluation(t.dueDate, fixedRef).status),
      );

      expect(statuses.size).toBeGreaterThanOrEqual(3);
      expect(statuses.has('on_track')).toBe(true);
      expect(statuses.has('due_soon') || statuses.has('overdue')).toBe(true);

      for (const task of board.tasks) {
        expect(task.title.trim().length).toBeGreaterThan(0);
      }
      const joinedText = board.tasks.map((t) => `${t.title} ${t.description}`).join(' ');
      expect(/[áéíóúñÁÉÍÓÚÑ]|diseñar|implementar|validar|configurar|documentar|pruebas|tablero/i.test(joinedText)).toBe(
        true,
      );
    });

    it('T1-42: verifies CURRENT_SCHEMA_VERSION === 2 and entity runtime type guards', () => {
      expect(CURRENT_SCHEMA_VERSION).toBe(2);

      const subtask: Subtask = { id: 'sub-1', title: 'Revisar tipos', completed: true };
      const column: ColumnDefinition = { id: 'todo', title: 'Por hacer', order: 0, wipLimit: null };
      const task: Task = makeTask({
        id: 'task-1',
        title: 'Validar entidad',
        tags: ['Testing'],
        dueDate: '2026-12-01',
        subtasks: [subtask],
      });
      const board: BoardState = createBoard(DEFAULT_COLUMNS, [task]);

      expect(isSubtask(subtask)).toBe(true);
      expect(isColumnDefinition(column)).toBe(true);
      expect(isTask(task)).toBe(true);
      expect(isBoardState(board)).toBe(true);
    });

    it('T1-43: validates persisted and exported board envelopes', () => {
      const board = createSeedBoard(new Date('2026-11-27T12:00:00.000Z'));
      const persisted: PersistedBoardEnvelope = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: '2026-11-27T12:00:00.000Z',
        board,
      };
      const exported: ExportedBoardEnvelope = {
        app: 'kanbam',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt: '2026-11-27T12:00:00.000Z',
        board,
      };

      expect(isPersistedBoardEnvelope(persisted)).toBe(true);
      expect(isExportedBoardEnvelope(exported)).toBe(true);
    });

    it('T1-44: migrateBoardPayload passes through valid v2 envelope cleanly', () => {
      const board = createSeedBoard(new Date('2026-11-27T12:00:00.000Z'));
      const envelope: PersistedBoardEnvelope = {
        schemaVersion: 2,
        updatedAt: '2026-11-27T12:00:00.000Z',
        board,
      };

      const migrated = unwrapOk(migrateBoardPayload(envelope));
      expect(migrated.schemaVersion).toBe(2);
      expect(migrated.board).toEqual(board);
    });

    it('T1-45: migrateBoardPayload upgrades v1 persisted payload to v2', () => {
      const board = unwrapOk(
        createTask(createBoard(), {
          title: 'Migrar desde v1',
          columnId: 'in_progress',
          priority: 'high',
          tags: ['Refactor'],
          dueDate: '2026-12-10',
        }),
      );
      const v1Payload = {
        schemaVersion: 1,
        updatedAt: '2026-11-01T08:00:00.000Z',
        board,
      };

      const migrated = unwrapOk(migrateBoardPayload(v1Payload));
      expect(migrated.schemaVersion).toBe(2);
      expect(isPersistedBoardEnvelope(migrated)).toBe(true);
      expect(migrated.board.tasks[0]?.title).toBe('Migrar desde v1');
    });

    it('T1-46: migrateBoardPayload upgrades legacy unversioned v0 { tasks } payload to v2', () => {
      const legacyTask = makeTask({
        id: 'legacy-1',
        title: 'Tarea legada v0',
        columnId: 'todo',
        order: 0,
        priority: 'medium',
        tags: ['Docs'],
      });
      const v0Payload = {
        tasks: [legacyTask],
      };

      const migrated = unwrapOk(migrateBoardPayload(v0Payload));
      expect(migrated.schemaVersion).toBe(2);
      expect(migrated.board.columns).toHaveLength(4);
      expect(migrated.board.tasks).toHaveLength(1);
      expect(migrated.board.tasks[0]?.title).toBe('Tarea legada v0');
    });

    it('T1-47: isBoardState validates multi-column board containing subtasks, tags, and due dates', () => {
      let board = createBoard();
      board = unwrapOk(
        createTask(board, {
          title: 'Tarjeta A',
          columnId: 'todo',
          priority: 'low',
          tags: ['UI', 'Docs'],
          dueDate: '2026-12-15',
        }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, taskId, { title: 'Paso 1' }));
      board = unwrapOk(
        createTask(board, {
          title: 'Tarjeta B',
          columnId: 'done',
          priority: 'high',
          tags: ['Testing'],
          dueDate: null,
        }),
      );

      expect(isBoardState(board)).toBe(true);
    });

    it('T1-48: exportBoardToJson produces valid ExportedBoardEnvelope JSON with metadata', () => {
      const board = createSeedBoard(new Date('2026-11-27T12:00:00.000Z'));
      const exportedAt = '2026-11-27T15:00:00.000Z';
      const json = exportBoardToJson(board, exportedAt);
      const parsed: unknown = JSON.parse(json);

      expect(isExportedBoardEnvelope(parsed)).toBe(true);
      if (isExportedBoardEnvelope(parsed)) {
        expect(parsed.app).toBe('kanbam');
        expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
        expect(parsed.exportedAt).toBe(exportedAt);
        expect(parsed.board).toEqual(board);
      }
    });

    it('T1-49: exportBoardToJson -> importBoardFromJson round-trip preserves 7-card seed board', () => {
      const seed = createSeedBoard(new Date('2026-11-27T12:00:00.000Z'));
      const json = exportBoardToJson(seed, '2026-11-27T15:05:00.000Z');
      const imported = unwrapOk(importBoardFromJson(json));

      expect(imported).toEqual(seed);
    });

    it('T1-50: import preserves custom WIP limits, subtasks, tags, priorities, due dates, and order', () => {
      const customColumns: readonly ColumnDefinition[] = [
        { id: 'todo', title: COLUMN_TITLES.todo, order: 0, wipLimit: null },
        { id: 'in_progress', title: COLUMN_TITLES.in_progress, order: 1, wipLimit: 5 },
        { id: 'in_review', title: COLUMN_TITLES.in_review, order: 2, wipLimit: 1 },
        { id: 'done', title: COLUMN_TITLES.done, order: 3, wipLimit: null },
      ];
      let board = createBoard(customColumns);
      board = unwrapOk(
        createTask(board, {
          title: 'Tarjeta compleja',
          description: 'Con subtareas y etiquetas',
          columnId: 'in_progress',
          priority: 'high',
          tags: ['Feature', 'Testing'],
          dueDate: '2026-12-03',
        }),
      );
      const id1 = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, id1, { title: 'Sub A' }));
      board = unwrapOk(addSubtask(board, id1, { title: 'Sub B' }));
      const subA = board.tasks[0]?.subtasks[0]?.id ?? '';
      board = unwrapOk(toggleSubtask(board, id1, subA));
      board = unwrapOk(
        createTask(board, {
          title: 'Segunda en progreso',
          columnId: 'in_progress',
          priority: 'low',
        }),
      );

      const json = exportBoardToJson(board, '2026-11-27T15:10:00.000Z');
      const imported = unwrapOk(importBoardFromJson(json));

      expect(imported).toEqual(board);
      const colIds: readonly ColumnId[] = ['in_progress'];
      expect(getTasksByColumn(imported, colIds[0] ?? 'in_progress').map((t) => t.order)).toEqual([0, 1]);
    });

    it('T1-51: importBoardFromJson supports valid v1 exported envelope via migration', () => {
      const v1Board = unwrapOk(
        createTask(createBoard(), {
          title: 'Respaldo v1',
          columnId: 'done',
          priority: 'medium',
          tags: ['Docs'],
        }),
      );
      const v1Export = {
        app: 'kanbam',
        schemaVersion: 1,
        exportedAt: '2026-10-15T09:00:00.000Z',
        board: v1Board,
      };

      const imported = unwrapOk(importBoardFromJson(JSON.stringify(v1Export)));
      expect(isBoardState(imported)).toBe(true);
      expect(imported.tasks).toHaveLength(1);
      expect(imported.tasks[0]?.title).toBe('Respaldo v1');
    });

    it('T1-52: exportBoardToJson works cleanly without exportedAt argument', () => {
      const board = createBoard();
      const json = exportBoardToJson(board);
      const parsed: unknown = JSON.parse(json);

      expect(isExportedBoardEnvelope(parsed)).toBe(true);
      if (isExportedBoardEnvelope(parsed)) {
        expect(parsed.exportedAt.length).toBeGreaterThan(0);
        expect(Number.isNaN(Date.parse(parsed.exportedAt))).toBe(false);
      }
    });
});
