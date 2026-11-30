import { describe, expect, it } from 'vitest';
import {
  addComment,
  archiveTask,
  blockTask,
  createBoard,
  createDefaultColumns,
  deleteComment,
  deleteTask,
  editComment,
  getBoardWipEvaluations,
  getTasksByColumn,
  moveTask,
  restoreTask,
  unblockTask,
  updateTask,
  validateEstimate,
  validateStartDate,
  createTask,
  addLabel,
} from '../../../src/domain/index.ts';
import { ctx, emptyBoard, invariantViolations, unwrapErr, unwrapOk, withTask } from './helpers.ts';

describe('rev and updatedAt', () => {
  it('increments rev by exactly 1 and stamps updatedAt on every successful op', () => {
    const later = '2027-02-01T08:00:00.000Z';
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(board.rev).toBe(1);
    const moved = unwrapOk(moveTask(board, id, 'done', ctx(later)));
    expect(moved.rev).toBe(2);
    expect(moved.updatedAt).toBe(later);
    expect(moved.tasks[0]?.updatedAt).toBe(later);
  });

  it('does not change rev on failure', () => {
    const board = emptyBoard({ rev: 7 });
    expect(unwrapErr(deleteTask(board, 'nope', ctx())).code).toBe('TASK_NOT_FOUND');
    expect(board.rev).toBe(7);
  });
});

describe('createBoard and default columns', () => {
  it('creates a rev 0 board with the default columns and ids from ctx', () => {
    const board = createBoard(ctx('2026-05-05T00:00:00.000Z', 'x'));
    expect(board.rev).toBe(0);
    expect(board.id).toBe('x-1');
    expect(board.columns.map((c) => c.id)).toEqual(['x-2', 'x-3', 'x-4', 'x-5']);
    expect(board.columns.filter((c) => c.isDone)).toHaveLength(1);
    expect(board.columns[1]?.wipLimit).toBe(3);
    expect(board.columns[2]?.wipLimit).toBe(2);
    expect(board.createdAt).toBe('2026-05-05T00:00:00.000Z');
    expect(createDefaultColumns(ctx()).at(-1)?.isDone).toBe(true);
  });
});

describe('arbitrary column ids', () => {
  it('creates and moves tasks across uuid-like column ids', () => {
    const board = createBoard(ctx());
    const [first, , , last] = board.columns;
    const created = unwrapOk(
      createTask(board, { title: 'Cualquiera', columnId: first?.id ?? '' }, ctx()),
    );
    const taskId = created.tasks[0]?.id ?? '';
    const moved = unwrapOk(moveTask(created, taskId, last?.id ?? '', ctx()));
    expect(getTasksByColumn(moved, last?.id ?? '')).toHaveLength(1);
    expect(unwrapErr(moveTask(moved, taskId, 'todo', ctx())).code).toBe('INVALID_COLUMN');
  });

  it('defaults to the first column when none is given', () => {
    const created = unwrapOk(createTask(emptyBoard(), { title: 'x' }, ctx()));
    expect(created.tasks[0]?.columnId).toBe('todo');
  });
});

describe('estimate and startDate', () => {
  it('validates the 0 < n <= 999 estimate boundary', () => {
    expect(unwrapOk(validateEstimate(null))).toBeNull();
    expect(unwrapOk(validateEstimate(999))).toBe(999);
    expect(unwrapOk(validateEstimate(0.5))).toBe(0.5);
    for (const bad of [0, -1, 1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(unwrapErr(validateEstimate(bad)).code).toBe('INVALID_ESTIMATE');
    }
  });

  it('validates startDate calendar dates', () => {
    expect(unwrapOk(validateStartDate('2026-02-28'))).toBe('2026-02-28');
    expect(unwrapErr(validateStartDate('2026-02-30')).code).toBe('INVALID_START_DATE');
  });

  it('rejects invalid values through createTask and updateTask', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(unwrapErr(createTask(board, { title: 'B', estimate: 0 }, ctx())).code).toBe('INVALID_ESTIMATE');
    expect(unwrapErr(createTask(board, { title: 'B', startDate: 'x' }, ctx())).code).toBe(
      'INVALID_START_DATE',
    );
    expect(unwrapErr(updateTask(board, id, { estimate: 1000 }, ctx())).code).toBe('INVALID_ESTIMATE');
    expect(unwrapOk(updateTask(board, id, { estimate: 8, startDate: '2026-03-01' }, ctx())).tasks[0]?.estimate).toBe(8);
  });
});

