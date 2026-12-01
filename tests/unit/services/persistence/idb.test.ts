import { describe, expect, it } from 'vitest';
import {
  DB_NAME,
  IdbAbortError,
  STORE_BOARDS,
  STORE_EVENTS,
  STORE_META,
  openDatabase,
  runTransaction,
  toPortError,
} from '../../../../src/services/persistence/idb.ts';
import { newFactory } from './idb-support.ts';

async function count(db: IDBDatabase, store: string): Promise<number> {
  return runTransaction<number>(db, [store], 'readonly', (scope, done) => {
    scope.getAll(store, (rows) => done(rows.length));
  });
}

describe('openDatabase', () => {
  it('creates the v1 schema', async () => {
    const db = await openDatabase(newFactory());
    expect(db.name).toBe(DB_NAME);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual([STORE_BOARDS, STORE_EVENTS, STORE_META]);
    const tx = db.transaction([STORE_BOARDS, STORE_EVENTS], 'readonly');
    expect(tx.objectStore(STORE_BOARDS).keyPath).toBe('id');
    const events = tx.objectStore(STORE_EVENTS);
    expect(events.autoIncrement).toBe(true);
    expect(events.index('byBoard').keyPath).toEqual(['boardId', 'at']);
    db.close();
  });

  it('reopens an existing database without recreating stores', async () => {
    const factory = newFactory();
    const first = await openDatabase(factory);
    await runTransaction(first, [STORE_META], 'readwrite', (scope) => {
      scope.put(STORE_META, { v: 1 }, 'workspace');
    });
    first.close();
    const second = await openDatabase(factory);
    const stored = await runTransaction<unknown>(second, [STORE_META], 'readonly', (scope, done) => {
      scope.get(STORE_META, 'workspace', done);
    });
    expect(stored).toEqual({ v: 1 });
    second.close();
  });
});

