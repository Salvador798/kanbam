import { describe, expect, it } from 'vitest';
import { createLocalStorageSidebarPreference } from '../../../src/services/index.ts';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('createLocalStorageSidebarPreference', () => {
  it('defaults to expanded', () => {
    expect(createLocalStorageSidebarPreference(fakeStorage()).loadCollapsed()).toBe(false);
  });

  it('round-trips the collapsed state', () => {
    const storage = fakeStorage();
    createLocalStorageSidebarPreference(storage).saveCollapsed(true);
    expect(createLocalStorageSidebarPreference(storage).loadCollapsed()).toBe(true);
    createLocalStorageSidebarPreference(storage).saveCollapsed(false);
    expect(createLocalStorageSidebarPreference(storage).loadCollapsed()).toBe(false);
  });

  it('degrades to expanded when storage is missing or throws', () => {
    expect(createLocalStorageSidebarPreference(null).loadCollapsed()).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const preference = createLocalStorageSidebarPreference(broken);
    expect(preference.loadCollapsed()).toBe(false);
    expect(() => preference.saveCollapsed(true)).not.toThrow();
  });
});
