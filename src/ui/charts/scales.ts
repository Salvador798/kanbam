/* Pure scale, tick, format and layout helpers for the chart builders. No DOM access. */

const MS_PER_DAY = 86_400_000;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

// ---------------------------------------------------------------- linear / band

export interface LinearScale {
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
  scale(value: number): number;
  invert(pixel: number): number;
}

export function linearScale(domain: readonly [number, number], range: readonly [number, number]): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  return {
    domain,
    range,
    scale: (v) => (span === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / span) * (r1 - r0)),
    invert: (px) => (r1 === r0 ? d0 : d0 + ((px - r0) / (r1 - r0)) * span),
  };
}

export interface BandScale {
  readonly count: number;
  readonly step: number;
  readonly bandwidth: number;
  start(index: number): number;
  center(index: number): number;
  /** Index of the band slot under the pixel, or -1 when outside the range. */
  indexAt(pixel: number): number;
}

export function bandScale(count: number, range: readonly [number, number], padding = 0.2): BandScale {
  const [r0, r1] = range;
  const step = count > 0 ? (r1 - r0) / count : 0;
  const bandwidth = step * (1 - padding);
  const start = (i: number): number => r0 + step * i + (step - bandwidth) / 2;
  return {
    count,
    step,
    bandwidth,
    start,
    center: (i) => start(i) + bandwidth / 2,
    indexAt: (px) => {
      if (count === 0 || step <= 0 || px < r0 || px > r1) return -1;
      return Math.min(count - 1, Math.floor((px - r0) / step));
    },
  };
}

// ---------------------------------------------------------------- nice ticks

export interface NiceTicks {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly ticks: readonly number[];
}

function decimals(step: number): number {
  const s = String(step);
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

export function niceTicks(min: number, max: number, target = 5, integer = false, minSpan = 0): NiceTicks {
  let lo = min;
  let hi = Math.max(max, min + minSpan);
  if (hi <= lo) {
    hi = lo === 0 ? 1 : lo + Math.max(1, Math.abs(lo) * 0.1);
    if (lo > 0 && integer) hi = lo + 1;
  }
  const raw = (hi - lo) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  if (integer && step < 1) step = 1;
  const places = decimals(step);
  const round = (v: number): number => Number(v.toFixed(places));
  const niceMin = round(Math.floor(lo / step) * step);
  const niceMax = round(Math.ceil(hi / step) * step);
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step / 1000; v += step) ticks.push(round(v));
  return { min: niceMin, max: niceMax, step, ticks };
}

// ---------------------------------------------------------------- days & weeks

/** Days since the Unix epoch (UTC) for an ISO date or timestamp; NaN when it is not one. */
export function parseIsoDay(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (m === null) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_PER_DAY;
}

export function isoDay(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

function dateParts(day: number): { year: number; month: number; date: number } {
  const d = new Date(day * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), date: d.getUTCDate() };
}

/** "12 dic" */
export function formatDay(day: number): string {
  const { month, date } = dateParts(day);
  return `${date} ${MONTHS[month] ?? ''}`;
}

/** "12 dic 2026" */
export function formatDayYear(day: number): string {
  return `${formatDay(day)} ${dateParts(day).year}`;
}

/** Day of week with Monday = 0. */
function weekdayIndex(day: number): number {
  return (((day + 3) % 7) + 7) % 7;
}

export function isoWeek(day: number): { year: number; week: number } {
  const thursday = day - weekdayIndex(day) + 3;
  const { year } = dateParts(thursday);
  const jan1 = Date.UTC(year, 0, 1) / MS_PER_DAY;
  return { year, week: Math.floor((thursday - jan1) / 7) + 1 };
}

/** "Sem 49" */
export function formatWeek(day: number): string {
  return `Sem ${isoWeek(day).week}`;
}

const STEP_CANDIDATES = [1, 2, 7, 14] as const;
const MONTH_STEPS = [1, 2, 3, 6, 12] as const;

/** Day numbers for axis ticks: daily/weekly (Mondays) for short spans, month starts for long ones. */
export function timeTicks(startDay: number, endDay: number, maxTicks = 6): readonly number[] {
  const span = endDay - startDay;
  if (!(span > 0)) return [startDay];
  for (const step of STEP_CANDIDATES) {
    if (Math.floor(span / step) + 1 > maxTicks) continue;
    const first = step >= 7 ? startDay + ((7 - weekdayIndex(startDay)) % 7) : startDay;
    const ticks: number[] = [];
    for (let d = first; d <= endDay; d += step) ticks.push(d);
    if (ticks.length > 0) return ticks;
  }
  const s = dateParts(startDay);
  for (const months of MONTH_STEPS) {
    const ticks: number[] = [];
    for (let k = 0; ; k += months) {
      const d = Date.UTC(s.year, s.month + k, 1) / MS_PER_DAY;
      if (d > endDay) break;
      if (d >= startDay) ticks.push(d);
    }
    if (ticks.length <= maxTicks) return ticks.length > 0 ? ticks : [startDay];
  }
  return [startDay];
}

