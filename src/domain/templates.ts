import { createTask } from './board.ts';
import type { WipOptions } from './board.ts';
import { commit, domainFail, freshId, idCollision } from './internal.ts';
import type { Board, CardTemplate, ColumnId, Ctx, DomainError, Priority, Result } from './model.ts';
import {
  isValidPriority,
  validateDescription,
  validateLabelIds,
  validateSubtaskTitle,
  validateTaskTitle,
  validateTemplateName,
} from './validation.ts';

type BoardResult = Result<Board, DomainError>;

export interface TemplateInput {
  readonly name: string;
  readonly title: string;
  readonly description?: string;
  readonly priority?: Priority;
  readonly labelIds?: readonly string[];
  /** Subtask titles. */
  readonly subtasks?: readonly string[];
}

export type TemplatePatch = Partial<TemplateInput>;

function templateNotFound(): Result<never, DomainError> {
  return domainFail('TEMPLATE_NOT_FOUND', 'No se encontró la plantilla solicitada.');
}

function validateSubtaskTitles(titles: readonly string[]): Result<readonly string[], DomainError> {
  const valid: string[] = [];
  for (const title of titles) {
    const result = validateSubtaskTitle(title);
    if (!result.ok) return result;
    valid.push(result.value);
  }
  return { ok: true, value: valid };
}

function buildTemplate(
  board: Board,
  id: string,
  base: Omit<CardTemplate, 'id'>,
  patch: TemplatePatch,
): Result<CardTemplate, DomainError> {
  const name = patch.name === undefined ? { ok: true as const, value: base.name } : validateTemplateName(patch.name);
  if (!name.ok) return name;
  const title = patch.title === undefined ? { ok: true as const, value: base.title } : validateTaskTitle(patch.title);
  if (!title.ok) return title;
  const description =
    patch.description === undefined ? { ok: true as const, value: base.description } : validateDescription(patch.description);
  if (!description.ok) return description;
  if (patch.priority !== undefined && !isValidPriority(patch.priority)) {
    return domainFail('INVALID_PRIORITY', 'La prioridad especificada no es válida.', 'priority');
  }
  const labelIds =
    patch.labelIds === undefined ? { ok: true as const, value: base.labelIds } : validateLabelIds(board, patch.labelIds);
  if (!labelIds.ok) return labelIds;
  const subtasks =
    patch.subtasks === undefined ? { ok: true as const, value: base.subtasks } : validateSubtaskTitles(patch.subtasks);
  if (!subtasks.ok) return subtasks;

  return {
    ok: true,
    value: {
      id,
      name: name.value,
      title: title.value,
      description: description.value,
      priority: patch.priority ?? base.priority,
      labelIds: labelIds.value,
      subtasks: subtasks.value,
    },
  };
}

export function addTemplate(board: Board, input: TemplateInput, ctx: Ctx): BoardResult {
  const id = freshId(ctx, new Set(board.templates.map((template) => template.id)));
  if (id === null) return idCollision();
  const empty = { name: '', title: '', description: '', priority: 'medium' as Priority, labelIds: [], subtasks: [] };
  const template = buildTemplate(board, id, empty, input);
  if (!template.ok) return template;
  return commit(board, { templates: [...board.templates, template.value] }, ctx);
}

export function updateTemplate(
  board: Board,
  templateId: string,
  patch: TemplatePatch,
  ctx: Ctx,
): BoardResult {
  const existing = board.templates.find((template) => template.id === templateId);
  if (existing === undefined) return templateNotFound();
  const template = buildTemplate(board, templateId, existing, patch);
  if (!template.ok) return template;
  return commit(
    board,
    { templates: board.templates.map((item) => (item.id === templateId ? template.value : item)) },
    ctx,
  );
}

export function removeTemplate(board: Board, templateId: string, ctx: Ctx): BoardResult {
  if (!board.templates.some((template) => template.id === templateId)) return templateNotFound();
  return commit(
    board,
    { templates: board.templates.filter((template) => template.id !== templateId) },
    ctx,
  );
}

/** Creates a task from a template (title, description, priority, labels, subtasks). */
export function createTaskFromTemplate(
  board: Board,
  templateId: string,
  ctx: Ctx,
  options: WipOptions & { readonly columnId?: ColumnId } = {},
): BoardResult {
  const template = board.templates.find((item) => item.id === templateId);
  if (template === undefined) return templateNotFound();
  return createTask(
    board,
    {
      title: template.title,
      description: template.description,
      priority: template.priority,
      labelIds: template.labelIds,
      subtasks: template.subtasks.map((title) => ({ title })),
      ...(options.columnId === undefined ? {} : { columnId: options.columnId }),
    },
    ctx,
    options,
  );
}
