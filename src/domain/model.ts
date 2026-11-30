// Domain model v3 — shared contract (see docs/fase5-diseno.md §1).
// v3 code imports its types and constants from this module only.
export const PRIORITIES = ['low', 'medium', 'high'] as const;

export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
};

export interface Subtask {
  readonly id: string;
  readonly title: string;
  readonly completed: boolean;
}

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type ColumnId = string;

/** Column order is the array position inside `Board.columns`. */
export interface Column {
  readonly id: ColumnId;
  readonly title: string;
  readonly wipLimit: number | null;
  readonly isDone: boolean;
}

export const LABEL_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'gray',
] as const;

export type LabelColor = (typeof LABEL_COLORS)[number];

export interface Label {
  readonly id: string;
  readonly name: string;
  readonly color: LabelColor;
}

export interface Comment {
  readonly id: string;
  readonly body: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Task {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly columnId: ColumnId;
  readonly order: number;
  readonly priority: Priority;
  /** Label ids; replaces the v2 free-text `tags`. */
  readonly labelIds: readonly string[];
  /** `YYYY-MM-DD` or null. */
  readonly dueDate: string | null;
  /** `YYYY-MM-DD` or null. */
  readonly startDate: string | null;
  /** `0 < n <= 999` or null. */
  readonly estimate: number | null;
  readonly blocked: { readonly reason: string; readonly since: string } | null;
  readonly archivedAt: string | null;
  readonly subtasks: readonly Subtask[];
  readonly comments: readonly Comment[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CardTemplate {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly priority: Priority;
  readonly labelIds: readonly string[];
  /** Subtask titles. */
  readonly subtasks: readonly string[];
}

export interface Board {
  readonly id: string;
  readonly name: string;
  /** Incremented by exactly 1 on every domain mutation. */
  readonly rev: number;
  readonly columns: readonly Column[];
  readonly labels: readonly Label[];
  readonly tasks: readonly Task[];
  readonly templates: readonly CardTemplate[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export interface Workspace {
  readonly boards: readonly Board[];
  readonly activeBoardId: string;
}

/** Explicit clock and id source; domain operations never read the system clock. */
export interface Ctx {
  readonly now: string;
  readonly newId: () => string;
}

// --- Limits ---------------------------------------------------------------

export const MIN_COLUMNS = 1;
export const MAX_COLUMNS = 20;
export const LABEL_NAME_MAX_LENGTH = 32;
export const ESTIMATE_MAX = 999;
export const BOARD_NAME_MAX_LENGTH = 60;
export const COLUMN_TITLE_MAX_LENGTH = 40;
export const COMMENT_MAX_LENGTH = 2000;
export const BLOCK_REASON_MAX_LENGTH = 200;
export const TEMPLATE_NAME_MAX_LENGTH = 60;
export const TITLE_MAX_LENGTH = 120;
export const DESCRIPTION_MAX_LENGTH = 2000;
export const SUBTASK_TITLE_MAX_LENGTH = 120;
/** Maximum labels attached to one task (formerly free-text tags). */
export const MAX_TAGS_PER_TASK = 10;
export const TAG_MAX_LENGTH = LABEL_NAME_MAX_LENGTH;
export const DUE_SOON_THRESHOLD_DAYS = 3;

export const DEFAULT_TAG_SUGGESTIONS = [
  'UI',
  'Bug',
  'Feature',
  'Docs',
  'Refactor',
  'Testing',
] as const;

// --- Derived read models --------------------------------------------------

export type WipStatus = 'unlimited' | 'within_limit' | 'at_limit' | 'exceeded';

export interface WipEvaluation {
  readonly status: WipStatus;
  readonly count: number;
  readonly limit: number | null;
  readonly isAtOrOverLimit: boolean;
  readonly wouldExceedOnAdd: boolean;
}

export type DueDateStatus = 'none' | 'on_track' | 'due_soon' | 'overdue';

export const DUE_DATE_STATUS_LABELS: Record<DueDateStatus, string> = {
  none: 'Sin fecha',
  on_track: 'En plazo',
  due_soon: 'Próxima a vencer',
  overdue: 'Vencida',
};

export interface DueDateEvaluation {
  readonly status: DueDateStatus;
  readonly label: string;
  readonly daysRemaining: number | null;
}

export interface SubtaskProgress {
  readonly completed: number;
  readonly total: number;
  readonly percentage: number;
  readonly label: string;
}

// --- Errors ---------------------------------------------------------------

export type DomainErrorCode =
  // Existing codes
  | 'EMPTY_TITLE'
  | 'TITLE_TOO_LONG'
  | 'DESCRIPTION_TOO_LONG'
  | 'INVALID_COLUMN'
  | 'INVALID_PRIORITY'
  | 'INVALID_TAG'
  | 'TOO_MANY_TAGS'
  | 'INVALID_DUE_DATE'
  | 'EMPTY_SUBTASK_TITLE'
  | 'SUBTASK_TITLE_TOO_LONG'
  | 'TASK_NOT_FOUND'
  | 'SUBTASK_NOT_FOUND'
  | 'INVALID_WIP_LIMIT'
  | 'WIP_LIMIT_EXCEEDED'
  | 'INVALID_POSITION'
  // v3: columns
  | 'COLUMN_NOT_FOUND'
  | 'DUPLICATE_ID'
  | 'EMPTY_COLUMN_TITLE'
  | 'COLUMN_TITLE_TOO_LONG'
  | 'TOO_MANY_COLUMNS'
  | 'LAST_COLUMN'
  | 'DONE_COLUMN_REQUIRED'
  | 'CANNOT_REMOVE_DONE_COLUMN'
  | 'COLUMN_NOT_EMPTY'
  // v3: labels
  | 'LABEL_NOT_FOUND'
  | 'EMPTY_LABEL_NAME'
  | 'LABEL_NAME_TOO_LONG'
  | 'DUPLICATE_LABEL_NAME'
  | 'INVALID_LABEL_COLOR'
  // v3: task fields
  | 'INVALID_START_DATE'
  | 'INVALID_ESTIMATE'
  | 'INVALID_BLOCK_REASON'
  | 'TASK_NOT_BLOCKED'
  | 'TASK_ARCHIVED'
  | 'TASK_NOT_ARCHIVED'
  // v3: comments
  | 'COMMENT_NOT_FOUND'
  | 'EMPTY_COMMENT'
  | 'COMMENT_TOO_LONG'
  // v3: templates
  | 'TEMPLATE_NOT_FOUND'
  | 'EMPTY_TEMPLATE_NAME'
  | 'TEMPLATE_NAME_TOO_LONG'
  // v3: boards and workspace
  | 'BOARD_NOT_FOUND'
  | 'EMPTY_BOARD_NAME'
  | 'BOARD_NAME_TOO_LONG'
  | 'LAST_BOARD'
  | 'BOARD_ARCHIVED'
  | 'INVALID_ACTIVE_BOARD'
  | 'INVARIANT_VIOLATION';

export interface DomainError {
  readonly code: DomainErrorCode;
  readonly message: string;
  readonly field?: string;
}
