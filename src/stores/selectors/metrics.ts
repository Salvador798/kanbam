// Flow metrics (Phase 8): pure functions over the event log. See docs/fase5-diseno.md §2.
//
// Rules (all instants are ISO strings, durations are fractional days, no implicit clock):
// - Days and weeks are bucketed in UTC; weeks are ISO weeks starting on Monday.
// - Start of work: first entry into a column that is neither the board's first column (backlog,
//   as it is now) nor the done column at that moment. Unknown/removed columns count as work.
//   The optional `startDate` field is a plan, not an observation, and is ignored.
// - Completion: last entry into the done column with no later exit. The done column is tracked
//   over time through `column.doneChanged`; on a change, tasks sitting in the old done column
//   lose their completion and tasks sitting in the new one complete at the change time.
//   Archiving keeps a standing completion (restoring into a done column keeps it, into any other
//   column clears it). Deleting clears it and flags the task `deleted`.
// - Completions with origin 'migration' are synthetic: excluded from cycle/lead time, throughput
//   and averages, but they do count in the CFD and in `summary.completed`.
// - Undo/redo are compensating events and replay like any other event.
// - Percentiles use the nearest-rank method.
import type { BoardEvent, EventOrigin } from '../../domain/events.ts';
import type { Board, Column } from '../../domain/model.ts';

export interface ColumnInterval {
  readonly columnId: string;
  readonly from: string;
  readonly to: string | null;
}

export interface Completion {
  readonly at: string;
  readonly origin: EventOrigin;
}

export interface TaskRemoval {
  readonly kind: 'archived' | 'deleted';
  readonly at: string;
}

export interface TaskTimeline {
  readonly taskId: string;
  readonly createdAt: string;
  readonly intervals: readonly ColumnInterval[];
  readonly startedAt: string | null;
  readonly completion: Completion | null;
  readonly removal: TaskRemoval | null;
}

export interface MetricsRange {
  readonly from: string;
  readonly to: string;
}

export interface DurationSample {
  readonly taskId: string;
  readonly completedAt: string;
  readonly days: number;
}

export interface ThroughputWeek {
  /** UTC Monday of the ISO week, `YYYY-MM-DD`. */
  readonly weekStart: string;
  readonly count: number;
}

export interface CfdDay {
  /** UTC day, `YYYY-MM-DD`; the snapshot is taken at the end of that day. */
  readonly date: string;
  readonly counts: Readonly<Record<string, number>>;
}

export interface WipAgingItem {
  readonly taskId: string;
  readonly ageDays: number;
}

export interface WipAgingGroup {
  readonly columnId: string;
  readonly tasks: readonly WipAgingItem[];
}

export interface PercentileValue {
  readonly percentile: number;
  readonly value: number | null;
}

export interface MetricsSummary {
  readonly completed: number;
  readonly avgCycleDays: number | null;
  readonly medianCycleDays: number | null;
  readonly throughputLast4Weeks: number;
  readonly wip: number;
  readonly blocked: number;
}

export interface FlowMetrics {
  readonly range: MetricsRange;
  readonly generatedAt: string;
  readonly columns: readonly Pick<Column, 'id' | 'title' | 'isDone'>[];
  readonly cycleTimes: readonly DurationSample[];
  readonly leadTimes: readonly DurationSample[];
  readonly cyclePercentiles: readonly PercentileValue[];
  readonly leadPercentiles: readonly PercentileValue[];
  readonly throughput: readonly ThroughputWeek[];
  readonly cfd: readonly CfdDay[];
  readonly wipAging: readonly WipAgingGroup[];
  readonly summary: MetricsSummary;
}

export const DEFAULT_PERCENTILES: readonly number[] = [50, 85, 95];

const DAY_MS = 86_400_000;
const ONE_WEEK_DAYS = 7;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface MutableTimeline {
  readonly taskId: string;
  createdAt: string;
  readonly intervals: Mutable<ColumnInterval>[];
  startedAt: string | null;
  completion: Completion | null;
  removal: TaskRemoval | null;
}

const ms = (iso: string): number => Date.parse(iso);
const daysBetween = (fromIso: string, toIso: string): number =>
  Math.max(0, (ms(toIso) - ms(fromIso)) / DAY_MS);
