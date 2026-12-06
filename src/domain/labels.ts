import { commit, domainFail, freshId, idCollision } from './internal.ts';
import { LABEL_COLORS } from './model.ts';
import type { Board, Ctx, DomainError, Label, LabelColor, Result } from './model.ts';
import { isValidLabelColor, validateLabelName } from './validation.ts';

type BoardResult = Result<Board, DomainError>;

export interface LabelInput {
  readonly name: string;
  readonly color: LabelColor;
}

export interface LabelPatch {
  readonly name?: string;
  readonly color?: LabelColor;
}

function labelNotFound(): Result<never, DomainError> {
  return domainFail('LABEL_NOT_FOUND', 'No se encontró la etiqueta solicitada.');
}

function nameTaken(board: Board, name: string, exceptId?: string): boolean {
  const lower = name.toLowerCase();
  return board.labels.some((label) => label.id !== exceptId && label.name.toLowerCase() === lower);
}

function duplicateName(): Result<never, DomainError> {
  return domainFail('DUPLICATE_LABEL_NAME', 'Ya existe una etiqueta con ese nombre.', 'name');
}

function invalidColor(): Result<never, DomainError> {
  return domainFail('INVALID_LABEL_COLOR', 'El color de la etiqueta no es válido.', 'color');
}

export function addLabel(board: Board, input: LabelInput, ctx: Ctx): BoardResult {
  const name = validateLabelName(input.name);
  if (!name.ok) return name;
  if (!isValidLabelColor(input.color)) return invalidColor();
  if (nameTaken(board, name.value)) return duplicateName();

  const id = freshId(ctx, new Set(board.labels.map((label) => label.id)));
  if (id === null) return idCollision();

  const label: Label = { id, name: name.value, color: input.color };
  return commit(board, { labels: [...board.labels, label] }, ctx);
}

export function updateLabel(board: Board, labelId: string, patch: LabelPatch, ctx: Ctx): BoardResult {
  const existing = board.labels.find((label) => label.id === labelId);
  if (existing === undefined) return labelNotFound();

  let name = existing.name;
  if (patch.name !== undefined) {
    const validated = validateLabelName(patch.name);
    if (!validated.ok) return validated;
    if (nameTaken(board, validated.value, labelId)) return duplicateName();
    name = validated.value;
  }
  if (patch.color !== undefined && !isValidLabelColor(patch.color)) return invalidColor();

  const updated: Label = { ...existing, name, color: patch.color ?? existing.color };
  return commit(
    board,
    { labels: board.labels.map((label) => (label.id === labelId ? updated : label)) },
    ctx,
  );
}

/** Removes the label and detaches it from every task (archived included) and template. */
export function removeLabel(board: Board, labelId: string, ctx: Ctx): BoardResult {
  if (!board.labels.some((label) => label.id === labelId)) return labelNotFound();
  const keep = (ids: readonly string[]): readonly string[] => ids.filter((id) => id !== labelId);
  return commit(
    board,
    {
      labels: board.labels.filter((label) => label.id !== labelId),
      tasks: board.tasks.map((task) =>
        task.labelIds.includes(labelId) ? { ...task, labelIds: keep(task.labelIds) } : task,
      ),
      templates: board.templates.map((template) =>
        template.labelIds.includes(labelId) ? { ...template, labelIds: keep(template.labelIds) } : template,
      ),
    },
    ctx,
  );
}

/** 32-bit FNV-1a over UTF-16 code units. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic label colour for a name (case-insensitive). */
export function labelColorForName(name: string): LabelColor {
  return LABEL_COLORS[fnv1a(name.toLowerCase()) % LABEL_COLORS.length] ?? 'gray';
}
