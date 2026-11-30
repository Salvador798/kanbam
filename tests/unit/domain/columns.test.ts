import { describe, expect, it } from 'vitest';
import {
  addColumn,
  getTasksByColumn,
  moveColumn,
  removeColumn,
  renameColumn,
  setColumnWipLimit,
  setDoneColumn,
} from '../../../src/domain/index.ts';
import { ctx, emptyBoard, invariantViolations, unwrapErr, unwrapOk, withTask } from './helpers.ts';

describe('addColumn', () => {
  it('appends a non-done column with a ctx-generated id (never from the title)', () => {
    const board = unwrapOk(addColumn(emptyBoard(), { title: '  Bloqueado ', wipLimit: 2 }, ctx()));
    const added = board.columns[4];
    expect(added).toEqual({ id: 'id-1', title: 'Bloqueado', wipLimit: 2, isDone: false });
    expect(board.rev).toBe(1);
  });

  it('inserts at an index and rejects invalid positions', () => {
    const board = unwrapOk(addColumn(emptyBoard(), { title: 'Nueva', index: 1 }, ctx()));
    expect(board.columns.map((c) => c.title)[1]).toBe('Nueva');
    expect(unwrapErr(addColumn(emptyBoard(), { title: 'x', index: 9 }, ctx())).code).toBe('INVALID_POSITION');
  });

  it('rejects empty/overlong titles, bad WIP and more than 20 columns', () => {
    expect(unwrapErr(addColumn(emptyBoard(), { title: ' ' }, ctx())).code).toBe('EMPTY_COLUMN_TITLE');
    expect(unwrapErr(addColumn(emptyBoard(), { title: 'x'.repeat(41) }, ctx())).code).toBe('COLUMN_TITLE_TOO_LONG');
    expect(unwrapErr(addColumn(emptyBoard(), { title: 'x', wipLimit: 0 }, ctx())).code).toBe('INVALID_WIP_LIMIT');

    let board = emptyBoard();
    const context = ctx();
    for (let i = board.columns.length; i < 20; i += 1) {
      board = unwrapOk(addColumn(board, { title: `C${i}` }, context));
    }
    expect(board.columns).toHaveLength(20);
    expect(unwrapErr(addColumn(board, { title: 'extra' }, context)).code).toBe('TOO_MANY_COLUMNS');
  });
});

describe('renameColumn, moveColumn, setColumnWipLimit', () => {
  it('renames and rejects unknown columns', () => {
    expect(unwrapOk(renameColumn(emptyBoard(), 'todo', ' Backlog ', ctx())).columns[0]?.title).toBe('Backlog');
    expect(unwrapErr(renameColumn(emptyBoard(), 'nope', 'x', ctx())).code).toBe('COLUMN_NOT_FOUND');
    expect(unwrapErr(renameColumn(emptyBoard(), 'todo', '', ctx())).code).toBe('EMPTY_COLUMN_TITLE');
  });

  it('reorders columns by array position', () => {
    const board = unwrapOk(moveColumn(emptyBoard(), 'done', 0, ctx()));
    expect(board.columns.map((c) => c.id)).toEqual(['done', 'todo', 'in_progress', 'in_review']);
    expect(unwrapErr(moveColumn(emptyBoard(), 'done', 4, ctx())).code).toBe('INVALID_POSITION');
    expect(unwrapErr(moveColumn(emptyBoard(), 'x', 0, ctx())).code).toBe('COLUMN_NOT_FOUND');
  });

  it('edits and clears WIP limits', () => {
    const board = unwrapOk(setColumnWipLimit(emptyBoard(), 'todo', 5, ctx()));
    expect(board.columns[0]?.wipLimit).toBe(5);
    expect(unwrapOk(setColumnWipLimit(board, 'todo', null, ctx())).columns[0]?.wipLimit).toBeNull();
    expect(unwrapErr(setColumnWipLimit(board, 'todo', 1.5, ctx())).code).toBe('INVALID_WIP_LIMIT');
    expect(unwrapErr(setColumnWipLimit(board, 'zzz', 1, ctx())).code).toBe('COLUMN_NOT_FOUND');
  });
});

describe('setDoneColumn', () => {
  it('moves the single isDone flag', () => {
    const board = unwrapOk(setDoneColumn(emptyBoard(), 'in_review', ctx()));
    expect(board.columns.filter((c) => c.isDone).map((c) => c.id)).toEqual(['in_review']);
    expect(unwrapErr(setDoneColumn(emptyBoard(), 'x', ctx())).code).toBe('COLUMN_NOT_FOUND');
  });
});

describe('removeColumn', () => {
  it('removes an empty column', () => {
    const board = unwrapOk(removeColumn(emptyBoard(), 'in_review', ctx()));
    expect(board.columns.map((c) => c.id)).toEqual(['todo', 'in_progress', 'done']);
  });

  it('requires moveTasksTo for a non-empty column and relocates tasks appended in order', () => {
    let board = emptyBoard();
    board = withTask(board, { title: 'D1', columnId: 'todo' }).board;
    board = withTask(board, { title: 'R1', columnId: 'in_review' }).board;
    board = withTask(board, { title: 'R2', columnId: 'in_review' }).board;

    expect(unwrapErr(removeColumn(board, 'in_review', ctx())).code).toBe('COLUMN_NOT_EMPTY');
    expect(unwrapErr(removeColumn(board, 'in_review', ctx(), { moveTasksTo: 'in_review' })).code).toBe('COLUMN_NOT_FOUND');
    expect(unwrapErr(removeColumn(board, 'in_review', ctx(), { moveTasksTo: 'ghost' })).code).toBe('COLUMN_NOT_FOUND');

    const removed = unwrapOk(removeColumn(board, 'in_review', ctx(), { moveTasksTo: 'todo' }));
    expect(getTasksByColumn(removed, 'todo').map((t) => [t.title, t.order])).toEqual([
      ['D1', 0],
      ['R1', 1],
      ['R2', 2],
    ]);
    expect(invariantViolations(removed)).toEqual([]);
  });

  it('rejects the Done column until another one is chosen', () => {
    expect(unwrapErr(removeColumn(emptyBoard(), 'done', ctx())).code).toBe('CANNOT_REMOVE_DONE_COLUMN');
    const switched = unwrapOk(setDoneColumn(emptyBoard(), 'in_review', ctx()));
    expect(unwrapOk(removeColumn(switched, 'done', ctx())).columns).toHaveLength(3);
  });

  it('rejects removing the last remaining column and unknown columns', () => {
    const single = emptyBoard({
      columns: [{ id: 'only', title: 'Única', wipLimit: null, isDone: false }],
    });
    expect(unwrapErr(removeColumn(single, 'only', ctx())).code).toBe('LAST_COLUMN');
    expect(unwrapErr(removeColumn(emptyBoard(), 'zzz', ctx())).code).toBe('COLUMN_NOT_FOUND');
  });

  it('leaves archived tasks in place (they restore into the first column)', () => {
    const r = withTask(emptyBoard(), { title: 'X', columnId: 'in_review' });
    const archived = { ...r.board, tasks: r.board.tasks.map((t) => ({ ...t, archivedAt: '2026-01-01T00:00:00.000Z' })) };
    const removed = unwrapOk(removeColumn(archived, 'in_review', ctx()));
    expect(removed.tasks[0]?.columnId).toBe('in_review');
  });
});