const isoDay = (t: number): string => new Date(t).toISOString().slice(0, 10);
const dayStart = (t: number): number => Math.floor(t / DAY_MS) * DAY_MS;
/** Monday 00:00 UTC of the week containing `t` (epoch day 0 was a Thursday). */
const weekStart = (t: number): number => {
  const day = Math.floor(t / DAY_MS);
  return (day - ((((day + 3) % ONE_WEEK_DAYS) + ONE_WEEK_DAYS) % ONE_WEEK_DAYS)) * DAY_MS;
};

function sortedByTime(events: readonly BoardEvent[]): readonly BoardEvent[] {
  const keyed = events.map((event, index) => ({ event, index, t: ms(event.at) }));
  let ordered = true;
  for (let i = 1; i < keyed.length && ordered; i += 1) {
    if ((keyed[i]?.t ?? 0) < (keyed[i - 1]?.t ?? 0)) ordered = false;
  }
  if (ordered) return events;
  return keyed.sort((a, b) => a.t - b.t || a.index - b.index).map((k) => k.event);
}

export function replayTaskTimelines(
  board: Board,
  events: readonly BoardEvent[],
): readonly TaskTimeline[] {
  const ordered = sortedByTime(events);
  const backlogId = board.columns[0]?.id ?? null;
  const firstDoneChange = ordered.find((event) => event.type === 'column.doneChanged');
  let doneId: string | null =
    firstDoneChange?.type === 'column.doneChanged'
      ? firstDoneChange.from
      : (board.columns.find((column) => column.isDone)?.id ?? null);
  const boardCreatedAt = new Map(board.tasks.map((task) => [task.id, task.createdAt]));
  const timelines = new Map<string, MutableTimeline>();

  const ensure = (taskId: string, at: string): MutableTimeline => {
    const known = timelines.get(taskId);
    if (known !== undefined) return known;
    const fresh: MutableTimeline = {
      taskId,
      createdAt: boardCreatedAt.get(taskId) ?? at,
      intervals: [],
      startedAt: null,
      completion: null,
      removal: null,
    };
    timelines.set(taskId, fresh);
    return fresh;
  };
  const current = (t: MutableTimeline): Mutable<ColumnInterval> | undefined => {
    const last = t.intervals[t.intervals.length - 1];
    return last !== undefined && last.to === null ? last : undefined;
  };
  const leave = (t: MutableTimeline, at: string): void => {
    const open = current(t);
    if (open !== undefined) open.to = at;
  };
  const enter = (
    t: MutableTimeline,
    columnId: string,
    at: string,
    origin: EventOrigin,
    keepCompletion: boolean,
  ): void => {
    t.intervals.push({ columnId, from: at, to: null });
    if (t.startedAt === null && columnId !== backlogId && columnId !== doneId) t.startedAt = at;
    if (columnId !== doneId) t.completion = null;
    else if (!keepCompletion || t.completion === null) t.completion = { at, origin };
  };

  for (const event of ordered) {
    switch (event.type) {
      case 'task.created': {
        const known = timelines.get(event.taskId);
        const t = known ?? ensure(event.taskId, event.at);
        if (known === undefined) t.createdAt = event.at;
        leave(t, event.at);
        t.removal = null;
        enter(t, event.columnId, event.at, event.origin, false);
        break;
      }
      case 'task.moved': {
        const t = ensure(event.taskId, event.at);
        leave(t, event.at);
        t.removal = null;
        enter(t, event.to, event.at, event.origin, false);
        break;
      }
      case 'task.archived':
      case 'task.deleted': {
        const t = ensure(event.taskId, event.at);
        leave(t, event.at);
        const kind = event.type === 'task.archived' ? 'archived' : 'deleted';
        t.removal = { kind, at: event.at };
        if (kind === 'deleted') t.completion = null;
        break;
      }
      case 'task.restored': {
        const t = ensure(event.taskId, event.at);
        leave(t, event.at);
        t.removal = null;
        enter(t, event.columnId, event.at, event.origin, true);
        break;
      }
      case 'column.doneChanged': {
        doneId = event.to;
        for (const t of timelines.values()) {
          const open = t.removal === null ? current(t) : undefined;
          if (open === undefined) continue;
          if (open.columnId === event.to) {
            if (t.completion === null) t.completion = { at: event.at, origin: event.origin };
          } else if (open.columnId === event.from) {
            t.completion = null;
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return [...timelines.values()];
}

const inRange = (iso: string, range: MetricsRange): boolean =>
  ms(iso) >= ms(range.from) && ms(iso) <= ms(range.to);

function samples(
  timelines: readonly TaskTimeline[],
  range: MetricsRange,
  startOf: (t: TaskTimeline) => string | null,
): readonly DurationSample[] {
  const out: DurationSample[] = [];
  for (const t of timelines) {
    const { completion } = t;
    if (completion === null || completion.origin === 'migration') continue;
    if (t.removal?.kind === 'deleted' || !inRange(completion.at, range)) continue;
    const startIso = startOf(t);
    if (startIso === null) continue;
    out.push({
      taskId: t.taskId,
      completedAt: completion.at,
      days: daysBetween(startIso, completion.at),
    });
  }
  return out.sort((a, b) => ms(a.completedAt) - ms(b.completedAt));
}

export function cycleTimes(
  timelines: readonly TaskTimeline[],
  range: MetricsRange,
): readonly DurationSample[] {
  return samples(timelines, range, (t) => t.startedAt);
}

export function leadTimes(
  timelines: readonly TaskTimeline[],
  range: MetricsRange,
): readonly DurationSample[] {
  return samples(timelines, range, (t) => t.createdAt);
}

export function throughputByWeek(
  timelines: readonly TaskTimeline[],
  range: MetricsRange,
): readonly ThroughputWeek[] {
  const fromMs = ms(range.from);
  const toMs = ms(range.to);
  if (toMs < fromMs) return [];
  const first = weekStart(fromMs);
  const weeks = Math.round((weekStart(toMs) - first) / (ONE_WEEK_DAYS * DAY_MS)) + 1;
  const counts = new Array<number>(weeks).fill(0);
  for (const t of timelines) {
    const { completion } = t;
    if (completion === null || completion.origin === 'migration') continue;
    if (t.removal?.kind === 'deleted' || !inRange(completion.at, range)) continue;
    const index = Math.round((weekStart(ms(completion.at)) - first) / (ONE_WEEK_DAYS * DAY_MS));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  return counts.map((count, index) => ({
    weekStart: isoDay(first + index * ONE_WEEK_DAYS * DAY_MS),
    count,
  }));
}

export function cfd(
  timelines: readonly TaskTimeline[],
  columns: readonly Column[],
  range: MetricsRange,
): readonly CfdDay[] {
  const fromMs = ms(range.from);
  const toMs = ms(range.to);
  if (toMs < fromMs) return [];
  const base = dayStart(fromMs);
  const n = Math.floor(toMs / DAY_MS) - Math.floor(fromMs / DAY_MS) + 1;
  const diffs = new Map(columns.map((column) => [column.id, new Int32Array(n + 1)]));
  const add = (columnId: string, first: number, last: number): void => {
    const diff = diffs.get(columnId);
    const lo = Math.max(0, first);
    const hi = Math.min(n - 1, last);
    if (diff === undefined || lo > hi) return;
    diff[lo] = (diff[lo] ?? 0) + 1;
    diff[hi + 1] = (diff[hi + 1] ?? 0) - 1;
  };
  // In a column at the end of day d  <=>  from < end(d) && (to === null || to >= end(d)).
  for (const t of timelines) {
    for (const interval of t.intervals) {
      add(
        interval.columnId,
        Math.floor((ms(interval.from) - base) / DAY_MS),
        interval.to === null ? n - 1 : Math.floor((ms(interval.to) - base) / DAY_MS) - 1,
      );
    }
    // Done is cumulative: a completed task archived from Done keeps counting there.
    const last = t.intervals[t.intervals.length - 1];
    if (t.removal?.kind === 'archived' && t.completion !== null && last !== undefined) {
      add(last.columnId, Math.floor((ms(t.removal.at) - base) / DAY_MS), n - 1);
    }
  }
  const running = new Map(columns.map((column) => [column.id, 0]));
  const days: CfdDay[] = [];
  for (let d = 0; d < n; d += 1) {
    const counts: Record<string, number> = {};
    for (const column of columns) {
      const next = (running.get(column.id) ?? 0) + (diffs.get(column.id)?.[d] ?? 0);
      running.set(column.id, next);
      counts[column.id] = next;
    }
    days.push({ date: isoDay(base + d * DAY_MS), counts });
  }
  return days;
}

export function wipAging(
  timelines: readonly TaskTimeline[],
  now: string,
  columns: readonly Column[],
): readonly WipAgingGroup[] {
  const backlogId = columns[0]?.id;
  const groups = new Map<string, WipAgingItem[]>();
  for (const column of columns) {
    if (column.id !== backlogId && !column.isDone) groups.set(column.id, []);
  }
  for (const t of timelines) {
    if (t.removal !== null || t.completion !== null || t.startedAt === null) continue;
    const last = t.intervals[t.intervals.length - 1];
    const group = last !== undefined && last.to === null ? groups.get(last.columnId) : undefined;
    group?.push({ taskId: t.taskId, ageDays: daysBetween(t.startedAt, now) });
  }
  return [...groups.entries()]
    .filter(([, tasks]) => tasks.length > 0)
    .map(([columnId, tasks]) => ({
      columnId,
      tasks: tasks.sort((a, b) => b.ageDays - a.ageDays || a.taskId.localeCompare(b.taskId)),
    }));
}

/** Nearest-rank percentile: the value at rank `ceil(p/100 * n)` (minimum 1) of the sorted values. */
export function percentiles(
  values: readonly number[],
  ps: readonly number[] = DEFAULT_PERCENTILES,
): readonly PercentileValue[] {
  const sorted = [...values].sort((a, b) => a - b);
  return ps.map((percentile) => {
    if (sorted.length === 0) return { percentile, value: null };
    const rank = Math.min(sorted.length, Math.max(1, Math.ceil((percentile / 100) * sorted.length)));
    return { percentile, value: sorted[rank - 1] ?? null };
  });
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? null)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

const FOUR_WEEKS_MS = 4 * ONE_WEEK_DAYS * DAY_MS;

export function summary(
  board: Board,
  timelines: readonly TaskTimeline[],
  range: MetricsRange,
  now: string,
): MetricsSummary {
  const cycle = cycleTimes(timelines, range).map((sample) => sample.days);
  const nowMs = ms(now);
  let completed = 0;
  let recent = 0;
  for (const t of timelines) {
    const { completion } = t;
    if (completion === null || t.removal?.kind === 'deleted') continue;
    completed += 1;
    const at = ms(completion.at);
    if (completion.origin !== 'migration' && at > nowMs - FOUR_WEEKS_MS && at <= nowMs) recent += 1;
  }
  return {
    completed,
    avgCycleDays: cycle.length === 0 ? null : cycle.reduce((a, b) => a + b, 0) / cycle.length,
    medianCycleDays: median(cycle),
    throughputLast4Weeks: recent,
    wip: wipAging(timelines, now, board.columns).reduce((n, g) => n + g.tasks.length, 0),
    blocked: board.tasks.filter((task) => task.blocked !== null && task.archivedAt === null).length,
  };
}

export function computeFlowMetrics(
  board: Board,
  events: readonly BoardEvent[],
  range: MetricsRange,
  now: string,
): FlowMetrics {
  const timelines = replayTaskTimelines(board, events);
  const cycle = cycleTimes(timelines, range);
  const lead = leadTimes(timelines, range);
  return {
    range,
    generatedAt: now,
    columns: board.columns.map(({ id, title, isDone }) => ({ id, title, isDone })),
    cycleTimes: cycle,
    leadTimes: lead,
    cyclePercentiles: percentiles(cycle.map((s) => s.days)),
    leadPercentiles: percentiles(lead.map((s) => s.days)),
    throughput: throughputByWeek(timelines, range),
    cfd: cfd(timelines, board.columns, range),
    wipAging: wipAging(timelines, now, board.columns),
    summary: summary(board, timelines, range, now),
  };
}
