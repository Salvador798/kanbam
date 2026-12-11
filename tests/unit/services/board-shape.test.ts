import { describe, expect, it } from 'vitest';
import { createLocalStorageBoardShape, BOARD_SHAPE_KEY } from '../../../src/services/board-shape.ts';
import { serializeBoardShape, shapeFromColumns } from '../../../src/lib/board-shape.ts';
import type { CardShape } from '../../../src/lib/board-shape.ts';
import type { StorageAdapter } from '../../../src/services/storage.ts';

const card: CardShape = { lines: 1, size: 'short', labels: 0, due: false, subtasks: false, description: false, blocked: false };

function memoryStorage(initial: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('local storage board shape', () => {
  it('uses the versioned key', () => {
    expect(BOARD_SHAPE_KEY).toBe('kanbam:board-shape:v2');
  });

  it('saves and loads a shape', () => {
    const storage = memoryStorage();
    const repository = createLocalStorageBoardShape(storage);
    const shape = shapeFromColumns([{ title: 'A', cards: [card, card] }, { title: 'B', cards: [card] }]);
    repository.save(shape);
    expect(storage.data.get(BOARD_SHAPE_KEY)).toBe(serializeBoardShape(shape));
    expect(repository.load()).toEqual(shape);
  });

  it('ignores a v1 snapshot left under the old key', () => {
    const v1 = JSON.stringify({ v: 1, columns: [{ cards: 1, titleLines: [1] }] });
    expect(createLocalStorageBoardShape(memoryStorage({ 'kanbam:board-shape:v1': v1 })).load()).toBeNull();
    expect(createLocalStorageBoardShape(memoryStorage({ [BOARD_SHAPE_KEY]: v1 })).load()).toBeNull();
  });

  it('loads null when nothing, or garbage, is stored', () => {
    expect(createLocalStorageBoardShape(memoryStorage()).load()).toBeNull();
    expect(createLocalStorageBoardShape(memoryStorage({ [BOARD_SHAPE_KEY]: 'nope' })).load()).toBeNull();
  });

  it('degrades silently without storage or when it throws', () => {
    expect(createLocalStorageBoardShape(null).load()).toBeNull();
    expect(() => createLocalStorageBoardShape(null).save(shapeFromColumns([{ title: 'A', cards: [card] }]))).not.toThrow();
    const broken: StorageAdapter = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const repository = createLocalStorageBoardShape(broken);
    expect(repository.load()).toBeNull();
    expect(() => repository.save(shapeFromColumns([{ title: 'A', cards: [card] }]))).not.toThrow();
  });
});
