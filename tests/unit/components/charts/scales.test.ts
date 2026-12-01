import { describe, expect, it } from 'vitest';
import {
  bandScale,
  foldRanges,
  formatDay,
  formatDays,
  formatNumber,
  formatWeek,
  isoDay,
  isoWeek,
  labelStride,
  linearScale,
  nearestIndex,
  niceTicks,
  parseIsoDay,
  percentile,
  rampSteps,
  separateLabels,
  spreadOffsets,
  stackSeries,
  timeTicks,
} from '../../../../src/components/charts/scales.ts';

describe('linearScale', () => {
  it('maps the domain onto the range and back', () => {
    const s = linearScale([0, 10], [100, 0]);
    expect(s.scale(0)).toBe(100);
    expect(s.scale(10)).toBe(0);
    expect(s.scale(2.5)).toBe(75);
    expect(s.invert(75)).toBe(2.5);
  });

  it('maps a degenerate domain to the middle of the range', () => {
    const s = linearScale([5, 5], [0, 100]);
    expect(s.scale(5)).toBe(50);
  });
});

describe('bandScale', () => {
  it('splits the range into equal steps with padding', () => {
    const b = bandScale(4, [0, 400], 0.2);
    expect(b.step).toBe(100);
    expect(b.bandwidth).toBe(80);
    expect(b.start(0)).toBe(10);
    expect(b.center(1)).toBe(150);
  });

  it('finds the band under a pixel and -1 outside', () => {
    const b = bandScale(4, [0, 400], 0.2);
    expect(b.indexAt(150)).toBe(1);
    expect(b.indexAt(399)).toBe(3);
    expect(b.indexAt(-1)).toBe(-1);
    expect(b.indexAt(401)).toBe(-1);
  });

  it('handles zero bands', () => {
    const b = bandScale(0, [0, 100]);
    expect(b.indexAt(10)).toBe(-1);
  });
});

describe('niceTicks', () => {
  it('rounds the domain to clean steps', () => {
    const t = niceTicks(0, 97);
    expect(t.ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect([t.min, t.max, t.step]).toEqual([0, 100, 20]);
  });

  it('uses 1/2/5 steps', () => {
    expect(niceTicks(0, 7).ticks).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0, 30).ticks).toEqual([0, 10, 20, 30]);
  });

  it('forces whole-number steps for counts', () => {
    expect(niceTicks(0, 2, 5, true).ticks).toEqual([0, 1, 2]);
    expect(niceTicks(0, 3, 5, true).ticks).toEqual([0, 1, 2, 3]);
  });

  it('expands an empty or zero domain', () => {
    expect(niceTicks(0, 0).max).toBe(1);
    expect(niceTicks(4, 4, 5, true).max).toBeGreaterThan(4);
  });

  it('avoids floating point noise', () => {
    expect(niceTicks(0, 0.7).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });
});

describe('tiny domains', () => {
  it('enforces a minimum span so ticks stay distinct and readable', () => {
    const t = niceTicks(0, 0.002, 5, false, 1);
    expect(t.max).toBeGreaterThanOrEqual(1);
    const labels = t.ticks.map(formatNumber);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).not.toContain('0,0');
  });

  it('labels sub-one durations as "< 1 d"', () => {
    expect(formatDays(0.002, true)).toBe('< 1 d');
    expect(formatDays(0.4)).toBe('< 1 día');
    expect(formatDays(0, true)).toBe('0 d');
    expect(formatDays(1, true)).toBe('1 d');
  });
});

describe('days and ISO weeks', () => {
  it('round-trips ISO dates', () => {
    expect(isoDay(parseIsoDay('2026-03-10'))).toBe('2026-03-10');
    expect(parseIsoDay('2026-03-11') - parseIsoDay('2026-03-10')).toBe(1);
  });

  it('accepts a full ISO timestamp', () => {
    expect(parseIsoDay('2026-03-10T23:59:00.000Z')).toBe(parseIsoDay('2026-03-10'));
  });

  it('returns NaN for garbage', () => {
    expect(parseIsoDay('nope')).toBeNaN();
  });

  it('formats days in Spanish', () => {
    expect(formatDay(parseIsoDay('2026-12-12'))).toBe('12 dic');
    expect(formatDay(parseIsoDay('2026-01-05'))).toBe('5 ene');
  });

  it('computes ISO weeks, including year boundaries', () => {
    expect(isoWeek(parseIsoDay('2026-12-07'))).toEqual({ year: 2026, week: 50 });
    expect(isoWeek(parseIsoDay('2026-01-01'))).toEqual({ year: 2026, week: 1 });
    expect(isoWeek(parseIsoDay('2027-01-01'))).toEqual({ year: 2026, week: 53 });
    expect(isoWeek(parseIsoDay('2024-12-30'))).toEqual({ year: 2025, week: 1 });
  });

  it('labels weeks "Sem N"', () => {
    expect(formatWeek(parseIsoDay('2026-12-07'))).toBe('Sem 50');
  });
});

