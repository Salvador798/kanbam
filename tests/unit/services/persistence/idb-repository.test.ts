import { describe, expect, it } from 'vitest';
import type { WorkspacePersistence } from '../../../../src/services/ports.ts';
import type { Workspace } from '../../../../src/domain/model.ts';
import { createIdbWorkspaceRepository } from '../../../../src/services/persistence/idb-repository.ts';
import { createMemoryWorkspaceRepository } from '../../../../src/services/persistence/memory-repository.ts';
import { DB_NAME, STORE_BOARDS, STORE_EVENTS, STORE_META, openDatabase, runTransaction } from '../../../../src/services/persistence/idb.ts';
import { isWorkspace } from '../../../../src/services/persistence/guards-v3.ts';
import { BOARD_STORAGE_KEY, LEGACY_BOARD_STORAGE_KEY } from '../../../../src/services/persistence/v2/schema.ts';
import type { StorageAdapter } from '../../../../src/services/persistence/v2/storage.ts';
import { FIXED_NOW, emptyBoard } from '../../../support/v3.ts';
import { newFactory } from './idb-support.ts';
import persistedTagged from '../../../fixtures/v2/persisted-tagged.json';
import legacyMvp from '../../../fixtures/v2/legacy-mvp.json';

function ids(): () => string {
  let n = 0;
  return () => `g-${(n += 1)}`;
}

