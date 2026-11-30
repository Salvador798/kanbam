import { getDueDateEvaluation } from '../domain/index.ts';
import type { Board, DueDateStatus, Priority, Task } from '../domain/index.ts';

export interface BoardFilters {
  readonly search: string;
  readonly priority: Priority | 'all';
  /** Label id, or `ALL_LABELS`. */
  readonly labelId: string;
  readonly dueStatus: DueDateStatus | 'all';
  readonly blocked: 'all' | 'blocked' | 'unblocked';
}

export const ALL_LABELS = 'all';

export const DEFAULT_FILTERS: BoardFilters = {
  search: '',
  priority: 'all',
  labelId: ALL_LABELS,
  dueStatus: 'all',
  blocked: 'all',
};

export function hasActiveFilters(filters: BoardFilters): boolean {
  return (
    filters.search.trim() !== '' ||
    filters.priority !== 'all' ||
    filters.labelId !== ALL_LABELS ||
    filters.dueStatus !== 'all' ||
    filters.blocked !== 'all'
  );
}

/** Lowercases and strips diacritics so "Diseño" matches "diseno". */
function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function matchesSearch(task: Task, query: string): boolean {
  if (query === '') return true;
  const haystacks = [task.title, task.description, ...task.subtasks.map((sub) => sub.title)];
  return haystacks.some((text) => normalizeText(text).includes(query));
}

function matchesDueStatus(task: Task, status: BoardFilters['dueStatus'], referenceDate: Date): boolean {
  return status === 'all' || getDueDateEvaluation(task.dueDate, referenceDate).status === status;
}

export function filterTasks(
  tasks: readonly Task[],
  filters: BoardFilters,
  referenceDate: Date,
): readonly Task[] {
  const query = normalizeText(filters.search.trim());

  return tasks.filter(
    (task) =>
      (filters.priority === 'all' || task.priority === filters.priority) &&
      (filters.labelId === ALL_LABELS || task.labelIds.includes(filters.labelId)) &&
      (filters.blocked === 'all' || (task.blocked !== null) === (filters.blocked === 'blocked')) &&
      matchesDueStatus(task, filters.dueStatus, referenceDate) &&
      matchesSearch(task, query),
  );
}

/**
 * Filters as applied to a board: a label filter pointing at a label that no longer exists is
 * ignored instead of hiding every card.
 */
export function effectiveFilters(board: Board, filters: BoardFilters): BoardFilters {
  if (filters.labelId === ALL_LABELS) return filters;
  return board.labels.some((label) => label.id === filters.labelId)
    ? filters
    : { ...filters, labelId: ALL_LABELS };
}
