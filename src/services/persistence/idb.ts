// Tiny promise wrapper over IndexedDB.
//
// IndexedDB transactions auto-commit as soon as control returns to the event loop with no pending
// request, so awaiting a non-IDB promise inside a transaction silently splits it. To make that
// impossible, `runTransaction` takes a *synchronous* `work` function that only queues requests;
// reads deliver their results through callbacks that run inside the transaction.
import type { PortError, PortErrorCode } from '../application/ports.ts';

export const DB_NAME = 'kanbam';
export const DB_VERSION = 1;
export const STORE_META = 'meta';
export const STORE_BOARDS = 'boards';
export const STORE_EVENTS = 'events';
export const INDEX_EVENTS_BY_BOARD = 'byBoard';

/** Aborts a transaction on purpose, carrying the port error code to report. */
export class IdbAbortError extends Error {
  readonly code: PortErrorCode;

  constructor(code: PortErrorCode, message: string) {
    super(message);
    this.name = 'IdbAbortError';
    this.code = code;
  }
}

export interface TxScope {
  get<T>(store: string, key: IDBValidKey, onResult: (value: T | undefined) => void): void;
  getAll(store: string, onResult: (values: readonly unknown[]) => void): void;
  getAllByBoard(store: string, boardId: string, onResult: (values: readonly unknown[]) => void): void;
  put(store: string, value: unknown, key?: IDBValidKey): void;
  add(store: string, value: unknown, key?: IDBValidKey): void;
  delete(store: string, key: IDBValidKey): void;
  clear(store: string): void;
  deleteByBoard(store: string, boardId: string): void;
  abort(reason: Error): void;
}

export function openDatabase(factory: IDBFactory, name: string = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_BOARDS)) {
        db.createObjectStore(STORE_BOARDS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EVENTS)) {
        const events = db.createObjectStore(STORE_EVENTS, { autoIncrement: true });
        events.createIndex(INDEX_EVENTS_BY_BOARD, ['boardId', 'at']);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

function boardRange(boardId: string): IDBKeyRange {
  return IDBKeyRange.bound([boardId, ''], [boardId, '￿']);
}

function createScope(tx: IDBTransaction, fail: (error: Error) => void): TxScope {
  const watch = <T>(request: IDBRequest<T>, onResult?: (value: T) => void): void => {
    request.onsuccess = () => {
      try {
        onResult?.(request.result);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    };
  };
  return {
    get: (store, key, onResult) => watch(tx.objectStore(store).get(key), onResult),
    getAll: (store, onResult) => watch(tx.objectStore(store).getAll(), onResult),
    getAllByBoard: (store, boardId, onResult) =>
      watch(tx.objectStore(store).index(INDEX_EVENTS_BY_BOARD).getAll(boardRange(boardId)), onResult),
    put: (store, value, key) => watch(tx.objectStore(store).put(value, key)),
    add: (store, value, key) => watch(tx.objectStore(store).add(value, key)),
    delete: (store, key) => watch(tx.objectStore(store).delete(key)),
    clear: (store) => watch(tx.objectStore(store).clear()),
    deleteByBoard: (store, boardId) => {
      const request = tx
        .objectStore(store)
        .index(INDEX_EVENTS_BY_BOARD)
        .openKeyCursor(boardRange(boardId));
      const primaryKeys: IDBValidKey[] = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor === null) {
          const target = tx.objectStore(store);
          primaryKeys.forEach((primaryKey) => target.delete(primaryKey));
          return;
        }
        primaryKeys.push(cursor.primaryKey);
        cursor.continue();
      };
    },
    abort: (reason) => fail(reason),
  };
}

function isPromiseLike(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'then') === 'function'
  );
}

/**
 * Runs `work` inside one transaction and resolves with the value passed to `done` once the
 * transaction has committed. Rejects (and rolls everything back) on any request error, thrown
 * error, `scope.abort`, or if `work` returns a promise.
 */
export function runTransaction<T = void>(
  db: IDBDatabase,
  stores: readonly string[],
  mode: IDBTransactionMode,
  work: (scope: TxScope, done: (value: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let result: T | undefined;
    let failure: Error | null = null;
    let tx: IDBTransaction;
    try {
      tx = db.transaction([...stores], mode);
    } catch (error) {
      reject(error);
      return;
    }
    const fail = (error: Error): void => {
      if (failure === null) {
        failure = error;
        try {
          tx.abort();
        } catch {
          // already finished
        }
      }
    };
    tx.oncomplete = () => resolve(result as T);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('IndexedDB transaction aborted'));
    tx.onerror = () => {
      // the abort handler reports it; prevent the error from bubbling as unhandled
    };
    try {
      const returned: unknown = work(createScope(tx, fail), (value) => {
        result = value;
      });
      if (isPromiseLike(returned)) {
        fail(new Error('Transaction work must be synchronous: it returned a promise.'));
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function isQuota(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(String(Reflect.get(error, 'name')))
  );
}

function isUnavailable(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    ['InvalidStateError', 'SecurityError', 'NotFoundError'].includes(String(Reflect.get(error, 'name')))
  );
}

/** Maps any storage failure to the port error shape (Spanish, user-facing message). */
export function toPortError(error: unknown): PortError {
  if (error instanceof IdbAbortError) {
    return { code: error.code, message: error.message };
  }
  if (isQuota(error)) {
    return {
      code: 'QUOTA',
      message: 'No hay espacio suficiente en el almacenamiento del navegador para guardar el tablero.',
    };
  }
  if (isUnavailable(error)) {
    return {
      code: 'UNAVAILABLE',
      message: 'El almacenamiento del navegador no está disponible.',
    };
  }
  return { code: 'WRITE_FAILED', message: 'No se pudo guardar el tablero en el navegador.' };
}