// ---------------------------------------------------------------- number formatting

/** Spanish decimal comma, at most one decimal. */
export function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded).replace('.', ',');
}

export function formatDays(value: number, short = false): string {
  if (value > 0 && value < 1) return short ? '< 1 d' : '< 1 día';
  const n = formatNumber(value);
  if (short) return `${n} d`;
  return Math.abs(value) === 1 ? `${n} día` : `${n} días`;
}

// ---------------------------------------------------------------- statistics & stacking

/** Nearest-rank percentile (p in 0..100); null for an empty list. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1] ?? null;
}

export interface StackPoint {
  readonly y0: number;
  readonly y1: number;
}

/** Stacks series bottom-up: series 0 sits on the baseline. */
export function stackSeries(series: readonly (readonly number[])[]): readonly (readonly StackPoint[])[] {
  const length = series.reduce((n, s) => Math.max(n, s.length), 0);
  const totals = new Array<number>(length).fill(0);
  return series.map((values) =>
    totals.map((base, i) => {
      const next = base + (values[i] ?? 0);
      totals[i] = next;
      return { y0: base, y1: next };
    }),
  );
}

export interface FoldRange {
  readonly start: number;
  readonly end: number;
}

/** Folds `count` ordered items into at most `max` contiguous groups of near-equal size. */
export function foldRanges(count: number, max: number): readonly FoldRange[] {
  const groups = Math.min(count, Math.max(1, max));
  const base = Math.floor(count / groups);
  const extra = count % groups;
  const out: FoldRange[] = [];
  let start = 0;
  for (let g = 0; g < groups; g++) {
    const size = base + (g < extra ? 1 : 0);
    out.push({ start, end: start + size - 1 });
    start += size;
  }
  return count === 0 ? [] : out;
}

/** Picks `n` steps (0-based) out of an ordinal ramp of `size`, ends included. */
export function rampSteps(n: number, size: number): readonly number[] {
  if (n <= 0) return [];
  if (n === 1) return [size - 1];
  const count = Math.min(n, size);
  return Array.from({ length: count }, (_, i) => Math.round((i * (size - 1)) / (count - 1)));
}

// ---------------------------------------------------------------- layout helpers

export function nearestIndex(positions: readonly number[], x: number): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  positions.forEach((p, i) => {
    const d = Math.abs(p - x);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  });
  return best;
}

/** Every k-th label so that labels of `labelWidth` fit into slots of `slotWidth`. */
export function labelStride(count: number, slotWidth: number, labelWidth: number): number {
  if (count <= 1 || slotWidth <= 0) return 1;
  return Math.max(1, Math.ceil((labelWidth + 4) / slotWidth));
}

/** Nudges label y positions apart (keeping input order identities) within bounds. */
export function separateLabels(ys: readonly number[], minGap: number, bounds: readonly [number, number]): readonly number[] {
  const order = ys.map((_, i) => i).sort((a, b) => (ys[a] ?? 0) - (ys[b] ?? 0));
  const out = [...ys];
  let prev = Number.NEGATIVE_INFINITY;
  for (const i of order) {
    const y = Math.max(out[i] ?? 0, prev + minGap, bounds[0]);
    out[i] = y;
    prev = y;
  }
  let next = Number.POSITIVE_INFINITY;
  for (const i of [...order].reverse()) {
    const y = Math.min(out[i] ?? 0, next - minGap, bounds[1]);
    out[i] = y;
    next = y;
  }
  return out;
}

/**
 * Horizontal offsets for dots sharing a band so that none overlap: 0, +gap, -gap, +2gap, ...
 * `ys` are pixel y positions, in any order; offsets are returned in the same order.
 */
export function spreadOffsets(ys: readonly number[], gap: number): readonly number[] {
  const placed: { x: number; y: number }[] = [];
  return ys.map((y) => {
    for (let k = 0; ; k++) {
      const x = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2) * gap;
      const clash = placed.some((p) => Math.hypot(p.x - x, p.y - y) < gap);
      if (!clash) {
        placed.push({ x, y });
        return x;
      }
    }
  });
}
