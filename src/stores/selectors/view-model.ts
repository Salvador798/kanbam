import {
  MAX_TAGS_PER_TASK,
  PRIORITY_LABELS,
  TAG_MAX_LENGTH,
  getDueDateEvaluation,
  getSubtaskProgress,
} from '../../domain/index.ts';
import type { DueDateStatus, Label, Task } from '../../domain/index.ts';

/** Pure presentation helpers: no DOM access, so they can be unit tested in Node. */

export interface DueBadge {
  readonly status: Exclude<DueDateStatus, 'none'>;
  readonly label: string;
  /** Visible text, e.g. "Vencida el 12/03/2026". */
  readonly text: string;
}

/** Formats a stored `YYYY-MM-DD` calendar date as `DD/MM/YYYY` without timezone shifts. */
export function formatCalendarDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

const DUE_TEXT_PREFIX: Readonly<Record<Exclude<DueDateStatus, 'none'>, string>> = {
  overdue: 'Vencida el',
  due_soon: 'Vence pronto el',
  on_track: 'Vence el',
};

export function getDueBadge(dueDate: string | null, referenceDate: Date): DueBadge | null {
  if (dueDate === null) return null;
  const evaluation = getDueDateEvaluation(dueDate, referenceDate);
  if (evaluation.status === 'none') return null;
  return {
    status: evaluation.status,
    label: evaluation.label,
    text: `${DUE_TEXT_PREFIX[evaluation.status]} ${formatCalendarDate(dueDate)}`,
  };
}

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

const CARD_DUE_PREFIX: Readonly<Record<Exclude<DueDateStatus, 'none'>, string>> = {
  overdue: 'Venció',
  due_soon: 'Vence pronto',
  on_track: 'Vence',
};

/** Compact due text for board cards ("Vence 21 dic"); the year shows only outside the reference year. */
export function getCardDue(
  dueDate: string | null,
  referenceDate: Date,
): { readonly status: Exclude<DueDateStatus, 'none'>; readonly text: string } | null {
  if (dueDate === null) return null;
  const evaluation = getDueDateEvaluation(dueDate, referenceDate);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (evaluation.status === 'none' || match === null) return null;
  const month = SHORT_MONTHS[Number(match[2]) - 1];
  if (month === undefined) return null;
  const year = Number(match[1]) === referenceDate.getFullYear() ? '' : ` ${match[1]}`;
  return { status: evaluation.status, text: `${CARD_DUE_PREFIX[evaluation.status]} ${Number(match[3])} ${month}${year}` };
}

export function getSubtaskSummary(task: Pick<Task, 'subtasks'>): string | null {
  if (task.subtasks.length === 0) return null;
  const progress = getSubtaskProgress(task.subtasks);
  return `${progress.completed}/${progress.total}`;
}

/** The board labels attached to a task, in the task's own order; unknown ids are skipped. */
export function labelsOf(task: Pick<Task, 'labelIds'>, labels: readonly Label[]): readonly Label[] {
  return task.labelIds.flatMap((id) => labels.filter((label) => label.id === id));
}

/** Accessible name for a card: the task plus its key metadata. */
export function describeTask(
  task: Task,
  columnTitle: string | undefined,
  referenceDate: Date,
  labels: readonly Label[] = [],
): string {
  const parts = [task.title, `Prioridad ${PRIORITY_LABELS[task.priority]}`];
  if (columnTitle !== undefined) parts.push(`Columna ${columnTitle}`);
  const names = labelsOf(task, labels).map((label) => label.name);
  if (names.length > 0) parts.push(`Etiquetas: ${names.join(', ')}`);
  const due = getDueBadge(task.dueDate, referenceDate);
  if (due) parts.push(`Fecha límite: ${due.text}`);
  const summary = getSubtaskSummary(task);
  if (summary !== null) parts.push(`Subtareas completadas ${summary}`);
  if (task.blocked !== null) parts.push(`Bloqueada: ${task.blocked.reason}`);
  if (task.comments.length > 0) parts.push(`Comentarios: ${task.comments.length}`);
  if (task.estimate !== null) parts.push(`Estimación: ${task.estimate}`);
  return parts.join('. ');
}

export interface TagParseResult {
  readonly tags: readonly string[];
  readonly error: string | null;
}

/**
 * Merges free-text tag input (comma separated) into the current list. Duplicates are ignored
 * case-insensitively; invalid input leaves the list unchanged and reports an error.
 */
export function addTagsFromText(current: readonly string[], raw: string): TagParseResult {
  const candidates = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const next = [...current];

  for (const candidate of candidates) {
    if (candidate.length > TAG_MAX_LENGTH) {
      return {
        tags: current,
        error: `Cada etiqueta puede tener como máximo ${TAG_MAX_LENGTH} caracteres.`,
      };
    }
    const exists = next.some((tag) => tag.toLowerCase() === candidate.toLowerCase());
    if (exists) continue;
    if (next.length >= MAX_TAGS_PER_TASK) {
      return {
        tags: current,
        error: `Una tarjeta puede tener como máximo ${MAX_TAGS_PER_TASK} etiquetas.`,
      };
    }
    next.push(candidate);
  }

  return { tags: next, error: null };
}

export function removeTag(current: readonly string[], tag: string): readonly string[] {
  return current.filter((candidate) => candidate !== tag);
}