describe('block and unblock', () => {
  it('blocks with a trimmed reason and since = now', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const blocked = unwrapOk(blockTask(board, id, '  Espera API  ', ctx('2026-03-03T00:00:00.000Z')));
    expect(blocked.tasks[0]?.blocked).toEqual({ reason: 'Espera API', since: '2026-03-03T00:00:00.000Z' });
  });

  it('rejects empty and overlong reasons', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(unwrapErr(blockTask(board, id, '   ', ctx())).code).toBe('INVALID_BLOCK_REASON');
    expect(unwrapErr(blockTask(board, id, 'x'.repeat(201), ctx())).code).toBe('INVALID_BLOCK_REASON');
  });

  it('keeps the original since when re-blocking and unblocks', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const first = unwrapOk(blockTask(board, id, 'uno', ctx('2026-03-03T00:00:00.000Z')));
    const second = unwrapOk(blockTask(first, id, 'dos', ctx('2026-04-04T00:00:00.000Z')));
    expect(second.tasks[0]?.blocked).toEqual({ reason: 'dos', since: '2026-03-03T00:00:00.000Z' });
    expect(unwrapOk(unblockTask(second, id, ctx())).tasks[0]?.blocked).toBeNull();
  });

  it('rejects unblocking a task that is not blocked', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(unwrapErr(unblockTask(board, id, ctx())).code).toBe('TASK_NOT_BLOCKED');
  });
});

describe('archive and restore', () => {
  function threeInTodo() {
    let board = emptyBoard();
    const ids: string[] = [];
    for (const title of ['A', 'B', 'C']) {
      const r = withTask(board, { title });
      board = r.board;
      ids.push(r.id);
    }
    return { board, ids };
  }

  it('excludes archived tasks from order and renumbers the rest', () => {
    const { board, ids } = threeInTodo();
    const archived = unwrapOk(archiveTask(board, ids[0] ?? '', ctx('2026-06-06T00:00:00.000Z')));
    expect(archived.tasks.find((t) => t.id === ids[0])?.archivedAt).toBe('2026-06-06T00:00:00.000Z');
    expect(getTasksByColumn(archived, 'todo').map((t) => [t.title, t.order])).toEqual([
      ['B', 0],
      ['C', 1],
    ]);
    expect(invariantViolations(archived)).toEqual([]);
  });

  it('excludes archived tasks from WIP', () => {
    let board = emptyBoard();
    const ids: string[] = [];
    for (const title of ['1', '2', '3']) {
      const r = withTask(board, { title, columnId: 'in_progress' });
      board = r.board;
      ids.push(r.id);
    }
    expect(getBoardWipEvaluations(board).in_progress?.status).toBe('at_limit');
    const archived = unwrapOk(archiveTask(board, ids[0] ?? '', ctx()));
    expect(getBoardWipEvaluations(archived).in_progress?.count).toBe(2);
    expect(
      unwrapOk(createTask(archived, { title: '4', columnId: 'in_progress' }, ctx(), { enforceWipLimit: true }))
        .tasks.length,
    ).toBe(4);
  });

  it('rejects mutating an archived task and double archive', () => {
    const { board, ids } = threeInTodo();
    const archived = unwrapOk(archiveTask(board, ids[0] ?? '', ctx()));
    expect(unwrapErr(updateTask(archived, ids[0] ?? '', { title: 'x' }, ctx())).code).toBe('TASK_ARCHIVED');
    expect(unwrapErr(moveTask(archived, ids[0] ?? '', 'done', ctx())).code).toBe('TASK_ARCHIVED');
    expect(unwrapErr(archiveTask(archived, ids[0] ?? '', ctx())).code).toBe('TASK_ARCHIVED');
    expect(unwrapErr(addComment(archived, ids[0] ?? '', 'hola', ctx())).code).toBe('TASK_ARCHIVED');
  });

  it('restores appending to its column', () => {
    const { board, ids } = threeInTodo();
    const archived = unwrapOk(archiveTask(board, ids[0] ?? '', ctx()));
    const restored = unwrapOk(restoreTask(archived, ids[0] ?? '', ctx()));
    expect(getTasksByColumn(restored, 'todo').map((t) => [t.title, t.order])).toEqual([
      ['B', 0],
      ['C', 1],
      ['A', 2],
    ]);
    expect(restored.tasks.find((t) => t.id === ids[0])?.archivedAt).toBeNull();
  });

  it('restores into the first column when its column no longer exists', () => {
    let board = emptyBoard();
    const r = withTask(board, { title: 'X', columnId: 'in_review' });
    board = unwrapOk(archiveTask(r.board, r.id, ctx()));
    board = { ...board, columns: board.columns.filter((c) => c.id !== 'in_review') };
    const restored = unwrapOk(restoreTask(board, r.id, ctx()));
    expect(restored.tasks[0]?.columnId).toBe('todo');
    expect(restored.tasks[0]?.order).toBe(0);
    expect(invariantViolations(restored)).toEqual([]);
  });

  it('rejects restoring an active task', () => {
    const { board, ids } = threeInTodo();
    expect(unwrapErr(restoreTask(board, ids[0] ?? '', ctx())).code).toBe('TASK_NOT_ARCHIVED');
  });

  it('deleting an archived task is allowed', () => {
    const { board, ids } = threeInTodo();
    const archived = unwrapOk(archiveTask(board, ids[0] ?? '', ctx()));
    expect(unwrapOk(deleteTask(archived, ids[0] ?? '', ctx())).tasks).toHaveLength(2);
  });
});

