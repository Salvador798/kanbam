import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

// The infrastructure builds key ranges through the global constructor, as browsers provide it.
Reflect.set(globalThis, 'IDBKeyRange', IDBKeyRange);

export function newFactory(): IDBFactory {
  return new IDBFactory();
}
