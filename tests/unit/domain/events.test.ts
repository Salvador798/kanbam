import { describe, expect, it } from 'vitest';
import {
  addColumn,
  addComment,
  addLabel,
  addSubtask,
  archiveTask,
  blockTask,
  deleteComment,
  deleteTask,
  diffBoard,
  editComment,
  moveColumn,
  moveTask,
  removeColumn,
  removeLabel,
  renameColumn,
  restoreTask,
  setColumnWipLimit,
  setDoneColumn,
  unblockTask,
  updateLabel,
  updateTask,
} from '../../../src/domain/index.ts';
import type { Board, BoardEvent } from '../../../src/domain/index.ts';
import { ctx, emptyBoard, unwrapOk, withTask } from './helpers.ts';

const AT = '2026-09-09T09:00:00.000Z';

function diff(before: Board | null, after: Board | null, origin: 'user' | 'undo' = 'user'): readonly BoardEvent[] {
  return diffBoard(before, after, { ctx: ctx(AT, 'ev'), origin });
}

function types(events: readonly BoardEvent[]): string[] {
  return events.map((e) => e.type);
}

describe('diffBoard', () => {
  it('returns nothing for identical snapshots and for null/null', () => {
    const board = emptyBoard();
    expect(diff(board, board)).toEqual([]);
    expect(diff(null, null)).toEqual([]);
  });

  it('stamps ids from ctx.newId, at = ctx.now, boardId and origin', () => {
    const { board } = withTask(emptyBoard(), { title: 'A' });
    const events = diff(emptyBoard(), board, 'undo');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: 'ev-1', at: AT, boardId: 'board-test', origin: 'undo', type: 'task.created', title: 'A', columnId: 'todo' });
  });

  it('emits board.created with one task.created per task, and board.deleted', () => {
    const { board } = withTask(withTask(emptyBoard(), { title: 'A' }).board, { title: 'B' });
    expect(types(diff(null, board))).toEqual(['board.created', 'task.created', 'task.created']);
    expect(types(diff(board, null))).toEqual(['board.deleted']);
  });

  it('emits board.renamed, board.archived and board.restored', () => {
    const base = emptyBoard();
    const renamed = { ...base, name: 'Otro' };
    expect(diff(base, renamed)).toMatchObject([{ type: 'board.renamed', from: 'Test board', to: 'Otro' }]);
    const archived = { ...base, archivedAt: AT };
    expect(types(diff(base, archived))).toEqual(['board.archived']);
    expect(types(diff(archived, base))).toEqual(['board.restored']);
  });

  it('emits task.moved once for a cross-column move and not for in-column reorder', () => {
    let board = withTask(emptyBoard(), { title: 'A' }).board;
    const b = withTask(board, { title: 'B' });
    board = b.board;
    const moved = unwrapOk(moveTask(board, b.id, 'done', ctx()));
    expect(diff(board, moved)).toMatchObject([{ type: 'task.moved', taskId: b.id, from: 'todo', to: 'done' }]);

    const reordered = unwrapOk(moveTask(board, b.id, 'todo', ctx(), { index: 0 }));
    expect(reordered.tasks.map((t) => t.order)).not.toEqual(board.tasks.map((t) => t.order));
    expect(diff(board, reordered)).toEqual([]);
  });

  it('undo-style reverse diff yields the inverse task.moved', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const moved = unwrapOk(moveTask(board, id, 'in_progress', ctx()));
    expect(diff(moved, board, 'undo')).toMatchObject([
      { type: 'task.moved', taskId: id, from: 'in_progress', to: 'todo', origin: 'undo' },
    ]);
  });

  it('emits task.updated with the changed fields only', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const updated = unwrapOk(updateTask(board, id, { title: 'B', priority: 'high', estimate: 3 }, ctx()));
    expect(diff(board, updated)).toMatchObject([
      { type: 'task.updated', taskId: id, fields: ['title', 'priority', 'estimate'] },
    ]);
    const withSub = unwrapOk(addSubtask(board, id, { title: 's' }, ctx()));
    expect(diff(board, withSub)).toMatchObject([{ type: 'task.updated', fields: ['subtasks'] }]);
  });

  it('emits both task.moved and task.updated when updateTask changes column and fields', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const updated = unwrapOk(updateTask(board, id, { title: 'B', columnId: 'done' }, ctx()));
    expect(types(diff(board, updated))).toEqual(['task.moved', 'task.updated']);
  });

  it('emits task.deleted and task.created', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    expect(diff(board, unwrapOk(deleteTask(board, id, ctx())))).toMatchObject([
      { type: 'task.deleted', taskId: id, title: 'A', columnId: 'todo' },
    ]);
  });

  it('emits blocked/unblocked, archived/restored', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const blocked = unwrapOk(blockTask(board, id, 'API', ctx()));
    expect(diff(board, blocked)).toMatchObject([{ type: 'task.blocked', reason: 'API' }]);
    expect(types(diff(blocked, unwrapOk(unblockTask(blocked, id, ctx()))))).toEqual(['task.unblocked']);

    const archived = unwrapOk(archiveTask(board, id, ctx()));
    expect(diff(board, archived)).toMatchObject([{ type: 'task.archived', columnId: 'todo' }]);
    expect(diff(archived, unwrapOk(restoreTask(archived, id, ctx())))).toMatchObject([
      { type: 'task.restored', columnId: 'todo' },
    ]);
  });

  it('emits task.restored (not task.moved) when restore falls back to the first column', () => {
    const r = withTask(emptyBoard(), { title: 'A', columnId: 'in_review' });
    const archived = unwrapOk(archiveTask(r.board, r.id, ctx()));
    const gone = { ...archived, columns: archived.columns.filter((c) => c.id !== 'in_review') };
    const restored = unwrapOk(restoreTask(gone, r.id, ctx()));
    expect(types(diff(gone, restored))).toEqual(['task.restored']);
  });

  it('emits comment events', () => {
    const { board, id } = withTask(emptyBoard(), { title: 'A' });
    const added = unwrapOk(addComment(board, id, 'hola', ctx(AT, 'c')));
    expect(diff(board, added)).toMatchObject([{ type: 'task.commented', commentId: 'c-1' }]);
    const edited = unwrapOk(editComment(added, id, 'c-1', 'chao', ctx()));
    expect(diff(added, edited)).toMatchObject([{ type: 'task.commentEdited', commentId: 'c-1' }]);
    expect(diff(edited, unwrapOk(deleteComment(edited, id, 'c-1', ctx())))).toMatchObject([
      { type: 'task.commentDeleted', commentId: 'c-1' },
    ]);
  });

  it('emits column added/removed/renamed/doneChanged', () => {
    const base = emptyBoard();
    const added = unwrapOk(addColumn(base, { title: 'Nueva' }, ctx()));
    expect(diff(base, added)).toMatchObject([{ type: 'column.added', title: 'Nueva' }]);
    expect(diff(added, base)).toMatchObject([{ type: 'column.removed', title: 'Nueva' }]);
    expect(diff(base, unwrapOk(renameColumn(base, 'todo', 'Backlog', ctx())))).toMatchObject([
      { type: 'column.renamed', columnId: 'todo', from: 'Por hacer', to: 'Backlog' },
    ]);
    expect(diff(base, unwrapOk(setDoneColumn(base, 'in_review', ctx())))).toMatchObject([
      { type: 'column.doneChanged', from: 'done', to: 'in_review' },
    ]);
  });

  it('emits relocation moves and removal when a column with tasks is removed', () => {
    const r = withTask(emptyBoard(), { title: 'A', columnId: 'in_review' });
    const removed = unwrapOk(removeColumn(r.board, 'in_review', ctx(), { moveTasksTo: 'todo' }));
    expect(types(diff(r.board, removed))).toEqual(['column.removed', 'task.moved']);
  });

  it('does not log column reorder, WIP edits or label CRUD', () => {
    const { board: base } = withTask(emptyBoard(), { title: 'A' });
    expect(diff(base, unwrapOk(moveColumn(base, 'done', 0, ctx())))).toEqual([]);
    expect(diff(base, unwrapOk(setColumnWipLimit(base, 'todo', 9, ctx())))).toEqual([]);

    const labeled = unwrapOk(addLabel(base, { name: 'UI', color: 'blue' }, ctx()));
    expect(diff(base, labeled)).toEqual([]);
    const labelId = labeled.labels[0]?.id ?? '';
    const attached = unwrapOk(updateTask(labeled, labeled.tasks[0]?.id ?? '', { labelIds: [labelId] }, ctx()));
    expect(diff(labeled, attached)).toMatchObject([{ type: 'task.updated', fields: ['labelIds'] }]);
    expect(diff(attached, unwrapOk(updateLabel(attached, labelId, { name: 'Interfaz', color: 'red' }, ctx())))).toEqual([]);
    expect(diff(attached, unwrapOk(removeLabel(attached, labelId, ctx())))).toEqual([]);
  });
});
