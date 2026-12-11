import { describe, expect, it } from 'vitest';
import {
  BOARD_SHAPE_MAX_CARDS,
  DEFAULT_BOARD_SHAPE,
  parseBoardShape,
  serializeBoardShape,
  shapeFromColumns,
} from '../../../src/lib/board-shape.ts';

describe('shapeFromColumns', () => {
  it('keeps card counts and title lines per column', () => {
    expect(shapeFromColumns([[1, 2, 2], [], [1]])).toEqual({
      columns: [
        { cards: 3, titleLines: [1, 2, 2] },
        { cards: 0, titleLines: [] },
        { cards: 1, titleLines: [1] },
      ],
    });
  });

  it('caps every column at 8 cards', () => {
    const shape = shapeFromColumns([Array.from({ length: 20 }, () => 2 as const)]);
    expect(shape.columns[0]?.cards).toBe(BOARD_SHAPE_MAX_CARDS);
    expect(shape.columns[0]?.titleLines).toHaveLength(BOARD_SHAPE_MAX_CARDS);
  });
});

describe('serialize / parse', () => {
  it('round-trips a shape', () => {
    const shape = shapeFromColumns([[1, 2], [2], []]);
    expect(parseBoardShape(serializeBoardShape(shape))).toEqual(shape);
  });

  it('writes a versioned payload', () => {
    expect(JSON.parse(serializeBoardShape(DEFAULT_BOARD_SHAPE))).toMatchObject({ v: 1 });
  });

  it('falls back to 4 columns of 2 cards by default', () => {
    expect(DEFAULT_BOARD_SHAPE.columns).toHaveLength(4);
    expect(DEFAULT_BOARD_SHAPE.columns.every((column) => column.cards === 2)).toBe(true);
    expect(DEFAULT_BOARD_SHAPE.columns.every((column) => column.titleLines.length === 2)).toBe(true);
  });

  it.each([
    ['null input', null],
    ['empty string', ''],
    ['not JSON', '{oops'],
    ['not an object', '[]'],
    ['unknown version', JSON.stringify({ v: 2, columns: [{ cards: 1, titleLines: [1] }] })],
    ['missing columns', JSON.stringify({ v: 1 })],
    ['no columns', JSON.stringify({ v: 1, columns: [] })],
    ['too many columns', JSON.stringify({ v: 1, columns: Array.from({ length: 13 }, () => ({ cards: 0, titleLines: [] })) })],
    ['cards over the cap', JSON.stringify({ v: 1, columns: [{ cards: 9, titleLines: Array.from({ length: 9 }, () => 1) }] })],
    ['negative cards', JSON.stringify({ v: 1, columns: [{ cards: -1, titleLines: [] }] })],
    ['fractional cards', JSON.stringify({ v: 1, columns: [{ cards: 1.5, titleLines: [1] }] })],
    ['titleLines length mismatch', JSON.stringify({ v: 1, columns: [{ cards: 2, titleLines: [1] }] })],
    ['titleLines out of range', JSON.stringify({ v: 1, columns: [{ cards: 1, titleLines: [3] }] })],
    ['column not an object', JSON.stringify({ v: 1, columns: [7] })],
  ])('ignores corrupt data: %s', (_name, raw) => {
    expect(parseBoardShape(raw)).toBeNull();
  });
});
