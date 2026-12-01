import type { PaletteCommand, PaletteGroup } from './types.ts';

export interface RankedCommand {
  readonly command: PaletteCommand;
  readonly score: number;
  /** Indices (in the original title) of the characters to highlight. */
  readonly positions: readonly number[];
}

export const GROUP_ORDER: readonly PaletteGroup[] = ['Acciones', 'Tableros', 'Tarjetas', 'Vistas'];

const KEYWORD_FACTOR = 0.6;

/** Lowercase + accent stripping that preserves string length (indices stay valid). */
export function normalize(text: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\u0000-\u007f]*$/.test(text)) return text.toLowerCase();
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const unit = text.charAt(i);
    if (unit.charCodeAt(0) < 128) {
      out += unit.toLowerCase();
      continue;
    }
    const base = unit.normalize('NFD').charAt(0).toLowerCase();
    out += base.length === 1 ? base : unit;
  }
  return out;
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  return !/[\p{L}\p{N}]/u.test(text.charAt(index - 1));
}

/** Greedy forward match, then compaction from the end to get the tightest window. */
function findPositions(query: string, text: string): number[] | null {
  if (query.length > text.length) return null;
  let end = -1;
  let qi = 0;
  for (let i = 0; i < text.length && qi < query.length; i++) {
    if (text.charAt(i) === query.charAt(qi)) {
      qi++;
      end = i;
    }
  }
  if (qi < query.length) return null;
  const positions: number[] = new Array<number>(query.length);
  let ti = end;
  for (let q = query.length - 1; q >= 0; q--) {
    while (text.charAt(ti) !== query.charAt(q)) ti--;
    positions[q] = ti;
    ti--;
  }
  return positions;
}

function scorePositions(text: string, positions: readonly number[]): number {
  let score = 0;
  let previous = -2;
  for (const position of positions) {
    score += 1;
    if (position === previous + 1) score += 5;
    else if (previous >= 0) score -= Math.min(3, position - previous - 1) * 0.5;
    if (isWordStart(text, position)) score += 8;
    previous = position;
  }
  const first = positions[0] ?? 0;
  if (first === 0) score += 10;
  score -= first * 0.1;
  score -= (text.length - positions.length) * 0.01;
  return score;
}

/** Matched character indices of `query` in `text`, `[]` for an empty query, `null` when no match. */
export function matchPositions(query: string, text: string): readonly number[] | null {
  const q = normalize(query.trim());
  if (q === '') return [];
  return findPositions(q, normalize(text));
}

/** Fuzzy subsequence score (higher is better) or `null` when `query` does not match `text`. */
export function scoreMatch(query: string, text: string): number | null {
  const q = normalize(query.trim());
  if (q === '') return 0;
  const t = normalize(text);
  const positions = findPositions(q, t);
  return positions === null ? null : scorePositions(t, positions);
}

function groupRank(group: PaletteGroup): number {
  return GROUP_ORDER.indexOf(group);
}

export function rankCommands(
  query: string,
  commands: readonly PaletteCommand[],
  limit = 20,
): readonly RankedCommand[] {
  const q = normalize(query.trim());
  if (q === '') {
    return commands
      .map((command, index) => ({ command, index }))
      .sort((a, b) => groupRank(a.command.group) - groupRank(b.command.group) || a.index - b.index)
      .slice(0, limit)
      .map(({ command }) => ({ command, score: 0, positions: [] }));
  }
  const ranked: { item: RankedCommand; index: number }[] = [];
  commands.forEach((command, index) => {
    const title = normalize(command.title);
    const positions = findPositions(q, title);
    let best: RankedCommand | null =
      positions === null ? null : { command, score: scorePositions(title, positions), positions };
    for (const keyword of command.keywords ?? []) {
      const k = normalize(keyword);
      const kp = findPositions(q, k);
      if (kp === null) continue;
      const score = scorePositions(k, kp) * KEYWORD_FACTOR;
      if (best === null || score > best.score) best = { command, score, positions: best?.positions ?? [] };
    }
    if (best !== null) ranked.push({ item: best, index });
  });
  return ranked
    .sort((a, b) => b.item.score - a.item.score || a.index - b.index)
    .slice(0, limit)
    .map(({ item }) => item);
}

export interface ResultSection {
  readonly group: PaletteGroup;
  readonly items: readonly RankedCommand[];
}

/** Sections in order of first appearance in the ranking; items keep their ranked order. */
export function groupRanked(ranked: readonly RankedCommand[]): readonly ResultSection[] {
  const sections = new Map<PaletteGroup, RankedCommand[]>();
  for (const item of ranked) {
    const list = sections.get(item.command.group);
    if (list) list.push(item);
    else sections.set(item.command.group, [item]);
  }
  return Array.from(sections, ([group, items]) => ({ group, items }));
}
