import { describe, expect, it } from 'vitest';
import {
  cfd,
  computeFlowMetrics,
  cycleTimes,
  leadTimes,
  percentiles,
  replayTaskTimelines,
  summary,
  throughputByWeek,
  wipAging,
} from '../../../../src/stores/selectors/metrics.ts';
import type { BoardEvent, EventOrigin } from '../../../../src/domain/events.ts';
import type { Board, Task } from '../../../../src/domain/model.ts';
import { emptyBoard } from '../../../support/v3.ts';

let seq = 0;
type Body =
  | { type: 'task.created' | 'task.deleted'; taskId: string; columnId: string }
  | { type: 'task.moved'; taskId: string; from: string; to: string }
  | { type: 'task.archived' | 'task.restored'; taskId: string; columnId: string }
  | { type: 'column.doneChanged'; from: string; to: string }
  | { type: 'column.removed'; columnId: string }
  | { type: 'task.blocked'; taskId: string; reason: string };

function ev(at: string, body: Body, origin: EventOrigin = 'user'): BoardEvent {
  seq += 1;
  const base = { id: `e${seq}`, boardId: 'board-test', at, origin };
  switch (body.type) {
    case 'task.created':
    case 'task.deleted':
      return { ...base, ...body, title: body.taskId };
    case 'column.removed':
      return { ...base, ...body, title: body.columnId };
    default:
      return { ...base, ...body };
  }
}

const created = (at: string, taskId: string, columnId = 'todo', origin: EventOrigin = 'user') =>
  ev(at, { type: 'task.created', taskId, columnId }, origin);
const moved = (at: string, taskId: string, from: string, to: string, origin: EventOrigin = 'user') =>
  ev(at, { type: 'task.moved', taskId, from, to }, origin);