describe('number formatting', () => {
  it('formats counts and decimals the Spanish way', () => {
    expect(formatNumber(3)).toBe('3');
    expect(formatNumber(3.456)).toBe('3,5');
    expect(formatNumber(12.0)).toBe('12');
  });

  it('formats durations with plural rules', () => {
    expect(formatDays(1)).toBe('1 día');
    expect(formatDays(3)).toBe('3 días');
    expect(formatDays(0)).toBe('0 días');
    expect(formatDays(0.5)).toBe('< 1 día');
    expect(formatDays(2.5, true)).toBe('2,5 d');
  });
});

describe('timeTicks', () => {
  const day = parseIsoDay;

  it('uses daily ticks for a short span', () => {
    const t = timeTicks(day('2026-03-02'), day('2026-03-08'), 8);
    expect(t).toHaveLength(7);
    expect(t[0]).toBe(day('2026-03-02'));
  });

  it('aligns weekly ticks to Mondays', () => {
    const t = timeTicks(day('2026-03-04'), day('2026-04-03'), 6);
    expect(t.length).toBeGreaterThan(1);
    expect(t.length).toBeLessThanOrEqual(6);
    for (const d of t) expect(isoDay(d)).toMatch(/^2026-/);
    expect((t[0] ?? 0) % 7).toBe(day('2026-03-09') % 7); // a Monday
  });

  it('falls back to month starts for long spans', () => {
    const t = timeTicks(day('2026-01-15'), day('2026-09-01'), 6);
    expect(t.length).toBeLessThanOrEqual(6);
    expect(isoDay(t[0] ?? 0).endsWith('-01')).toBe(true);
  });

  it('returns the single day for an empty span', () => {
    expect(timeTicks(day('2026-03-02'), day('2026-03-02'))).toEqual([day('2026-03-02')]);
  });
});

describe('percentile', () => {
  it('uses nearest rank', () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(v, 50)).toBe(5);
    expect(percentile(v, 85)).toBe(9);
    expect(percentile(v, 95)).toBe(10);
  });

  it('does not depend on input order and returns null when empty', () => {
    expect(percentile([9, 1, 5], 50)).toBe(5);
    expect(percentile([], 50)).toBeNull();
  });
});

describe('stackSeries', () => {
  it('accumulates series bottom-up', () => {
    const s = stackSeries([
      [1, 2],
      [3, 4],
    ]);
    expect(s[0]).toEqual([
      { y0: 0, y1: 1 },
      { y0: 0, y1: 2 },
    ]);
    expect(s[1]).toEqual([
      { y0: 1, y1: 4 },
      { y0: 2, y1: 6 },
    ]);
  });
});

describe('foldRanges', () => {
  it('keeps every item when under the limit', () => {
    expect(foldRanges(3, 6)).toEqual([
      { start: 0, end: 0 },
      { start: 1, end: 1 },
      { start: 2, end: 2 },
    ]);
  });

  it('folds neighbours into at most max contiguous groups', () => {
    const g = foldRanges(20, 6);
    expect(g).toHaveLength(6);
    expect(g.map((r) => r.end - r.start + 1)).toEqual([4, 4, 3, 3, 3, 3]);
    expect(g[0]?.start).toBe(0);
    expect(g[5]?.end).toBe(19);
    g.slice(1).forEach((r, i) => expect(r.start).toBe((g[i]?.end ?? -2) + 1));
  });
});

describe('rampSteps', () => {
  it('spreads steps over the ramp, ends included', () => {
    expect(rampSteps(2, 6)).toEqual([0, 5]);
    expect(rampSteps(6, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rampSteps(3, 6)).toEqual([0, 3, 5]);
  });

  it('never exceeds the ramp size', () => {
    expect(rampSteps(9, 6)).toHaveLength(6);
    expect(rampSteps(1, 6)).toEqual([5]);
    expect(rampSteps(0, 6)).toEqual([]);
  });
});

describe('layout helpers', () => {
  it('nearestIndex picks the closest position', () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 16)).toBe(2);
    expect(nearestIndex([], 5)).toBe(-1);
  });

  it('labelStride thins labels until they fit', () => {
    expect(labelStride(10, 60, 40)).toBe(1);
    expect(labelStride(10, 20, 50)).toBe(3);
  });

  it('separateLabels keeps a minimum gap and the input order', () => {
    const out = separateLabels([50, 52, 54], 12, [0, 200]);
    expect(out[1] ?? 0).toBeGreaterThanOrEqual((out[0] ?? 0) + 12);
    expect(out[2] ?? 0).toBeGreaterThanOrEqual((out[1] ?? 0) + 12);
    expect(separateLabels([10, 100], 12, [0, 200])).toEqual([10, 100]);
  });

  it('separateLabels respects the bounds', () => {
    const out = separateLabels([196, 198, 200], 12, [0, 200]);
    for (const y of out) expect(y).toBeLessThanOrEqual(200);
    expect(out[1] ?? 0).toBeGreaterThanOrEqual((out[0] ?? 0) + 12);
  });

  it('spreadOffsets only displaces overlapping dots', () => {
    expect(spreadOffsets([10, 100, 200], 10)).toEqual([0, 0, 0]);
    const o = spreadOffsets([50, 50, 50], 10);
    expect(o[0]).toBe(0);
    expect(new Set(o).size).toBe(3);
  });
});
