/**
 * "Board shape": a tiny snapshot of how the board looked (cards per column and how many lines each
 * title took), kept between visits so the loading skeleton can reproduce the same boxes.
 * Pure: building, serializing and validating only; storage lives in `services/board-shape.ts`.
 */

export type TitleLines = 1 | 2;

export interface ColumnShape {
  readonly cards: number;
  /** One entry per card (`titleLines.length === cards`). */
  readonly titleLines: readonly TitleLines[];
}

export interface BoardShape {
  readonly columns: readonly ColumnShape[];
}

export const BOARD_SHAPE_VERSION = 1;
export const BOARD_SHAPE_MAX_CARDS = 8;
export const BOARD_SHAPE_MAX_COLUMNS = 12;

/** Shown when no snapshot exists yet (first visit). */
export const DEFAULT_BOARD_SHAPE: BoardShape = {
  columns: Array.from({ length: 4 }, () => ({ cards: 2, titleLines: [2, 1] as const })),
};

/** Builds a shape from per-column title line counts (one entry per visible card). */
export function shapeFromColumns(columns: readonly (readonly TitleLines[])[]): BoardShape {
  return {
    columns: columns.slice(0, BOARD_SHAPE_MAX_COLUMNS).map((lines) => {
      const titleLines = lines.slice(0, BOARD_SHAPE_MAX_CARDS);
      return { cards: titleLines.length, titleLines };
    }),
  };
}

export function serializeBoardShape(shape: BoardShape): string {
  return JSON.stringify({ v: BOARD_SHAPE_VERSION, columns: shape.columns });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTitleLines(value: unknown): value is TitleLines {
  return value === 1 || value === 2;
}

function parseColumn(value: unknown): ColumnShape | null {
  if (!isRecord(value)) return null;
  const { cards, titleLines } = value;
  if (typeof cards !== 'number' || !Number.isInteger(cards) || cards < 0 || cards > BOARD_SHAPE_MAX_CARDS) return null;
  if (!Array.isArray(titleLines) || titleLines.length !== cards || !titleLines.every(isTitleLines)) return null;
  return { cards, titleLines: [...titleLines] };
}

/** Returns the stored shape, or `null` for anything missing, corrupt or from another version. */
export function parseBoardShape(raw: string | null): BoardShape | null {
  if (raw === null || raw === '') return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.v !== BOARD_SHAPE_VERSION || !Array.isArray(data.columns)) return null;
  if (data.columns.length === 0 || data.columns.length > BOARD_SHAPE_MAX_COLUMNS) return null;
  const columns: ColumnShape[] = [];
  for (const candidate of data.columns) {
    const column = parseColumn(candidate);
    if (column === null) return null;
    columns.push(column);
  }
  return { columns };
}