function taskStub(id: string, columnId: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    description: '',
    columnId,
    order: 0,
    priority: 'medium',
    labelIds: [],
    dueDate: null,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: [],
    comments: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const board = (tasks: readonly Task[] = []): Board => emptyBoard({ tasks });
const find = (timelines: ReturnType<typeof replayTaskTimelines>, id: string) => {
  const found = timelines.find((t) => t.taskId === id);
  if (!found) throw new Error(`no timeline ${id}`);
  return found;
};

const RANGE = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.999Z' };

describe('replayTaskTimelines', () => {
  it('builds intervals, start and completion for a simple flow', () => {
    const t = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T09:00:00.000Z', 'a'),
        moved('2026-01-02T09:00:00.000Z', 'a', 'todo', 'in_progress'),
        moved('2026-01-04T09:00:00.000Z', 'a', 'in_progress', 'done'),
      ]),
      'a',
    );
    expect(t.createdAt).toBe('2026-01-01T09:00:00.000Z');
    expect(t.intervals).toEqual([
      { columnId: 'todo', from: '2026-01-01T09:00:00.000Z', to: '2026-01-02T09:00:00.000Z' },
      { columnId: 'in_progress', from: '2026-01-02T09:00:00.000Z', to: '2026-01-04T09:00:00.000Z' },
      { columnId: 'done', from: '2026-01-04T09:00:00.000Z', to: null },
    ]);
    expect(t.startedAt).toBe('2026-01-02T09:00:00.000Z');
    expect(t.completion).toEqual({ at: '2026-01-04T09:00:00.000Z', origin: 'user' });
    expect(t.removal).toBeNull();
  });

  it('sorts unsorted events by time', () => {
    const t = find(
      replayTaskTimelines(board(), [
        moved('2026-01-02T09:00:00.000Z', 'a', 'todo', 'in_progress'),
        created('2026-01-01T09:00:00.000Z', 'a'),
      ]),
      'a',
    );
    expect(t.intervals).toHaveLength(2);
    expect(t.startedAt).toBe('2026-01-02T09:00:00.000Z');
  });

  it('moving back out of Done clears the completion; re-entering uses the last entry', () => {
    const events = [
      created('2026-01-01T00:00:00.000Z', 'a'),
      moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'in_progress'),
      moved('2026-01-03T00:00:00.000Z', 'a', 'in_progress', 'done'),
      moved('2026-01-04T00:00:00.000Z', 'a', 'done', 'in_progress'),
    ];
    expect(find(replayTaskTimelines(board(), events), 'a').completion).toBeNull();
    const again = find(
      replayTaskTimelines(board(), [
        ...events,
        moved('2026-01-06T00:00:00.000Z', 'a', 'in_progress', 'done'),
      ]),
      'a',
    );
    expect(again.completion?.at).toBe('2026-01-06T00:00:00.000Z');
  });

  it('a done move followed by a compensating undo is not completed', () => {
    const t = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a'),
        moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'done'),
        moved('2026-01-02T00:00:05.000Z', 'a', 'done', 'todo', 'undo'),
      ]),
      'a',
    );
    expect(t.completion).toBeNull();
    expect(t.startedAt).toBeNull();
  });

  it('backlog to Done directly never starts work', () => {
    const t = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a'),
        moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'done'),
      ]),
      'a',
    );
    expect(t.startedAt).toBeNull();
    expect(t.completion?.at).toBe('2026-01-02T00:00:00.000Z');
  });

  it('keeps migration origin on the completion', () => {
    const t = find(
      replayTaskTimelines(board(), [created('2026-01-01T00:00:00.000Z', 'a', 'done', 'migration')]),
      'a',
    );
    expect(t.completion).toEqual({ at: '2026-01-01T00:00:00.000Z', origin: 'migration' });
  });

  it('archiving closes the interval but keeps a standing completion; restore re-opens', () => {
    const base = [
      created('2026-01-01T00:00:00.000Z', 'a'),
      moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'in_progress'),
      moved('2026-01-03T00:00:00.000Z', 'a', 'in_progress', 'done'),
      ev('2026-01-04T00:00:00.000Z', { type: 'task.archived', taskId: 'a', columnId: 'done' }),
    ];
    const archived = find(replayTaskTimelines(board(), base), 'a');
    expect(archived.removal).toEqual({ kind: 'archived', at: '2026-01-04T00:00:00.000Z' });
    expect(archived.completion?.at).toBe('2026-01-03T00:00:00.000Z');
    expect(archived.intervals[2]?.to).toBe('2026-01-04T00:00:00.000Z');

    const restored = find(
      replayTaskTimelines(board(), [
        ...base,
        ev('2026-01-05T00:00:00.000Z', { type: 'task.restored', taskId: 'a', columnId: 'done' }),
      ]),
      'a',
    );
    expect(restored.removal).toBeNull();
    expect(restored.completion?.at).toBe('2026-01-03T00:00:00.000Z');
    expect(restored.intervals[3]).toEqual({
      columnId: 'done',
      from: '2026-01-05T00:00:00.000Z',
      to: null,
    });
  });

  it('restoring into a non-done column clears completion', () => {
    const t = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a', 'done'),
        ev('2026-01-02T00:00:00.000Z', { type: 'task.archived', taskId: 'a', columnId: 'done' }),
        ev('2026-01-03T00:00:00.000Z', { type: 'task.restored', taskId: 'a', columnId: 'todo' }),
      ]),
      'a',
    );
    expect(t.completion).toBeNull();
  });

  it('deleted tasks are flagged; undo of the delete re-creates them keeping createdAt', () => {
    const deleted = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a'),
        ev('2026-01-02T00:00:00.000Z', { type: 'task.deleted', taskId: 'a', columnId: 'todo' }),
      ]),
      'a',
    );
    expect(deleted.removal).toEqual({ kind: 'deleted', at: '2026-01-02T00:00:00.000Z' });
    const back = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a'),
        ev('2026-01-02T00:00:00.000Z', { type: 'task.deleted', taskId: 'a', columnId: 'todo' }),
        created('2026-01-03T00:00:00.000Z', 'a', 'todo', 'undo'),
      ]),
      'a',
    );
    expect(back.removal).toBeNull();
    expect(back.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(back.intervals).toHaveLength(2);
  });

  it('handles tasks whose events start mid-history (createdAt from the board task)', () => {
    const t = find(
      replayTaskTimelines(board([taskStub('a', 'done', { createdAt: '2025-12-01T00:00:00.000Z' })]), [
        moved('2026-01-02T00:00:00.000Z', 'a', 'in_progress', 'done'),
      ]),
      'a',
    );
    expect(t.createdAt).toBe('2025-12-01T00:00:00.000Z');
    expect(t.intervals).toEqual([
      { columnId: 'done', from: '2026-01-02T00:00:00.000Z', to: null },
    ]);
    expect(t.completion?.at).toBe('2026-01-02T00:00:00.000Z');
    expect(t.startedAt).toBeNull();
  });

  it('falls back to the event time when neither board nor created event is known', () => {
    const t = find(
      replayTaskTimelines(board(), [moved('2026-01-02T00:00:00.000Z', 'ghost', 'todo', 'in_progress')]),
      'ghost',
    );
    expect(t.createdAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('treats unknown (removed) columns as work-in-progress columns', () => {
    const t = find(
      replayTaskTimelines(board(), [
        created('2026-01-01T00:00:00.000Z', 'a'),
        moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'gone'),
        ev('2026-01-03T00:00:00.000Z', { type: 'column.removed', columnId: 'gone' }),
      ]),
      'a',
    );
    expect(t.startedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('follows the done column over time when it changes', () => {
    const events = [
      created('2026-01-01T00:00:00.000Z', 'a'),
      created('2026-01-01T00:00:00.000Z', 'b'),
      moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'in_review'),
      moved('2026-01-03T00:00:00.000Z', 'b', 'todo', 'done'),
      // done moves from `done` to `in_review`
      ev('2026-01-05T00:00:00.000Z', { type: 'column.doneChanged', from: 'done', to: 'in_review' }),
    ];
    const current = emptyBoard({
      columns: emptyBoard().columns.map((c) => ({
        ...c,
        isDone: c.id === 'in_review',
      })),
    });
    const timelines = replayTaskTimelines(current, events);
    // b was done in the old done column, no longer
    expect(find(timelines, 'b').completion).toBeNull();
    // a sits in the new done column: completed when the done column changed
    expect(find(timelines, 'a').completion).toEqual({
      at: '2026-01-05T00:00:00.000Z',
      origin: 'user',
    });
    // before the change, `done` was the done column so b's entry did not start work
    expect(find(timelines, 'b').startedAt).toBeNull();
  });
});

describe('cycleTimes / leadTimes', () => {
  const events = [
    created('2026-01-01T00:00:00.000Z', 'a'),
    moved('2026-01-02T12:00:00.000Z', 'a', 'todo', 'in_progress'),
    moved('2026-01-05T12:00:00.000Z', 'a', 'in_progress', 'done'),
    created('2026-01-01T00:00:00.000Z', 'm', 'done', 'migration'),
    created('2026-01-01T00:00:00.000Z', 'skip'),
    moved('2026-01-03T00:00:00.000Z', 'skip', 'todo', 'done'),
    created('2026-01-10T00:00:00.000Z', 'late'),
    moved('2026-01-11T00:00:00.000Z', 'late', 'todo', 'in_progress'),
    moved('2026-02-20T00:00:00.000Z', 'late', 'in_progress', 'done'),
  ];
  const timelines = replayTaskTimelines(board(), events);

  it('measures start to completion in fractional days, excluding migration/no-start/out of range', () => {
    expect(cycleTimes(timelines, RANGE)).toEqual([
      { taskId: 'a', completedAt: '2026-01-05T12:00:00.000Z', days: 3 },
    ]);
  });

  it('measures created to completion; excludes migration, includes direct-to-done', () => {
    expect(leadTimes(timelines, RANGE)).toEqual([
      { taskId: 'skip', completedAt: '2026-01-03T00:00:00.000Z', days: 2 },
      { taskId: 'a', completedAt: '2026-01-05T12:00:00.000Z', days: 4.5 },
    ]);
  });

  it('range is inclusive and excludes deleted tasks', () => {
    const withDeleted = replayTaskTimelines(board(), [
      ...events,
      ev('2026-01-06T00:00:00.000Z', { type: 'task.deleted', taskId: 'a', columnId: 'done' }),
    ]);
    expect(cycleTimes(withDeleted, RANGE)).toEqual([]);
    expect(
      cycleTimes(timelines, { from: '2026-01-05T12:00:00.000Z', to: '2026-01-05T12:00:00.000Z' }),
    ).toHaveLength(1);
  });
});

describe('throughputByWeek', () => {
  it('buckets by UTC ISO week (Monday), zero-filled, excluding migration completions', () => {
    const timelines = replayTaskTimelines(board(), [
      // 2026-01-05 is a Monday
      created('2026-01-01T00:00:00.000Z', 'a'),
      moved('2026-01-04T23:59:59.000Z', 'a', 'todo', 'done'), // Sunday -> week of 2025-12-29
      created('2026-01-01T00:00:00.000Z', 'b'),
      moved('2026-01-05T00:00:00.000Z', 'b', 'todo', 'done'), // Monday 00:00 -> week of 01-05
      created('2026-01-01T00:00:00.000Z', 'c'),
      moved('2026-01-21T10:00:00.000Z', 'c', 'todo', 'done'), // week of 01-19
      created('2026-01-02T00:00:00.000Z', 'm', 'done', 'migration'),
    ]);
    expect(
      throughputByWeek(timelines, { from: '2026-01-01T00:00:00.000Z', to: '2026-01-25T00:00:00.000Z' }),
    ).toEqual([
      { weekStart: '2025-12-29', count: 1 },
      { weekStart: '2026-01-05', count: 1 },
      { weekStart: '2026-01-12', count: 0 },
      { weekStart: '2026-01-19', count: 1 },
    ]);
  });

  it('returns a single zero week for an empty log', () => {
    expect(throughputByWeek([], { from: '2026-01-07T00:00:00.000Z', to: '2026-01-08T00:00:00.000Z' })).toEqual([
      { weekStart: '2026-01-05', count: 0 },
    ]);
  });
});

describe('cfd', () => {
  const columns = emptyBoard().columns;
  const range = { from: '2026-01-01T10:00:00.000Z', to: '2026-01-04T10:00:00.000Z' };

  it('snapshots the count per column at the end of each UTC day', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T09:00:00.000Z', 'a'),
      moved('2026-01-02T09:00:00.000Z', 'a', 'todo', 'in_progress'),
      moved('2026-01-04T00:00:00.000Z', 'a', 'in_progress', 'done'), // at midnight: belongs to Jan 4
      created('2026-01-02T23:00:00.000Z', 'b'),
    ]);
    expect(cfd(timelines, columns, range)).toEqual([
      { date: '2026-01-01', counts: { todo: 1, in_progress: 0, in_review: 0, done: 0 } },
      { date: '2026-01-02', counts: { todo: 1, in_progress: 1, in_review: 0, done: 0 } },
      { date: '2026-01-03', counts: { todo: 1, in_progress: 1, in_review: 0, done: 0 } },
      { date: '2026-01-04', counts: { todo: 1, in_progress: 0, in_review: 0, done: 1 } },
    ]);
  });

  it('includes migration-origin completions in Done', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T00:00:00.000Z', 'm', 'done', 'migration'),
    ]);
    const days = cfd(timelines, columns, range);
    expect(days.every((d) => d.counts['done'] === 1)).toBe(true);
  });

  it('drops archived (not done) and deleted tasks after the event; archived done stays in Done', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T00:00:00.000Z', 'a'),
      ev('2026-01-02T12:00:00.000Z', { type: 'task.archived', taskId: 'a', columnId: 'todo' }),
      created('2026-01-01T00:00:00.000Z', 'd'),
      ev('2026-01-02T12:00:00.000Z', { type: 'task.deleted', taskId: 'd', columnId: 'todo' }),
      created('2026-01-01T00:00:00.000Z', 'x', 'done'),
      ev('2026-01-03T12:00:00.000Z', { type: 'task.archived', taskId: 'x', columnId: 'done' }),
    ]);
    const days = cfd(timelines, columns, range);
    expect(days.map((d) => d.counts['todo'])).toEqual([2, 0, 0, 0]);
    expect(days.map((d) => d.counts['done'])).toEqual([1, 1, 1, 1]);
  });

  it('ignores columns that are no longer in the board (removed mid-range)', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T00:00:00.000Z', 'a'),
      moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'gone'),
      ev('2026-01-03T00:00:00.000Z', { type: 'column.removed', columnId: 'gone' }),
      moved('2026-01-03T00:00:00.000Z', 'a', 'gone', 'todo'),
    ]);
    const days = cfd(timelines, columns, range);
    expect(days.map((d) => d.counts['todo'])).toEqual([1, 0, 1, 1]);
    expect(Object.keys(days[0]?.counts ?? {})).toEqual(['todo', 'in_progress', 'in_review', 'done']);
  });

  it('returns no days for an inverted range', () => {
    expect(cfd([], columns, { from: range.to, to: range.from })).toEqual([]);
  });
});

