import { createBoard } from './board.ts';
import { domainFail } from './internal.ts';
import { BOARD_NAME_MAX_LENGTH } from './model.ts';
import type { Board, Ctx, DomainError, Result, Workspace } from './model.ts';
import { validateBoardName } from './validation.ts';

type WorkspaceResult = Result<Workspace, DomainError>;

function boardNotFound(): Result<never, DomainError> {
  return domainFail('BOARD_NOT_FOUND', 'No se encontró el tablero solicitado.');
}

function isLive(board: Board): boolean {
  return board.archivedAt === null;
}

function replaceBoard(workspace: Workspace, updated: Board): readonly Board[] {
  return workspace.boards.map((board) => (board.id === updated.id ? updated : board));
}

function bump(board: Board, changes: Partial<Board>, ctx: Ctx): Board {
  return { ...board, ...changes, rev: board.rev + 1, updatedAt: ctx.now };
}

/** Workspace with a single default board that becomes the active one. */
export function createWorkspace(ctx: Ctx, options: { readonly name?: string } = {}): Workspace {
  const board = createBoard(ctx, options.name === undefined ? {} : { name: options.name });
  return { boards: [board], activeBoardId: board.id };
}

export function addBoard(workspace: Workspace, name: string, ctx: Ctx): WorkspaceResult {
  const validated = validateBoardName(name);
  if (!validated.ok) return validated;
  const board = createBoard(ctx, { name: validated.value });
  return { ok: true, value: { ...workspace, boards: [...workspace.boards, board] } };
}

export function renameBoard(
  workspace: Workspace,
  boardId: string,
  name: string,
  ctx: Ctx,
): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  const validated = validateBoardName(name);
  if (!validated.ok) return validated;
  return {
    ok: true,
    value: { ...workspace, boards: replaceBoard(workspace, bump(board, { name: validated.value }, ctx)) },
  };
}

/** Copies a board under a new id (tasks, labels and templates keep their scoped ids). */
export function duplicateBoard(workspace: Workspace, boardId: string, ctx: Ctx): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  const id = ctx.newId();
  if (workspace.boards.some((item) => item.id === id)) {
    return domainFail('DUPLICATE_ID', 'No se pudo generar un identificador único.');
  }
  const suffix = ' (copia)';
  const name = `${board.name.slice(0, BOARD_NAME_MAX_LENGTH - suffix.length)}${suffix}`;
  const copy: Board = {
    ...board,
    id,
    name,
    rev: 0,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    archivedAt: null,
  };
  return { ok: true, value: { ...workspace, boards: [...workspace.boards, copy] } };
}

function nextActiveId(boards: readonly Board[], current: string, removedId: string): string | null {
  if (current !== removedId) return current;
  return boards.find((board) => board.id !== removedId && isLive(board))?.id ?? null;
}

export function archiveBoard(workspace: Workspace, boardId: string, ctx: Ctx): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  if (!isLive(board)) {
    return domainFail('BOARD_ARCHIVED', 'El tablero ya está archivado.');
  }
  const activeBoardId = nextActiveId(workspace.boards, workspace.activeBoardId, boardId);
  if (activeBoardId === null) {
    return domainFail('LAST_BOARD', 'Debe quedar al menos un tablero activo.');
  }
  return {
    ok: true,
    value: {
      boards: replaceBoard(workspace, bump(board, { archivedAt: ctx.now }, ctx)),
      activeBoardId,
    },
  };
}

export function restoreBoard(workspace: Workspace, boardId: string, ctx: Ctx): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  if (isLive(board)) {
    return domainFail('INVALID_ACTIVE_BOARD', 'El tablero no está archivado.');
  }
  return {
    ok: true,
    value: { ...workspace, boards: replaceBoard(workspace, bump(board, { archivedAt: null }, ctx)) },
  };
}

export function deleteBoard(workspace: Workspace, boardId: string, _ctx: Ctx): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  const activeBoardId = nextActiveId(workspace.boards, workspace.activeBoardId, boardId);
  const boards = workspace.boards.filter((item) => item.id !== boardId);
  const hasLive = boards.some(isLive);
  if (activeBoardId === null || !hasLive) {
    return domainFail('LAST_BOARD', 'Debe quedar al menos un tablero activo.');
  }
  return { ok: true, value: { boards, activeBoardId } };
}

export function setActiveBoard(workspace: Workspace, boardId: string, _ctx: Ctx): WorkspaceResult {
  const board = workspace.boards.find((item) => item.id === boardId);
  if (board === undefined) return boardNotFound();
  if (!isLive(board)) {
    return domainFail('BOARD_ARCHIVED', 'No se puede activar un tablero archivado.');
  }
  return { ok: true, value: { ...workspace, activeBoardId: boardId } };
}