function memoryStorage(initial: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function repo(factory: IDBFactory | null, storage: StorageAdapter | null): WorkspacePersistence {
  return createIdbWorkspaceRepository({ indexedDB: factory, storage, clock: () => FIXED_NOW, newId: ids() });
}

async function readMeta(factory: IDBFactory): Promise<unknown> {
  const db = await openDatabase(factory);
  const meta = await runTransaction<unknown>(db, [STORE_META], 'readonly', (scope, done) => {
    scope.get(STORE_META, 'workspace', done);
  });
  db.close();
  return meta;
}

async function countRows(factory: IDBFactory, store: string): Promise<number> {
  const db = await openDatabase(factory);
  const total = await runTransaction<number>(db, [store], 'readonly', (scope, done) => {
    scope.getAll(store, (rows) => done(rows.length));
  });
  db.close();
  return total;
}

describe('idb repository: load paths', () => {
  it('seeds when IndexedDB and localStorage are both empty, and persists it', async () => {
    const factory = newFactory();
    const first = await repo(factory, memoryStorage()).load();
    expect(first.warning).toBeUndefined();
    expect(isWorkspace(first.workspace)).toBe(true);
    expect(await readMeta(factory)).toMatchObject({ schemaVersion: 3 });
    expect(await countRows(factory, STORE_BOARDS)).toBe(1);
    const second = await repo(factory, memoryStorage()).load();
    expect(second.workspace).toEqual(first.workspace);
  });

  it('migrates kanbam:board from localStorage in one transaction and keeps the key', async () => {
    const factory = newFactory();
    const raw = JSON.stringify(persistedTagged);
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: raw });
    const { workspace, warning } = await repo(factory, storage).load();
    expect(warning).toBeUndefined();
    expect(workspace.boards[0]?.id).toBe('board-default');
    expect(workspace.boards[0]?.tasks).toHaveLength(4);
    expect(await readMeta(factory)).toMatchObject({ schemaVersion: 3, migratedFrom: 'localStorage' });
    expect(await countRows(factory, STORE_EVENTS)).toBe(5);
    expect(storage.data.get(BOARD_STORAGE_KEY)).toBe(raw);
  });

  it('migrates the MVP key when kanbam:board is absent and keeps both keys untouched', async () => {
    const raw = JSON.stringify(legacyMvp);
    const storage = memoryStorage({ [LEGACY_BOARD_STORAGE_KEY]: raw });
    const { workspace, warning } = await repo(newFactory(), storage).load();
    expect(workspace.boards[0]?.tasks).toHaveLength(2);
    expect(warning).toMatch(/1 tarea/);
    expect(storage.data.get(LEGACY_BOARD_STORAGE_KEY)).toBe(raw);
  });

  it('ignores localStorage once meta exists', async () => {
    const factory = newFactory();
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedTagged) });
    const first = await repo(factory, storage).load();
    storage.data.set(BOARD_STORAGE_KEY, JSON.stringify({ ...persistedTagged, board: { ...persistedTagged.board, tasks: [] } }));
    const second = await repo(factory, storage).load();
    expect(second.workspace).toEqual(first.workspace);
    expect(second.workspace.boards[0]?.tasks).toHaveLength(4);
  });

  it('falls back to the seed with a warning when kanbam:board is corrupt, preserving it', async () => {
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: '{not json' });
    const { workspace, warning } = await repo(newFactory(), storage).load();
    expect(isWorkspace(workspace)).toBe(true);
    expect(warning).toMatch(/dañados/);
    expect(storage.data.get(BOARD_STORAGE_KEY)).toBe('{not json');
  });

  it('runs from migrated memory with a warning and writes no meta when the transaction fails', async () => {
    const factory = newFactory();
    await blockBoardWrites(factory);
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedTagged) });
    const { workspace, warning } = await repo(factory, storage).load();
    expect(workspace.boards[0]?.tasks).toHaveLength(4);
    expect(warning).toMatch(/migrado/);
    expect(await readMeta(factory)).toBeUndefined();
    expect(await countRows(factory, STORE_EVENTS)).toBe(0);
    expect(storage.data.has(BOARD_STORAGE_KEY)).toBe(true);
  });

  it('retries the migration inside the next successful commit', async () => {
    const factory = newFactory();
    await blockBoardWrites(factory);
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedTagged) });
    const repository = repo(factory, storage);
    const { workspace } = await repository.load();
    await unblockBoardWrites(factory);
    const board = workspace.boards[0];
    if (board === undefined) throw new Error('expected a board');
    const result = await repository.commit({
      putBoards: [{ ...board, rev: 1, name: 'Tras migrar' }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [board.id]: 0 },
    });
    expect(result.ok).toBe(true);
    expect(await readMeta(factory)).toMatchObject({ migratedFrom: 'localStorage' });
    const reloaded = await repo(factory, memoryStorage()).load();
    expect(reloaded.workspace.boards.find((b) => b.id === 'board-default')?.name).toBe('Tras migrar');
    const events = await repository.loadEvents('board-default');
    expect(events.ok && events.value.filter((e) => e.origin === 'migration')).toHaveLength(5);
  });

  it('recovers from corrupt stored boards with the seed and overwrites on the first commit', async () => {
    const factory = newFactory();
    await repo(factory, memoryStorage()).load();
    const db = await openDatabase(factory);
    await runTransaction(db, [STORE_BOARDS], 'readwrite', (scope) => {
      scope.put(STORE_BOARDS, { id: 'broken', nope: true });
    });
    db.close();
    const repository = repo(factory, memoryStorage());
    const { workspace, warning } = await repository.load();
    expect(warning).toBe(
      'Los datos guardados estaban dañados. Se cargó el tablero de demostración y se guardó una copia de respaldo.',
    );
    expect(isWorkspace(workspace)).toBe(true);
    const board = workspace.boards[0];
    if (board === undefined) throw new Error('expected a board');
    const result = await repository.commit({
      putBoards: [{ ...board, rev: 1 }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [board.id]: 0 },
    });
    expect(result.ok).toBe(true);
    const healthy = await repo(factory, memoryStorage()).load();
    expect(healthy.warning).toBeUndefined();
    expect(healthy.workspace.boards.some((b) => b.id === 'broken')).toBe(false);
    const quarantined = await readQuarantine(factory);
    expect(quarantined).toHaveLength(1);
    expect(quarantined[0]?.key).toMatch(/^quarantine:\d{4}-\d{2}-\d{2}T/);
    expect(quarantined[0]?.value).toMatchObject({
      reason: expect.any(String),
      boards: expect.arrayContaining([{ id: 'broken', nope: true }]),
      meta: expect.objectContaining({ schemaVersion: 3 }),
    });
  });

  it('keeps the raw records in quarantine when replaceAll runs before any commit', async () => {
    const factory = newFactory();
    await repo(factory, memoryStorage()).load();
    const db = await openDatabase(factory);
    await runTransaction(db, [STORE_BOARDS], 'readwrite', (scope) => {
      scope.put(STORE_BOARDS, { id: 'broken' });
    });
    db.close();
    const repository = repo(factory, memoryStorage());
    const { workspace } = await repository.load();
    expect((await repository.replaceAll(workspace, [])).ok).toBe(true);
    expect(await readQuarantine(factory)).toHaveLength(1);
  });

  it('does not quarantine anything for healthy data', async () => {
    const factory = newFactory();
    await repo(factory, memoryStorage()).load();
    await repo(factory, memoryStorage()).load();
    expect(await readQuarantine(factory)).toEqual([]);
  });

  it('never deletes an unreadable kanbam:board during migration', async () => {
    const corrupt = '{"schemaVersion":2,"board":';
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: corrupt });
    const repository = repo(newFactory(), storage);
    await repository.load();
    await repository.load();
    expect(storage.data.get(BOARD_STORAGE_KEY)).toBe(corrupt);
  });
});

