import {
  BLOCK_REASON_MAX_LENGTH,
  BOARD_NAME_MAX_LENGTH,
  COLUMN_TITLE_MAX_LENGTH,
  COMMENT_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  ESTIMATE_MAX,
  LABEL_COLORS,
  LABEL_NAME_MAX_LENGTH,
  MAX_TAGS_PER_TASK,
  PRIORITIES,
  SUBTASK_TITLE_MAX_LENGTH,
  TEMPLATE_NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from './model.ts';
import type {
  Board,
  ColumnId,
  DomainError,
  DomainErrorCode,
  LabelColor,
  Priority,
  Result,
} from './model.ts';

function fail(code: DomainErrorCode, message: string, field?: string): Result<never, DomainError> {
  return {
    ok: false,
    error: field === undefined ? { code, message } : { code, message, field },
  };
}

export function isValidColumnId(board: Board, value: unknown): value is ColumnId {
  return typeof value === 'string' && board.columns.some((column) => column.id === value);
}

export function isValidPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value);
}

export function isValidLabelColor(value: unknown): value is LabelColor {
  return typeof value === 'string' && (LABEL_COLORS as readonly string[]).includes(value);
}

function trimmedText(
  raw: string,
  max: number,
  codes: { empty: DomainErrorCode; tooLong: DomainErrorCode },
  messages: { empty: string; tooLong: string },
  field: string,
): Result<string, DomainError> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return fail(codes.empty, messages.empty, field);
  }
  if (trimmed.length > max) {
    return fail(codes.tooLong, messages.tooLong, field);
  }
  return { ok: true, value: trimmed };
}

export function validateTaskTitle(title: string): Result<string, DomainError> {
  return trimmedText(
    title,
    TITLE_MAX_LENGTH,
    { empty: 'EMPTY_TITLE', tooLong: 'TITLE_TOO_LONG' },
    {
      empty: 'El título de la tarea no puede estar vacío.',
      tooLong: `El título de la tarea no puede superar los ${TITLE_MAX_LENGTH} caracteres.`,
    },
    'title',
  );
}

export function validateDescription(description: string): Result<string, DomainError> {
  if (description.length > DESCRIPTION_MAX_LENGTH) {
    return fail(
      'DESCRIPTION_TOO_LONG',
      `La descripción no puede superar los ${DESCRIPTION_MAX_LENGTH} caracteres.`,
      'description',
    );
  }
  return { ok: true, value: description };
}

/** Validates label ids against `board.labels`; de-duplicates keeping first occurrence. */
export function validateLabelIds(
  board: Board,
  labelIds: readonly string[],
): Result<readonly string[], DomainError> {
  const known = new Set(board.labels.map((label) => label.id));
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const labelId of labelIds) {
    if (typeof labelId !== 'string' || !known.has(labelId)) {
      return fail('LABEL_NOT_FOUND', 'Una de las etiquetas indicadas no existe.', 'labelIds');
    }
    if (!seen.has(labelId)) {
      seen.add(labelId);
      normalized.push(labelId);
    }
  }

  if (normalized.length > MAX_TAGS_PER_TASK) {
    return fail(
      'TOO_MANY_TAGS',
      `Una tarea puede tener como máximo ${MAX_TAGS_PER_TASK} etiquetas.`,
      'labelIds',
    );
  }

  return { ok: true, value: normalized };
}

export function validateSubtaskTitle(title: string): Result<string, DomainError> {
  return trimmedText(
    title,
    SUBTASK_TITLE_MAX_LENGTH,
    { empty: 'EMPTY_SUBTASK_TITLE', tooLong: 'SUBTASK_TITLE_TOO_LONG' },
    {
      empty: 'El título de la subtarea no puede estar vacío.',
      tooLong: `El título de la subtarea no puede superar los ${SUBTASK_TITLE_MAX_LENGTH} caracteres.`,
    },
    'subtasks',
  );
}