describe('wipAging', () => {
  const columns = emptyBoard().columns;

  it('lists started, not completed, live tasks grouped by current column in board order', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T00:00:00.000Z', 'p'),
      moved('2026-01-02T00:00:00.000Z', 'p', 'todo', 'in_progress'),
      created('2026-01-01T00:00:00.000Z', 'r'),
      moved('2026-01-05T00:00:00.000Z', 'r', 'todo', 'in_review'),
      created('2026-01-01T00:00:00.000Z', 'back'),
      moved('2026-01-02T00:00:00.000Z', 'back', 'todo', 'in_progress'),
      moved('2026-01-03T00:00:00.000Z', 'back', 'in_progress', 'todo'),
      created('2026-01-01T00:00:00.000Z', 'fin'),
      moved('2026-01-02T00:00:00.000Z', 'fin', 'todo', 'in_progress'),
      moved('2026-01-03T00:00:00.000Z', 'fin', 'in_progress', 'done'),
      created('2026-01-01T00:00:00.000Z', 'arch'),
      moved('2026-01-02T00:00:00.000Z', 'arch', 'todo', 'in_progress'),
      ev('2026-01-03T00:00:00.000Z', { type: 'task.archived', taskId: 'arch', columnId: 'in_progress' }),
    ]);
    expect(wipAging(timelines, '2026-01-08T00:00:00.000Z', columns)).toEqual([
      { columnId: 'in_progress', tasks: [{ taskId: 'p', ageDays: 6 }] },
      { columnId: 'in_review', tasks: [{ taskId: 'r', ageDays: 3 }] },
    ]);
  });

  it('orders tasks oldest first', () => {
    const timelines = replayTaskTimelines(board(), [
      created('2026-01-01T00:00:00.000Z', 'new'),
      moved('2026-01-06T00:00:00.000Z', 'new', 'todo', 'in_progress'),
      created('2026-01-01T00:00:00.000Z', 'old'),
      moved('2026-01-02T00:00:00.000Z', 'old', 'todo', 'in_progress'),
    ]);
    const [group] = wipAging(timelines, '2026-01-08T00:00:00.000Z', columns);
    expect(group?.tasks.map((t) => t.taskId)).toEqual(['old', 'new']);
  });
});

