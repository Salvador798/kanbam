import { describe, expect, it } from 'vitest';
import {
  BOARD_SHAPE_MAX_CARDS,
  BOARD_SHAPE_MAX_COLUMNS,
  BOARD_SHAPE_MAX_TITLE,
  DEFAULT_BOARD_SHAPE,
  listRowCount,
  parseBoardShape,
  serializeBoardShape,
  shapeFromColumns,
  titleSizeOf,
} from '../../../src/lib/board-shape.ts';
import type { CardShape } from '../../../src/lib/board-shape.ts';

const card = (overrides: Partial<CardShape> = {}): CardShape => ({
  lines: 1,
  size: 'short',
  labels: 0,
  due: false,
  subtasks: false,
  description: false,
  blocked: false,
  ...overrides,
});

describe('titleSizeOf', () => {
  it.each([
    ['', 'short'],
    ['Corregir bug', 'short'],
    ['Diseñar el flujo de bienvenida', 'medium'],
    ['Corregir el desbordamiento en columnas largas del tablero', 'long'],
  ] as const)('%j is %s', (title, expected) => {
    expect(titleSizeOf(title)).toBe(expected);
  });
});

describe('shapeFromColumns', () => {
  it('keeps titles and cards per column, empty columns included', () => {
    const shape = shapeFromColumns([
      { title: ' Por hacer ', cards: [card(), card({ lines: 2 })] },
      { title: 'Hecho', cards: [] },
    ]);
    expect(shape.columns.map((column) => [column.title, column.cards.length])).toEqual([
      ['Por hacer', 2],
      ['Hecho', 0],
    ]);
  });

  it('caps columns, cards per column and title length', () => {
    const shape = shapeFromColumns(
      Array.from({ length: 20 }, () => ({ title: 'x'.repeat(100), cards: Array.from({ length: 20 }, () => card()) })),
    );
    expect(shape.columns).toHaveLength(BOARD_SHAPE_MAX_COLUMNS);
    expect(shape.columns[0]?.cards).toHaveLength(BOARD_SHAPE_MAX_CARDS);
    expect(shape.columns[0]?.title).toHaveLength(BOARD_SHAPE_MAX_TITLE);
  });
});

describe('serialize / parse', () => {
  const shape = shapeFromColumns([
    { title: 'Por hacer', cards: [card({ labels: 2, due: true, size: 'long', lines: 2, blocked: true }), card({ subtasks: true, description: true })] },
    { title: 'Hecho', cards: [] },
  ]);

  it('round-trips a shape', () => {
    expect(parseBoardShape(serializeBoardShape(shape))).toEqual(shape);
  });

  it('writes a versioned payload with no card text', () => {
    const raw = serializeBoardShape(shape);
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
    expect(Object.keys(JSON.parse(raw).columns[0].cards[0]).sort()).toEqual(
      ['blocked', 'description', 'due', 'labels', 'lines', 'size', 'subtasks'],
    );
  });

  it('falls back to the seeded four columns with two cards each by default', () => {
    expect(DEFAULT_BOARD_SHAPE.columns.map((column) => column.title)).toEqual([
      'Por hacer',
      'En progreso',
      'En revisión',
      'Completado',
    ]);
    expect(DEFAULT_BOARD_SHAPE.columns.every((column) => column.cards.length === 2)).toBe(true);
    expect(parseBoardShape(serializeBoardShape(DEFAULT_BOARD_SHAPE))).toEqual(DEFAULT_BOARD_SHAPE);
  });

  const column = (cards: unknown, title: unknown = 'A') => ({ title, cards });
  const payload = (columns: unknown, v = 2) => JSON.stringify({ v, columns });
  const goodCard = card();

  it.each([
    ['null input', null],
    ['empty string', ''],
    ['not JSON', '{oops'],
    ['not an object', '[]'],
    ['v1 payload (no titles or flags)', JSON.stringify({ v: 1, columns: [{ cards: 1, titleLines: [1] }] })],
    ['unknown version', payload([column([])], 3)],
    ['missing columns', JSON.stringify({ v: 2 })],
    ['no columns', payload([])],
    ['too many columns', payload(Array.from({ length: 13 }, () => column([])))],
    ['too many cards', payload([column(Array.from({ length: 9 }, () => goodCard))])],
    ['title not a string', payload([column([], 7)])],
    ['title too long', payload([column([], 'x'.repeat(61))])],
    ['cards not an array', payload([column(3)])],
    ['column not an object', payload([7])],
    ['card not an object', payload([column([1])])],
    ['lines out of range', payload([column([{ ...goodCard, lines: 3 }])])],
    ['unknown size', payload([column([{ ...goodCard, size: 'huge' }])])],
    ['labels out of range', payload([column([{ ...goodCard, labels: 3 }])])],
    ['flag not a boolean', payload([column([{ ...goodCard, due: 'yes' }])])],
    ['missing flag', payload([column([{ ...goodCard, blocked: undefined }])])],
  ])('ignores corrupt data: %s', (_name, raw) => {
    expect(parseBoardShape(raw)).toBeNull();
  });
});

describe('listRowCount', () => {
  const column = (cards: number) => ({ title: 'A', cards: Array.from({ length: cards }, () => card()) });

  it('uses 6 rows without a snapshot, or when the snapshot holds no cards', () => {
    expect(listRowCount(null)).toBe(6);
    expect(listRowCount({ columns: [column(0), column(0)] })).toBe(6);
  });

  it('counts the cards of every column', () => {
    expect(listRowCount({ columns: [column(2), column(1)] })).toBe(3);
  });

  it('caps the rows at 10', () => {
    expect(listRowCount({ columns: [column(8), column(8)] })).toBe(10);
  });
});