export function validateWipLimit(wipLimit: number | null): Result<number | null, DomainError> {
  if (wipLimit === null) {
    return { ok: true, value: null };
  }
  if (typeof wipLimit !== 'number' || !Number.isInteger(wipLimit) || wipLimit < 1) {
    return fail(
      'INVALID_WIP_LIMIT',
      'El límite WIP debe ser nulo o un número entero mayor o igual a 1.',
      'wipLimit',
    );
  }
  return { ok: true, value: wipLimit };
}

export function validateEstimate(estimate: number | null): Result<number | null, DomainError> {
  if (estimate === null) {
    return { ok: true, value: null };
  }
  if (typeof estimate !== 'number' || !Number.isFinite(estimate) || estimate <= 0 || estimate > ESTIMATE_MAX) {
    return fail(
      'INVALID_ESTIMATE',
      `La estimación debe ser un número mayor que 0 y menor o igual a ${ESTIMATE_MAX}.`,
      'estimate',
    );
  }
  return { ok: true, value: estimate };
}

export function validateColumnTitle(title: string): Result<string, DomainError> {
  return trimmedText(
    title,
    COLUMN_TITLE_MAX_LENGTH,
    { empty: 'EMPTY_COLUMN_TITLE', tooLong: 'COLUMN_TITLE_TOO_LONG' },
    {
      empty: 'El título de la columna no puede estar vacío.',
      tooLong: `El título de la columna no puede superar los ${COLUMN_TITLE_MAX_LENGTH} caracteres.`,
    },
    'title',
  );
}

export function validateLabelName(name: string): Result<string, DomainError> {
  return trimmedText(
    name,
    LABEL_NAME_MAX_LENGTH,
    { empty: 'EMPTY_LABEL_NAME', tooLong: 'LABEL_NAME_TOO_LONG' },
    {
      empty: 'El nombre de la etiqueta no puede estar vacío.',
      tooLong: `El nombre de la etiqueta no puede superar los ${LABEL_NAME_MAX_LENGTH} caracteres.`,
    },
    'name',
  );
}

export function validateBoardName(name: string): Result<string, DomainError> {
  return trimmedText(
    name,
    BOARD_NAME_MAX_LENGTH,
    { empty: 'EMPTY_BOARD_NAME', tooLong: 'BOARD_NAME_TOO_LONG' },
    {
      empty: 'El nombre del tablero no puede estar vacío.',
      tooLong: `El nombre del tablero no puede superar los ${BOARD_NAME_MAX_LENGTH} caracteres.`,
    },
    'name',
  );
}

export function validateTemplateName(name: string): Result<string, DomainError> {
  return trimmedText(
    name,
    TEMPLATE_NAME_MAX_LENGTH,
    { empty: 'EMPTY_TEMPLATE_NAME', tooLong: 'TEMPLATE_NAME_TOO_LONG' },
    {
      empty: 'El nombre de la plantilla no puede estar vacío.',
      tooLong: `El nombre de la plantilla no puede superar los ${TEMPLATE_NAME_MAX_LENGTH} caracteres.`,
    },
    'name',
  );
}

export function validateComment(body: string): Result<string, DomainError> {
  return trimmedText(
    body,
    COMMENT_MAX_LENGTH,
    { empty: 'EMPTY_COMMENT', tooLong: 'COMMENT_TOO_LONG' },
    {
      empty: 'El comentario no puede estar vacío.',
      tooLong: `El comentario no puede superar los ${COMMENT_MAX_LENGTH} caracteres.`,
    },
    'body',
  );
}

export function validateBlockReason(reason: string): Result<string, DomainError> {
  return trimmedText(
    reason,
    BLOCK_REASON_MAX_LENGTH,
    { empty: 'INVALID_BLOCK_REASON', tooLong: 'INVALID_BLOCK_REASON' },
    {
      empty: 'El motivo del bloqueo no puede estar vacío.',
      tooLong: `El motivo del bloqueo no puede superar los ${BLOCK_REASON_MAX_LENGTH} caracteres.`,
    },
    'reason',
  );
}
