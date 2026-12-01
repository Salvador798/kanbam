import { describe, expect, it } from 'vitest';
import type { FlowMetrics } from '../../../../src/stores/index.ts';
import {
  formatDays,
  formatPerWeek,
  rangeFor,
  toCfdData,
  toCycleTimeData,
  toKpis,
  toThroughputData,
  toWipAgingData,
} from '../../../../src/components/charts/map.ts';
import { buildBoard } from '../../../support/store.ts';

const board = buildBoard([{ title: 'Alfa' }, { title: 'Beta', columnId: 'in_progress' }]);
const [alfa, beta] = board.tasks;
if (alfa === undefined || beta === undefined) throw new Error('seed');
const blockedBoard = {
  ...board,
  tasks: board.tasks.map((t) => (t.id === beta.id ? { ...t, blocked: { reason: 'x', since: '2026-03-01T00:00:00.000Z' } } : t)),
};

const metrics: FlowMetrics = {
  range: { from: '2026-03-01T00:00:00.000Z', to: '2026-03-10T12:00:00.000Z' },
  generatedAt: '2026-03-10T12:00:00.000Z',
  columns: [
    { id: 'todo', title: 'Por hacer', isDone: false },
    { id: 'in_progress', title: 'En progreso', isDone: false },
    { id: 'done', title: 'Completado', isDone: true },
  ],
  cycleTimes: [
    { taskId: alfa.id, completedAt: '2026-03-05T10:00:00.000Z', days: 2.5 },
    { taskId: 'gone', completedAt: '2026-03-06T10:00:00.000Z', days: 1 },
  ],
  leadTimes: [],
  cyclePercentiles: [
    { percentile: 50, value: 2 },
    { percentile: 85, value: 2.5 },
    { percentile: 95, value: 2.5 },
  ],
  leadPercentiles: [],
  throughput: [{ weekStart: '2026-03-02', count: 3 }],
  cfd: [
    { date: '2026-03-01', counts: { todo: 2, in_progress: 1, done: 0 } },
    { date: '2026-03-02', counts: { todo: 1, in_progress: 1, done: 1 } },
  ],
  wipAging: [{ columnId: 'in_progress', tasks: [{ taskId: beta.id, ageDays: 4 }] }],
  summary: { completed: 5, avgCycleDays: 2.2, medianCycleDays: 4.2, throughputLast4Weeks: 12, wip: 1, blocked: 1 },
};

describe('formatters', () => {
  it('formats durations in Spanish with a decimal comma', () => {
    expect(formatDays(4.2)).toBe('4,2 días');
    expect(formatDays(1)).toBe('1 día');
    expect(formatDays(3)).toBe('3 días');
    expect(formatDays(0.04)).toBe('< 1 día');
    expect(formatDays(0.96)).toBe('< 1 día');
    expect(formatDays(0)).toBe('0 días');
    expect(formatDays(null)).toBe('—');
  });
  it('formats throughput per week', () => {
    expect(formatPerWeek(3)).toBe('3 por semana');
    expect(formatPerWeek(0.5)).toBe('0,5 por semana');
    expect(formatPerWeek(0)).toBe('0 por semana');
  });
});

describe('rangeFor', () => {
  const now = new Date('2026-03-10T12:00:00.000Z');
  it('goes back N days from the reference date', () => {
    expect(rangeFor('30', now, '2025-01-01T00:00:00.000Z')).toEqual({
      from: '2026-02-08T12:00:00.000Z',
      to: '2026-03-10T12:00:00.000Z',
    });
  });
  it('starts at the board creation for all history, capped at two years', () => {
    expect(rangeFor('all', now, '2026-01-01T00:00:00.000Z').from).toBe('2026-01-01T00:00:00.000Z');
    expect(rangeFor('all', now, '2010-01-01T00:00:00.000Z').from).toBe('2024-03-10T12:00:00.000Z');
  });
});

describe('mappers', () => {
  it('maps CFD columns in workflow order with titles', () => {
    const data = toCfdData(metrics);
    expect(data.columns).toEqual([
      { id: 'todo', name: 'Por hacer' },
      { id: 'in_progress', name: 'En progreso' },
      { id: 'done', name: 'Completado' },
    ]);
    expect(data.points).toHaveLength(2);
    expect(data.points[1]?.counts.done).toBe(1);
  });
  it('maps throughput weeks', () => {
    expect(toThroughputData(metrics).weeks).toEqual([{ weekStart: '2026-03-02', count: 3 }]);
  });
  it('maps cycle time with titles and a fallback for deleted tasks', () => {
    const data = toCycleTimeData(metrics, board);
    expect(data.cards[0]).toEqual({ id: alfa.id, title: 'Alfa', completedAt: '2026-03-05T10:00:00.000Z', days: 2.5 });
    expect(data.cards[1]?.title).toBe('Tarjeta eliminada');
    expect(data.percentiles).toEqual({ p50: 2, p85: 2.5, p95: 2.5 });
  });
  it('omits percentiles when any is missing', () => {
    const empty = { ...metrics, cycleTimes: [], cyclePercentiles: [{ percentile: 50, value: null }, { percentile: 85, value: null }, { percentile: 95, value: null }] };
    expect(toCycleTimeData(empty, board).percentiles).toBeUndefined();
  });
  it('maps WIP aging with blocked flag, titles, non-done columns and p85', () => {
    const data = toWipAgingData(metrics, blockedBoard);
    expect(data.columns.map((c) => c.id)).toEqual(['todo', 'in_progress']);
    expect(data.cards).toEqual([{ id: beta.id, title: 'Beta', columnId: 'in_progress', ageDays: 4, blocked: true }]);
    expect(data.p85).toBe(2.5);
  });
  it('builds the KPI tiles', () => {
    expect(toKpis(metrics.summary).map((k) => [k.id, k.label, k.value])).toEqual([
      ['completed', 'Terminadas', '5'],
      ['cycle', 'Tiempo de ciclo mediano', '4,2 días'],
      ['throughput', 'Terminadas por semana (últimas 4)', '3 por semana'],
      ['wip', 'Trabajo en curso', '1'],
      ['blocked', 'Bloqueadas', '1'],
    ]);
    expect(toKpis({ ...metrics.summary, medianCycleDays: null })[1]?.value).toBe('—');
  });
});
