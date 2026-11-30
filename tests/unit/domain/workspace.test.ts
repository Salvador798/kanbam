import { describe, expect, it } from 'vitest';
import {
  addBoard,
  archiveBoard,
  createWorkspace,
  deleteBoard,
  duplicateBoard,
  renameBoard,
  restoreBoard,
  setActiveBoard,
} from '../../../src/domain/index.ts';
import { ctx, unwrapErr, unwrapOk } from './helpers.ts';

function twoBoards() {
  const context = ctx('2026-01-01T00:00:00.000Z', 'w');
  const ws = createWorkspace(context);
  const withSecond = unwrapOk(addBoard(ws, 'Segundo', context));
  return { ws: withSecond, first: ws.boards[0]?.id ?? '', second: withSecond.boards[1]?.id ?? '' };
}

describe('workspace', () => {
  it('creates one default board that is active', () => {
    const ws = createWorkspace(ctx());
    expect(ws.boards).toHaveLength(1);
    expect(ws.activeBoardId).toBe(ws.boards[0]?.id);
    expect(ws.boards[0]?.name).toBe('Mi tablero');
    expect(ws.boards[0]?.rev).toBe(0);
  });

  it('adds boards validating the name', () => {
    const { ws } = twoBoards();
    expect(ws.boards.map((b) => b.name)).toEqual(['Mi tablero', 'Segundo']);
    expect(unwrapErr(addBoard(ws, '  ', ctx())).code).toBe('EMPTY_BOARD_NAME');
    expect(unwrapErr(addBoard(ws, 'x'.repeat(61), ctx())).code).toBe('BOARD_NAME_TOO_LONG');
  });

  it('renames a board bumping its rev only', () => {
    const { ws, second } = twoBoards();
    const renamed = unwrapOk(renameBoard(ws, second, ' Nuevo ', ctx('2026-02-02T00:00:00.000Z')));
    expect(renamed.boards[1]).toMatchObject({ name: 'Nuevo', rev: 1, updatedAt: '2026-02-02T00:00:00.000Z' });
    expect(renamed.boards[0]?.rev).toBe(0);
    expect(unwrapErr(renameBoard(ws, 'ghost', 'x', ctx())).code).toBe('BOARD_NOT_FOUND');
  });

  it('duplicates a board under a new id with rev 0 and a copy name', () => {
    const { ws, first } = twoBoards();
    const copy = unwrapOk(duplicateBoard(ws, first, ctx('2026-03-03T00:00:00.000Z', 'dup')));
    const created = copy.boards[2];
    expect(created?.id).toBe('dup-1');
    expect(created?.name).toBe('Mi tablero (copia)');
    expect(created?.rev).toBe(0);
    expect(created?.createdAt).toBe('2026-03-03T00:00:00.000Z');
    expect(copy.activeBoardId).toBe(ws.activeBoardId);
  });

  it('truncates long names when duplicating so the copy stays valid', () => {
    const { ws, first } = twoBoards();
    const long = unwrapOk(renameBoard(ws, first, 'x'.repeat(60), ctx()));
    const copy = unwrapOk(duplicateBoard(long, first, ctx()));
    expect(copy.boards[2]?.name.length).toBeLessThanOrEqual(60);
  });

  it('sets the active board and rejects unknown or archived ones', () => {
    const { ws, first, second } = twoBoards();
    expect(unwrapOk(setActiveBoard(ws, second, ctx())).activeBoardId).toBe(second);
    const archived = unwrapOk(archiveBoard(ws, second, ctx()));
    expect(unwrapErr(setActiveBoard(archived, second, ctx())).code).toBe('BOARD_ARCHIVED');
    expect(unwrapErr(setActiveBoard(ws, 'ghost', ctx())).code).toBe('BOARD_NOT_FOUND');
    expect(first).not.toBe(second);
  });

  it('archives a board, moves the active board away from it, and restores it', () => {
    const { ws, first, second } = twoBoards();
    const archived = unwrapOk(archiveBoard(ws, first, ctx('2026-04-04T00:00:00.000Z')));
    expect(archived.boards[0]?.archivedAt).toBe('2026-04-04T00:00:00.000Z');
    expect(archived.boards[0]?.rev).toBe(1);
    expect(archived.activeBoardId).toBe(second);
    expect(unwrapErr(archiveBoard(archived, first, ctx())).code).toBe('BOARD_ARCHIVED');
    expect(unwrapOk(restoreBoard(archived, first, ctx())).boards[0]?.archivedAt).toBeNull();
  });

  it('never archives or deletes the last live board', () => {
    const { ws, first, second } = twoBoards();
    const archived = unwrapOk(archiveBoard(ws, second, ctx()));
    expect(unwrapErr(archiveBoard(archived, first, ctx())).code).toBe('LAST_BOARD');
    expect(unwrapErr(deleteBoard(archived, first, ctx())).code).toBe('LAST_BOARD');
    expect(unwrapErr(deleteBoard(createWorkspace(ctx()), 'x', ctx())).code).toBe('BOARD_NOT_FOUND');
  });

  it('deletes a board and re-points the active board', () => {
    const { ws, first, second } = twoBoards();
    const deleted = unwrapOk(deleteBoard(ws, first, ctx()));
    expect(deleted.boards.map((b) => b.id)).toEqual([second]);
    expect(deleted.activeBoardId).toBe(second);
  });
});