describe('percentiles', () => {
  it('uses nearest-rank on sorted values', () => {
    const values = [10, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(percentiles(values)).toEqual([
      { percentile: 50, value: 5 },
      { percentile: 85, value: 9 },
      { percentile: 95, value: 10 },
    ]);
  });

  it('handles empty, single and extreme percentiles', () => {
    expect(percentiles([])).toEqual([
      { percentile: 50, value: null },
      { percentile: 85, value: null },
      { percentile: 95, value: null },
    ]);
    expect(percentiles([4], [0, 100])).toEqual([
      { percentile: 0, value: 4 },
      { percentile: 100, value: 4 },
    ]);
    expect(percentiles([1, 2, 3, 4], [0, 25, 100])).toEqual([
      { percentile: 0, value: 1 },
      { percentile: 25, value: 1 },
      { percentile: 100, value: 4 },
    ]);
  });
});

describe('summary / computeFlowMetrics', () => {
  const now = '2026-02-05T00:00:00.000Z';
  const events = [
    created('2026-01-01T00:00:00.000Z', 'a'),
    moved('2026-01-02T00:00:00.000Z', 'a', 'todo', 'in_progress'),
    moved('2026-01-04T00:00:00.000Z', 'a', 'in_progress', 'done'), // cycle 2
    created('2026-01-01T00:00:00.000Z', 'b'),
    moved('2026-01-10T00:00:00.000Z', 'b', 'todo', 'in_progress'),
    moved('2026-01-29T00:00:00.000Z', 'b', 'in_progress', 'done'), // cycle 19, last 4 weeks
    created('2026-01-01T00:00:00.000Z', 'w'),
    moved('2026-01-20T00:00:00.000Z', 'w', 'todo', 'in_progress'),
    ev('2026-01-21T00:00:00.000Z', { type: 'task.blocked', taskId: 'w', reason: 'x' }),
  ];
  const current = board([
    taskStub('a', 'done'),
    taskStub('b', 'done'),
    taskStub('w', 'in_progress', { blocked: { reason: 'x', since: '2026-01-21T00:00:00.000Z' } }),
    taskStub('z', 'todo', {
      blocked: { reason: 'y', since: '2026-01-21T00:00:00.000Z' },
      archivedAt: '2026-01-22T00:00:00.000Z',
    }),
  ]);

  it('summarises counts, cycle stats, recent throughput, WIP and blocked (live only)', () => {
    const timelines = replayTaskTimelines(current, events);
    expect(summary(current, timelines, RANGE, now)).toEqual({
      completed: 2,
      avgCycleDays: 10.5,
      medianCycleDays: 10.5,
      throughputLast4Weeks: 1,
      wip: 1,
      blocked: 1,
    });
  });

  it('computeFlowMetrics wires every metric and echoes range, now and columns', () => {
    const metrics = computeFlowMetrics(current, events, RANGE, now);
    expect(metrics.range).toEqual(RANGE);
    expect(metrics.generatedAt).toBe(now);
    expect(metrics.columns.map((c) => c.id)).toEqual(['todo', 'in_progress', 'in_review', 'done']);
    expect(metrics.cycleTimes.map((s) => s.taskId)).toEqual(['a', 'b']);
    expect(metrics.cyclePercentiles[0]).toEqual({ percentile: 50, value: 2 });
    expect(metrics.leadTimes).toHaveLength(2);
    expect(metrics.throughput.reduce((n, w) => n + w.count, 0)).toBe(2);
    expect(metrics.cfd).toHaveLength(31);
    expect(metrics.wipAging[0]?.columnId).toBe('in_progress');
    expect(metrics.summary.wip).toBe(1);
  });

  it('summary is null-safe with no data', () => {
    expect(summary(board(), [], RANGE, now)).toEqual({
      completed: 0,
      avgCycleDays: null,
      medianCycleDays: null,
      throughputLast4Weeks: 0,
      wip: 0,
      blocked: 0,
    });
  });
});

describe('performance', () => {
  it('computes 5k tasks x 20 events in well under the threshold', () => {
    const events: BoardEvent[] = [];
    const cols = ['todo', 'in_progress', 'in_review', 'done'];
    const day = 86_400_000;
    const base = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 5000; i += 1) {
      const id = `t${i}`;
      let t = base + (i % 20) * day;
      events.push(created(new Date(t).toISOString(), id));
      let col = 'todo';
      for (let k = 0; k < 19; k += 1) {
        t += 3_600_000 * (1 + (k % 5));
        const next = cols[(k + i) % cols.length] ?? 'todo';
        if (next === col) continue;
        events.push(moved(new Date(t).toISOString(), id, col, next));
        col = next;
      }
    }
    const start = performance.now();
    const metrics = computeFlowMetrics(board(), events, { from: '2026-01-01T00:00:00.000Z', to: '2026-04-01T00:00:00.000Z' }, '2026-04-01T00:00:00.000Z');
    const elapsed = performance.now() - start;
    console.info(`perf: ${events.length} events -> ${elapsed.toFixed(0)} ms`);
    expect(metrics.cfd.length).toBeGreaterThan(80);
    expect(elapsed).toBeLessThan(1500);
  });
});