describe('comments CRUD', () => {
  it('adds, edits and deletes comments with ctx ids and timestamps', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const added = unwrapOk(addComment(board, id, '  Primer comentario ', ctx('2026-07-01T00:00:00.000Z', 'c')));
    const comment = added.tasks[0]?.comments[0];
    expect(comment).toEqual({
      id: 'c-1',
      body: 'Primer comentario',
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    });

    const edited = unwrapOk(editComment(added, id, 'c-1', 'Editado', ctx('2026-07-02T00:00:00.000Z')));
    expect(edited.tasks[0]?.comments[0]).toMatchObject({
      body: 'Editado',
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-02T00:00:00.000Z',
    });
    expect(unwrapOk(deleteComment(edited, id, 'c-1', ctx())).tasks[0]?.comments).toEqual([]);
    expect(edited.rev).toBe(board.rev + 2);
  });

  it('rejects empty, overlong and unknown comments', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(unwrapErr(addComment(board, id, '  ', ctx())).code).toBe('EMPTY_COMMENT');
    expect(unwrapErr(addComment(board, id, 'x'.repeat(2001), ctx())).code).toBe('COMMENT_TOO_LONG');
    expect(unwrapErr(editComment(board, id, 'zzz', 'hola', ctx())).code).toBe('COMMENT_NOT_FOUND');
    expect(unwrapErr(deleteComment(board, id, 'zzz', ctx())).code).toBe('COMMENT_NOT_FOUND');
    expect(unwrapErr(addComment(board, 'missing', 'hola', ctx())).code).toBe('TASK_NOT_FOUND');
  });
});

describe('labels on tasks', () => {
  it('rejects label ids that are not in board.labels', () => {
    const board = unwrapOk(addLabel(emptyBoard(), { name: 'UI', color: 'blue' }, ctx()));
    expect(unwrapErr(createTask(board, { title: 'x', labelIds: ['ghost'] }, ctx())).code).toBe(
      'LABEL_NOT_FOUND',
    );
  });
});

describe('WIP and ids', () => {
  it('enforces WIP only when requested and counts only active tasks', () => {
    let board = emptyBoard();
    for (const title of ['1', '2']) {
      board = withTask(board, { title, columnId: 'in_review' }).board;
    }
    expect(unwrapErr(createTask(board, { title: '3', columnId: 'in_review' }, ctx(), { enforceWipLimit: true })).code).toBe(
      'WIP_LIMIT_EXCEEDED',
    );
    expect(unwrapOk(createTask(board, { title: '3', columnId: 'in_review' }, ctx())).tasks).toHaveLength(3);
  });

  it('skips generated ids that collide with existing ones', () => {
    const { board } = withTask(emptyBoard(), { title: 'A', id: 'id-1' });
    const next = unwrapOk(createTask(board, { title: 'B' }, ctx()));
    expect(new Set(next.tasks.map((t) => t.id)).size).toBe(2);
  });
});