describe('idb repository: fallbacks', () => {
  it('uses memory with a persistent warning when indexedDB is null', async () => {
    const repository = repo(null, memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedTagged) }));
    const first = await repository.load();
    expect(first.warning).toMatch(/no está disponible/);
    expect(first.workspace.boards[0]?.tasks).toHaveLength(4);
    expect((await repository.load()).warning).toMatch(/no está disponible/);
    const board = first.workspace.boards[0];
    if (board === undefined) throw new Error('expected a board');
    const committed = await repository.commit({
      putBoards: [{ ...board, rev: 1 }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [board.id]: 0 },
    });
    expect(committed.ok).toBe(true);
  });

  it('seeds in memory when indexedDB is null and localStorage is unreadable', async () => {
    const { workspace, warning } = await repo(null, null).load();
    expect(isWorkspace(workspace)).toBe(true);
    expect(warning).toBeDefined();
  });

  it('falls back to memory when opening the database throws', async () => {
    const broken = {
      open: () => {
        throw new Error('denied');
      },
    } as unknown as IDBFactory;
    const { workspace, warning } = await repo(broken, null).load();
    expect(isWorkspace(workspace)).toBe(true);
    expect(warning).toMatch(/No se pudo abrir/);
  });
});

describe('idb repository: concurrent tabs', () => {
  it('rejects the second writer with STALE and keeps the first write', async () => {
    const factory = newFactory();
    const tabA = repo(factory, null);
    const tabB = repo(factory, null);
    const [a, b] = await Promise.all([tabA.load(), tabB.load()]);
    const board = a.workspace.boards[0];
    const sameBoard = b.workspace.boards[0];
    if (board === undefined || sameBoard === undefined) throw new Error('expected boards');
    const first = await tabA.commit({
      putBoards: [{ ...board, rev: 1, name: 'A' }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [board.id]: 0 },
    });
    const second = await tabB.commit({
      putBoards: [{ ...sameBoard, rev: 1, name: 'B' }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [sameBoard.id]: 0 },
    });
    expect(first.ok).toBe(true);
    expect(!second.ok && second.error.code).toBe('STALE');
    const final = await repo(factory, null).load();
    expect(final.workspace.boards[0]?.name).toBe('A');
  });
});