describe('runTransaction', () => {
  it('commits writes across several stores atomically', async () => {
    const db = await openDatabase(newFactory());
    await runTransaction(db, [STORE_BOARDS, STORE_EVENTS, STORE_META], 'readwrite', (scope) => {
      scope.put(STORE_BOARDS, { id: 'b1' });
      scope.add(STORE_EVENTS, { boardId: 'b1', at: 'a' });
      scope.put(STORE_META, { ok: true }, 'workspace');
    });
    expect(await count(db, STORE_BOARDS)).toBe(1);
    expect(await count(db, STORE_EVENTS)).toBe(1);
    expect(await count(db, STORE_META)).toBe(1);
    db.close();
  });

  it('leaves nothing written when a request fails mid-transaction', async () => {
    const db = await openDatabase(newFactory());
    await runTransaction(db, [STORE_BOARDS], 'readwrite', (scope) => {
      scope.add(STORE_BOARDS, { id: 'dup' });
    });
    await expect(
      runTransaction(db, [STORE_BOARDS, STORE_EVENTS, STORE_META], 'readwrite', (scope) => {
        scope.put(STORE_BOARDS, { id: 'b2' });
        scope.add(STORE_EVENTS, { boardId: 'b2', at: 'a' });
        scope.add(STORE_BOARDS, { id: 'dup' }); // ConstraintError
        scope.put(STORE_META, { x: 1 }, 'workspace');
      }),
    ).rejects.toBeDefined();
    expect(await count(db, STORE_BOARDS)).toBe(1);
    expect(await count(db, STORE_EVENTS)).toBe(0);
    expect(await count(db, STORE_META)).toBe(0);
    db.close();
  });

  it('rolls back everything on an explicit abort and surfaces its code', async () => {
    const db = await openDatabase(newFactory());
    const failure = await runTransaction(db, [STORE_BOARDS, STORE_META], 'readwrite', (scope) => {
      scope.put(STORE_BOARDS, { id: 'b1' });
      scope.abort(new IdbAbortError('STALE', 'changed elsewhere'));
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(IdbAbortError);
    expect(toPortError(failure).code).toBe('STALE');
    expect(await count(db, STORE_BOARDS)).toBe(0);
    db.close();
  });

  it('supports read-then-write inside the transaction through callbacks', async () => {
    const db = await openDatabase(newFactory());
    await runTransaction(db, [STORE_META], 'readwrite', (scope) => {
      scope.put(STORE_META, { n: 1 }, 'counter');
    });
    await runTransaction(db, [STORE_META], 'readwrite', (scope) => {
      scope.get<{ n: number }>(STORE_META, 'counter', (value) => {
        scope.put(STORE_META, { n: (value?.n ?? 0) + 1 }, 'counter');
      });
    });
    const final = await runTransaction<unknown>(db, [STORE_META], 'readonly', (scope, done) => {
      scope.get(STORE_META, 'counter', done);
    });
    expect(final).toEqual({ n: 2 });
    db.close();
  });

  it('refuses work that returns a promise (no awaiting inside a transaction)', async () => {
    const db = await openDatabase(newFactory());
    const asyncWork = (async () => {
      await Promise.resolve();
    }) as unknown as () => void;
    await expect(
      runTransaction(db, [STORE_BOARDS], 'readwrite', (scope) => {
        scope.put(STORE_BOARDS, { id: 'late' });
        return asyncWork();
      }),
    ).rejects.toThrow(/promise/i);
    expect(await count(db, STORE_BOARDS)).toBe(0);
    db.close();
  });

  it('deletes rows by index range', async () => {
    const db = await openDatabase(newFactory());
    await runTransaction(db, [STORE_EVENTS], 'readwrite', (scope) => {
      scope.add(STORE_EVENTS, { boardId: 'a', at: '1' });
      scope.add(STORE_EVENTS, { boardId: 'a', at: '2' });
      scope.add(STORE_EVENTS, { boardId: 'b', at: '1' });
    });
    await runTransaction(db, [STORE_EVENTS], 'readwrite', (scope) => {
      scope.deleteByBoard(STORE_EVENTS, 'a');
    });
    const rest = await runTransaction<{ boardId: string }[]>(db, [STORE_EVENTS], 'readonly', (scope, done) => {
      scope.getAll(STORE_EVENTS, (rows) => done(rows as { boardId: string }[]));
    });
    expect(rest.map((row) => row.boardId)).toEqual(['b']);
    db.close();
  });

  it('reads rows by board through the byBoard index, ordered by time', async () => {
    const db = await openDatabase(newFactory());
    await runTransaction(db, [STORE_EVENTS], 'readwrite', (scope) => {
      scope.add(STORE_EVENTS, { boardId: 'a', at: '2' });
      scope.add(STORE_EVENTS, { boardId: 'b', at: '1' });
      scope.add(STORE_EVENTS, { boardId: 'a', at: '1' });
    });
    const rows = await runTransaction<{ at: string }[]>(db, [STORE_EVENTS], 'readonly', (scope, done) => {
      scope.getAllByBoard(STORE_EVENTS, 'a', (items) => done(items as { at: string }[]));
    });
    expect(rows.map((row) => row.at)).toEqual(['1', '2']);
    db.close();
  });
});

describe('toPortError', () => {
  it('maps quota errors', () => {
    const quota = new DOMException('full', 'QuotaExceededError');
    expect(toPortError(quota).code).toBe('QUOTA');
  });
  it('maps unknown failures to WRITE_FAILED with a Spanish message', () => {
    const mapped = toPortError(new Error('boom'));
    expect(mapped.code).toBe('WRITE_FAILED');
    expect(mapped.message).toMatch(/guardar/);
  });
});

describe('toPortError availability', () => {
  it('maps closed or blocked storage to UNAVAILABLE', () => {
    expect(toPortError(new DOMException('closed', 'InvalidStateError')).code).toBe('UNAVAILABLE');
    expect(toPortError(new DOMException('denied', 'SecurityError')).code).toBe('UNAVAILABLE');
  });
});
