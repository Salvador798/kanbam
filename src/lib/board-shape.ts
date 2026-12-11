/**
 * "Board shape": a tiny snapshot of how the board looked (column titles, and per card how much of
 * its anatomy was filled), kept between visits so the loading skeleton can mirror the same boxes
 * AND the same visual occupancy. Only what is already on this device is kept: column titles and
 * coarse card flags, never card text.
 * Pure: building, serializing and validating only; storage lives in `services/board-shape.ts`.
 */

export type TitleLines = 1 | 2;
export type TitleSize = 'short' | 'medium' | 'long';
/** Label chips on the card: none, one, or two and more (the card shows two at most). */
export type LabelCount = 0 | 1 | 2;

export interface CardShape {
  readonly lines: TitleLines;
  readonly size: TitleSize;
  readonly labels: LabelCount;
  readonly due: boolean;
  readonly subtasks: boolean;
  readonly description: boolean;
  readonly blocked: boolean;
}

export interface ColumnShape {
  readonly title: string;
  readonly cards: readonly CardShape[];
}

export interface BoardShape {
  readonly columns: readonly ColumnShape[];
}

export const BOARD_SHAPE_VERSION = 2;
export const BOARD_SHAPE_MAX_CARDS = 8;
export const BOARD_SHAPE_MAX_COLUMNS = 12;
export const BOARD_SHAPE_MAX_TITLE = 60;

const SIZES: readonly TitleSize[] = ['short', 'medium', 'long'];
const SHORT_TITLE_MAX = 18;
const MEDIUM_TITLE_MAX = 34;

/** Coarse length class of a card title (characters, not pixels: good enough to size a bar). */
export function titleSizeOf(title: string): TitleSize {
  const length = title.trim().length;
  if (length <= SHORT_TITLE_MAX) return 'short';
  return length <= MEDIUM_TITLE_MAX ? 'medium' : 'long';
}

const sampleCard = (overrides: Partial<CardShape>): CardShape => ({
  lines: 1,
  size: 'medium',
  labels: 1,
  due: true,
  subtasks: false,
  description: true,
  blocked: false,
  ...overrides,
});

/** Shown when no snapshot exists yet (first visit): the seeded board's columns, two cards each. */
export const DEFAULT_BOARD_SHAPE: BoardShape = {
  columns: ['Por hacer', 'En progreso', 'En revisión', 'Completado'].map((title) => ({
    title,
    cards: [sampleCard({ lines: 2, size: 'long', labels: 2 }), sampleCard({})],
  })),
};

const LIST_ROWS_FALLBACK = 6;
const LIST_ROWS_MAX = 10;

/** How many rows the list skeleton draws: the cards the board last showed (capped), else a typical few. */
export function listRowCount(shape: BoardShape | null): number {
  const total = shape?.columns.reduce((sum, column) => sum + column.cards.length, 0) ?? 0;
  return total === 0 ? LIST_ROWS_FALLBACK : Math.min(total, LIST_ROWS_MAX);
}

/** Caps what is stored: columns, cards per column and title length. */
export function shapeFromColumns(columns: readonly ColumnShape[]): BoardShape {
  return {
    columns: columns.slice(0, BOARD_SHAPE_MAX_COLUMNS).map(({ title, cards }) => ({
      title: title.trim().slice(0, BOARD_SHAPE_MAX_TITLE),
      cards: cards.slice(0, BOARD_SHAPE_MAX_CARDS),
    })),
  };
}

export function serializeBoardShape(shape: BoardShape): string {
  return JSON.stringify({ v: BOARD_SHAPE_VERSION, columns: shape.columns });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTitleSize(value: unknown): value is TitleSize {
  return SIZES.some((candidate) => candidate === value);
}

function parseCard(value: unknown): CardShape | null {
  if (!isRecord(value)) return null;
  const { lines, size, labels, due, subtasks, description, blocked } = value;
  if (lines !== 1 && lines !== 2) return null;
  if (!isTitleSize(size)) return null;
  if (labels !== 0 && labels !== 1 && labels !== 2) return null;
  if (
    typeof due !== 'boolean' ||
    typeof subtasks !== 'boolean' ||
    typeof description !== 'boolean' ||
    typeof blocked !== 'boolean'
  ) {
    return null;
  }
  return { lines, size, labels, due, subtasks, description, blocked };
}

function parseColumn(value: unknown): ColumnShape | null {
  if (!isRecord(value)) return null;
  const { title, cards } = value;
  if (typeof title !== 'string' || title.length > BOARD_SHAPE_MAX_TITLE) return null;
  if (!Array.isArray(cards) || cards.length > BOARD_SHAPE_MAX_CARDS) return null;
  const parsed: CardShape[] = [];
  for (const candidate of cards) {
    const card = parseCard(candidate);
    if (card === null) return null;
    parsed.push(card);
  }
  return { title, cards: parsed };
}

/**
 * Returns the stored shape, or `null` for anything missing, corrupt or from another version
 * (v1 held no titles or card flags, so it cannot draw the new skeleton: it is ignored).
 */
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