describe('idb repository: persistence round trip', () => {
  it('keeps board order, active board and all fields across instances', async () => {
    const factory = newFactory();
    const first = repo(factory, null);
    const { workspace } = await first.load();
    const extra = emptyBoard({ id: 'second', name: 'Segundo' });
    await first.commit({ putBoards: [extra], deleteBoardIds: [], events: [], expectedRevs: {}, activeBoardId: 'second' });
    const reloaded = await repo(factory, null).load();
    const expected: Workspace = {
      boards: [...workspace.boards, extra],
      activeBoardId: 'second',
    };
    expect(reloaded.workspace).toEqual(expected);
  });

  it('falls back to a non-archived board when the stored active board is archived', async () => {
    const factory = newFactory();
    const first = repo(factory, null);
    const { workspace } = await first.load();
    const original = workspace.boards[0];
    if (original === undefined) throw new Error('expected a board');
    await first.commit({ putBoards: [emptyBoard({ id: 'b2' })], deleteBoardIds: [], events: [], expectedRevs: {} });
    await first.commit({
      putBoards: [{ ...original, rev: 1, archivedAt: FIXED_NOW }],
      deleteBoardIds: [],
      events: [],
      expectedRevs: { [original.id]: 0 },
      activeBoardId: 'b2',
    });
    const reloaded = await repo(factory, null).load();
    expect(reloaded.workspace.activeBoardId).toBe('b2');
  });
});

describe('memory repository (test fake)', () => {
  it('starts from an injected workspace and records commits', async () => {
    const board = emptyBoard();
    const memory = createMemoryWorkspaceRepository({
      clock: () => FIXED_NOW,
      newId: ids(),
      initial: { workspace: { boards: [board], activeBoardId: board.id } },
    });
    const loaded = await memory.load();
    expect(loaded.workspace.boards).toEqual([board]);
    const change = { putBoards: [{ ...board, rev: 1 }], deleteBoardIds: [], events: [], expectedRevs: { [board.id]: 0 } };
    expect((await memory.commit(change)).ok).toBe(true);
    expect(memory.commits).toEqual([change]);
    expect((await memory.commit(change)).ok).toBe(false);
  });

  it('can inject a failure for the next write only', async () => {
    const memory = createMemoryWorkspaceRepository({ clock: () => FIXED_NOW, newId: ids(), storage: null });
    const { workspace } = await memory.load();
    memory.failNext({ code: 'QUOTA', message: 'lleno' });
    const failed = await memory.replaceAll(workspace, []);
    expect(!failed.ok && failed.error.code).toBe('QUOTA');
    expect((await memory.replaceAll(workspace, [])).ok).toBe(true);
  });
});

/**
 * Plants a unique index on a pre-existing `boards` store so that writing the migrated board
 * (named "Mi tablero") violates a constraint and aborts the whole transaction.
 */
async function blockBoardWrites(factory: IDBFactory): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(STORE_META);
      const boards = db.createObjectStore(STORE_BOARDS, { keyPath: 'id' });
      boards.createIndex('uniqueName', 'name', { unique: true });
      boards.put({ id: 'squatter', name: 'Mi tablero' });
      const events = db.createObjectStore(STORE_EVENTS, { autoIncrement: true });
      events.createIndex('byBoard', ['boardId', 'at']);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

async function unblockBoardWrites(factory: IDBFactory): Promise<void> {
  const db = await openDatabase(factory);
  await runTransaction(db, [STORE_BOARDS], 'readwrite', (scope) => {
    scope.delete(STORE_BOARDS, 'squatter');
  });
  db.close();
}

async function readQuarantine(factory: IDBFactory): Promise<{ key: string; value: unknown }[]> {
  const db = await openDatabase(factory);
  const keys = await new Promise<string[]>((resolve, reject) => {
    const request = db.transaction(STORE_META, 'readonly').objectStore(STORE_META).getAllKeys();
    request.onsuccess = () => resolve(request.result.map(String));
    request.onerror = () => reject(request.error);
  });
  const rows = await Promise.all(
    keys
      .filter((key) => key.startsWith('quarantine:'))
      .map((key) =>
        runTransaction<unknown>(db, [STORE_META], 'readonly', (scope, done) => {
          scope.get(STORE_META, key, done);
        }).then((value) => ({ key, value })),
      ),
  );
  db.close();
  return rows;
}
