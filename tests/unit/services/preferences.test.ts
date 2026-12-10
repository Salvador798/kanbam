import { describe, expect, it } from 'vitest';
import {
  PREFERENCES_KEY_PREFIX,
  createLocalStoragePreferences,
} from '../../../src/services/index.ts';
import type { SavedView } from '../../../src/stores/index.ts';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const view: SavedView = {
  id: 'v1',
  name: 'Urgentes',
  filters: { search: 'x', priority: 'high', labelId: 'all', dueStatus: 'overdue', blocked: 'all' },
  view: 'list',
  sort: { key: 'dueDate', direction: 'asc' },
};

describe('createLocalStoragePreferences', () => {
  it('round-trips views and last view under the kanbam:prefs: prefix, per board', () => {
    const storage = fakeStorage();
    const prefs = createLocalStoragePreferences(storage);
    prefs.saveViews('b1', [view]);
    prefs.saveLastView('b1', 'calendar');
    expect(prefs.loadViews('b1')).toEqual([view]);
    expect(prefs.loadViews('b2')).toEqual([]);
    expect(prefs.loadLastView('b1')).toBe('calendar');
    expect(prefs.loadLastView('b2')).toBeNull();
    expect([...storage.data.keys()].every((key) => key.startsWith(PREFERENCES_KEY_PREFIX))).toBe(true);
    expect(PREFERENCES_KEY_PREFIX).toBe('kanbam:prefs:');
  });

  it('accepts the metrics view and still reads older stored values', () => {
    const prefs = createLocalStoragePreferences(fakeStorage());
    prefs.saveLastView('b1', 'metrics');
    expect(prefs.loadLastView('b1')).toBe('metrics');
    prefs.saveViews('b1', [{ ...view, view: 'metrics' }]);
    expect(prefs.loadViews('b1')[0]?.view).toBe('metrics');
    const old = createLocalStoragePreferences(fakeStorage({ [`${PREFERENCES_KEY_PREFIX}last:b1`]: '"list"' }));
    expect(old.loadLastView('b1')).toBe('list');
  });

  it('rejects malformed payloads and drops unknown keys', () => {
    const prefs = createLocalStoragePreferences(
      fakeStorage({
        [`${PREFERENCES_KEY_PREFIX}views:b1`]: JSON.stringify([
          { ...view, extra: 1, filters: { ...view.filters, evil: true } },
          { ...view, id: 'v2', name: '' },
          { ...view, id: 'v3', view: 'kanban' },
          { ...view, id: 'v4', filters: { search: 1 } },
          { ...view, id: 'v5', sort: { key: 'nope', direction: 'asc' } },
          { ...view, id: 'v1', name: 'dup' },
          'junk',
          null,
        ]),
        [`${PREFERENCES_KEY_PREFIX}views:b2`]: '{not json',
        [`${PREFERENCES_KEY_PREFIX}views:b3`]: '{"a":1}',
        [`${PREFERENCES_KEY_PREFIX}last:b1`]: '"nonsense"',
      }),
    );
    const loaded = prefs.loadViews('b1');
    expect(loaded.map((item) => item.id)).toEqual(['v1', 'v5']);
    expect(loaded[0]).toEqual(view);
    expect(loaded[1]?.sort).toBeUndefined();
    expect(prefs.loadViews('b2')).toEqual([]);
    expect(prefs.loadViews('b3')).toEqual([]);
    expect(prefs.loadLastView('b1')).toBeNull();
  });

  it('never throws when storage fails, and falls back to memory without storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const prefs = createLocalStoragePreferences(broken);
    expect(() => prefs.saveViews('b', [view])).not.toThrow();
    expect(prefs.loadViews('b')).toEqual([]);
    expect(prefs.loadLastView('b')).toBeNull();
    expect(() => prefs.saveActiveBoardId('b')).not.toThrow();
    expect(prefs.loadActiveBoardId()).toBeNull();

    const memory = createLocalStoragePreferences(null);
    memory.saveViews('b', [view]);
    memory.saveLastView('b', 'list');
    expect(memory.loadViews('b')).toEqual([view]);
    expect(memory.loadLastView('b')).toBe('list');
  });

  it('keeps the active board id per account under kanbam:active-board:<userId>', () => {
    const storage = fakeStorage();
    const mine = createLocalStoragePreferences(storage, 'user-1');
    expect(mine.loadActiveBoardId()).toBeNull();
    mine.saveActiveBoardId('b2');
    expect(storage.data.get('kanbam:active-board:user-1')).toBe('b2');
    expect(mine.loadActiveBoardId()).toBe('b2');
    expect(createLocalStoragePreferences(storage, 'user-2').loadActiveBoardId()).toBeNull();
  });
});
