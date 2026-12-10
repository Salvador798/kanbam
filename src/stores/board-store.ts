import {
  LABEL_COLORS,
  STALE_MESSAGE,
  findRowViolation,
  addBoard,
  addColumn,
  addComment,
  addLabel,
  addSubtask,
  addTemplate,
  archiveBoard,
  archiveTask,
  blockTask,
  createTask,
  createTaskFromTemplate,
  deleteBoard,
  deleteComment,
  deleteTask,
  diffBoard,
  duplicateBoard,
  editComment,
  getArchivedTasks,
  getBoardWipEvaluations,
  getTasksByColumn,
  moveColumn,
  moveTask,
  removeColumn,
  removeLabel,
  removeSubtask,
  removeTemplate,
  renameBoard,
  renameColumn,
  restoreBoard,
  restoreTask,
  setActiveBoard,
  setColumnWipLimit,
  setDoneColumn,
  toggleSubtask,
  unblockTask,
  updateLabel,
  updateSubtaskTitle,
  updateTask,
  updateTemplate,
} from '../domain/index.ts';
import type {
  Board,
  BoardEvent,
  Column,
  ColumnId,
  CardTemplate,
  CreateTaskInput,
  Ctx,
  DomainError,
  EventOrigin,
  Label,
  LabelColor,
  LabelPatch,
  Result,
  RowViolation,
  Task,
  TemplateInput,
  TemplatePatch,
  UpdateTaskPatch,
  WipEvaluation,
  Workspace,
} from '../domain/index.ts';
import { DEFAULT_FILTERS, effectiveFilters, filterTasks, hasActiveFilters } from './selectors/filters.ts';
import type { BoardFilters } from './selectors/filters.ts';
import { emptyHistory, recordChange, redoStep, undoStep } from './history.ts';
import type { History, HistoryStep } from './history.ts';
import type {
  DemoFactory,
  LabelColorPicker,
  PersistChange,
  PortError,
  PreferencesPersistence,
  SavedView,
  SortSpec,
  Theme,
  ThemePersistence,
  ViewMode,
  WorkspaceBundle,
  WorkspacePersistence,
  WorkspaceSerializer,
} from '../services/ports.ts';
import { listRows, sortRows } from './selectors/views.ts';
import { computeFlowMetrics } from './selectors/metrics.ts';
import type { FlowMetrics, MetricsRange } from './selectors/metrics.ts';

export interface StoreError {
  readonly message: string;
}

export type StoreResult = Result<void, StoreError>;

export interface BoardStoreDeps {
  /** Workspace obtained from `loadWorkspace()` before the store is created. */
  readonly workspace: Workspace;
  readonly persistence: WorkspacePersistence;
  readonly themes: ThemePersistence;
  readonly serializer: WorkspaceSerializer;
  readonly createDemo: DemoFactory;
  readonly labelColor: LabelColorPicker;
  /** Per-board presentation preferences (saved views, last view); in-memory only when absent. */
  readonly preferences?: PreferencesPersistence | undefined;
  /** ISO-8601 timestamp source; also the reference "today" for due dates. */
  readonly clock: () => string;
  readonly newId: () => string;
  /** Warning produced while loading persisted data (corruption, storage unavailable). */
  readonly startupWarning?: string | undefined;
}

export type PersistenceStatus = 'idle' | 'saving' | 'error';

/** Immutable snapshot: a new object is created for every committed change. */
export interface StoreState {
  readonly workspace: Workspace;
  /** The active board. */
  readonly board: Board;
  readonly filters: BoardFilters;
  readonly theme: Theme;
  readonly wip: Readonly<Record<ColumnId, WipEvaluation>>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly persistence: PersistenceStatus;
  readonly activeView: ViewMode;
  readonly sort: SortSpec;
  /** Saved views of the active board. */
  readonly savedViews: readonly SavedView[];
  /** Selected task ids (not persisted); always a subset of the visible tasks. */
  readonly selection: readonly string[];
}

export type StoreListener = (state: StoreState) => void;
export type PersistErrorListener = (error: PortError) => void;

export interface BoardStore {
  subscribe(listener: StoreListener): () => void;
  /** Failures of the async write-behind queue (the mutation itself already succeeded). */
  onPersistError(listener: PersistErrorListener): () => void;
  getState(): StoreState;
  getWorkspace(): Workspace;
  /** The active board. */
  getBoard(): Board;
  getColumns(): readonly Column[];
  getLabels(): readonly Label[];
  getTheme(): Theme;
  getFilters(): BoardFilters;
  hasActiveFilters(): boolean;
  getStartupWarning(): string | undefined;
  /** "Today" for due-date evaluation, derived from the injected clock. */
  getReferenceDate(): Date;
  getColumnTasks(columnId: ColumnId): readonly Task[];
  getVisibleColumnTasks(columnId: ColumnId): readonly Task[];
  /** WIP limits are a visual warning only: moves are never blocked. */
  getWipEvaluations(): Readonly<Record<ColumnId, WipEvaluation>>;
  addTask(input: CreateTaskInput): StoreResult;
  updateTask(taskId: string, patch: UpdateTaskPatch): StoreResult;
  deleteTask(taskId: string): StoreResult;
  moveTask(taskId: string, columnId: ColumnId, index?: number): StoreResult;
  /** Moves a task to `index` inside its own column. */
  reorderTask(taskId: string, index: number): StoreResult;
  addSubtask(taskId: string, title: string): StoreResult;
  renameSubtask(taskId: string, subtaskId: string, title: string): StoreResult;
  toggleSubtask(taskId: string, subtaskId: string): StoreResult;
  removeSubtask(taskId: string, subtaskId: string): StoreResult;
  /**
   * Maps label names to ids of the active board, creating the missing labels (deterministic
   * color). Creation is persisted but is not an undo step.
   */
  resolveLabelNames(names: readonly string[]): Result<readonly string[], StoreError>;
  // ---- views, saved views and selection (presentation state: never undo steps) -------------
  getActiveView(): ViewMode;
  setActiveView(view: ViewMode): void;
  getSort(): SortSpec;
  setSort(sort: SortSpec): void;
  getSavedViews(): readonly SavedView[];
  /** Name: 1-40 chars after trimming, unique (case-insensitive) per board. */
  saveCurrentView(name: string): StoreResult;
  applySavedView(id: string): StoreResult;
  renameSavedView(id: string, name: string): StoreResult;
  deleteSavedView(id: string): StoreResult;
  /** Selected ids, in selection order. */
  getSelection(): readonly string[];
  /** Ignores ids that are not visible. */
  toggleSelected(taskId: string): void;
  /** Adds every visible task between both ids (inclusive) in the order of the current view. */
  selectRange(fromId: string, toId: string): void;
  selectAllVisible(): void;
  clearSelection(): void;

  // ---- bulk operations (active board): one undo step, all-or-nothing -----------------------
  /** Appends the tasks to the target column in the given order. */
  moveTasks(taskIds: readonly string[], columnId: ColumnId): StoreResult;
  setLabelOnTasks(taskIds: readonly string[], labelId: string, on: boolean): StoreResult;
  archiveTasks(taskIds: readonly string[]): StoreResult;
  setPriorityOnTasks(taskIds: readonly string[], priority: Task['priority']): StoreResult;
  deleteTasks(taskIds: readonly string[]): StoreResult;

  /** Activates another board; resets undo/redo history and filters. */
  switchBoard(boardId: string): StoreResult;

  // ---- boards -------------------------------------------------------------------------------
  // Board-level operations are never undo steps: whenever the active board changes (or its own
  // name/archive state does) the undo/redo history and the filters are reset.
  /** Non-archived boards in workspace order. */
  getBoards(): readonly Board[];
  getArchivedBoards(): readonly Board[];
  getActiveBoardId(): string;
  /** Creates a board with the default columns and makes it the active one. */
  createBoard(name: string): StoreResult;
  renameBoard(boardId: string, name: string): StoreResult;
  /** Copies a board (tasks, labels, templates); the copy is not activated. */
  duplicateBoard(boardId: string): StoreResult;
  /** Archives a board; if it was active, the first live board becomes active. */
  archiveBoard(boardId: string): StoreResult;
  restoreBoard(boardId: string): StoreResult;
  /** Deletes a board and its events; the last live board cannot be deleted. */
  deleteBoard(boardId: string): StoreResult;

  // ---- columns (active board, undoable) ----------------------------------------------------
  addColumn(title: string): StoreResult;
  renameColumn(columnId: ColumnId, title: string): StoreResult;
  moveColumn(columnId: ColumnId, toIndex: number): StoreResult;
  /** `moveTasksTo` is required when the column still has active tasks. */
  removeColumn(columnId: ColumnId, moveTasksTo?: ColumnId): StoreResult;
  setColumnWipLimit(columnId: ColumnId, limit: number | null): StoreResult;
  setDoneColumn(columnId: ColumnId): StoreResult;

  // ---- labels (active board, undoable) -----------------------------------------------------
  getLabelColors(): readonly LabelColor[];
  addLabel(name: string, color: LabelColor): StoreResult;
  updateLabel(labelId: string, patch: LabelPatch): StoreResult;
  /** Detaches the label from every task and template. */
  removeLabel(labelId: string): StoreResult;

  // ---- task extras (undoable) --------------------------------------------------------------
  blockTask(taskId: string, reason: string): StoreResult;
  unblockTask(taskId: string): StoreResult;
  archiveTask(taskId: string): StoreResult;
  restoreTask(taskId: string): StoreResult;
  getArchivedTasks(): readonly Task[];
  addComment(taskId: string, body: string): StoreResult;
  editComment(taskId: string, commentId: string, body: string): StoreResult;
  deleteComment(taskId: string, commentId: string): StoreResult;

  // ---- templates (active board, undoable) --------------------------------------------------
  getTemplates(): readonly CardTemplate[];
  addTemplate(input: TemplateInput): StoreResult;
  updateTemplate(templateId: string, patch: TemplatePatch): StoreResult;
  removeTemplate(templateId: string): StoreResult;
  createTaskFromTemplate(templateId: string, columnId?: ColumnId): StoreResult;

  // ---- activity ----------------------------------------------------------------------------
  /**
   * Persisted events merged with those still queued, sorted by `at` (stable). Without `boardId`
   * it covers every board of the workspace.
   */
  loadEvents(boardId?: string): Promise<Result<readonly BoardEvent[], StoreError>>;
  getTaskEvents(taskId: string): Promise<Result<readonly BoardEvent[], StoreError>>;
  /** Flow metrics of the active board over `range`; "now" comes from the injected clock. */
  loadMetrics(range: MetricsRange): Promise<Result<FlowMetrics, StoreError>>;
  undo(): StoreResult;
  redo(): StoreResult;
  canUndo(): boolean;
  canRedo(): boolean;
  setFilters(patch: Partial<BoardFilters>): void;
  clearFilters(): void;
  toggleTheme(): void;
  resetDemo(): StoreResult;
  /** Waits for the write queue, then serializes the workspace with its stored events. */
  exportJson(): Promise<Result<string, StoreError>>;
  importJson(raw: string): StoreResult;
  /**
   * Resolves once every queued write has been attempted (retrying a write that failed earlier).
   * `true` when everything is saved; `false` when a change could not be persisted.
   */
  flush(): Promise<boolean>;
}

const OK: StoreResult = { ok: true, value: undefined };
const TASK_NOT_FOUND = 'No se encontró la tarea solicitada.';
const WRITE_FAILED_MESSAGE = 'No se pudieron guardar los cambios.';
const TOO_LARGE: PortError = { code: 'QUOTA', message: 'El tablero es demasiado grande para guardarlo.' };
const INVALID: PortError = { code: 'WRITE_FAILED', message: 'Los datos no son válidos y no se guardaron.' };

type Message = DomainError | { readonly message: string };
type Core = Pick<
  StoreState,
  'workspace' | 'filters' | 'theme' | 'persistence' | 'activeView' | 'sort' | 'savedViews' | 'selection'
>;

const DEFAULT_SORT: SortSpec = { key: 'column', direction: 'asc' };
const DEFAULT_VIEW: ViewMode = 'board';
const VIEW_NAME_MAX = 40;

interface PendingChange {
  readonly kind: 'change';
  readonly boards: ReadonlyMap<string, Board>;
  readonly deleteBoardIds: readonly string[];
  readonly events: readonly BoardEvent[];
  readonly activeBoardId?: string;
}

interface PendingReplace {
  readonly kind: 'replace';
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
}

type PendingOp = PendingChange | PendingReplace;

function activeBoardOf(workspace: Workspace): Board {
  const board =
    workspace.boards.find((candidate) => candidate.id === workspace.activeBoardId) ??
    workspace.boards[0];
  if (board === undefined) throw new Error('El espacio de trabajo no tiene tableros.');
  return board;
}

function pruneSelection(selection: readonly string[], visible: readonly string[]): readonly string[] {
  const allowed = new Set(visible);
  const kept = selection.filter((id) => allowed.has(id));
  return kept.length === selection.length ? selection : kept;
}

function withBoard(workspace: Workspace, board: Board): Workspace {
  return {
    ...workspace,
    boards: workspace.boards.map((candidate) => (candidate.id === board.id ? board : candidate)),
  };
}

function revsOf(workspace: Workspace): Record<string, number> {
  return Object.fromEntries(workspace.boards.map((board) => [board.id, board.rev]));
}

function mergeChanges(older: PendingChange, newer: PendingChange): PendingChange {
  const activeBoardId = newer.activeBoardId ?? older.activeBoardId;
  const deleted = new Set(newer.deleteBoardIds);
  return {
    kind: 'change',
    boards: new Map([...older.boards, ...newer.boards].filter(([id]) => !deleted.has(id))),
    deleteBoardIds: [...new Set([...older.deleteBoardIds, ...newer.deleteBoardIds])],
    events: [...older.events.filter((event) => !deleted.has(event.boardId)), ...newer.events],
    ...(activeBoardId === undefined ? {} : { activeBoardId }),
  };
}

/**
 * Application store. Mutations act on the active board: each delegates to a pure domain
 * function, then commits synchronously (immutable snapshot, history, events via `diffBoard`) and
 * hands the change to a serial write-behind queue that coalesces per board. WIP limits are not
 * enforced. History is per active board; board switches, imports and the demo restore reset it.
 */
export function createBoardStore(deps: BoardStoreDeps): BoardStore {
  const listeners = new Set<StoreListener>();
  const errorListeners = new Set<PersistErrorListener>();
  let history: History<Board> = emptyHistory();
  let persistence: Core['persistence'] = 'idle';
  let persistedRevs: Record<string, number> = revsOf(deps.workspace);
  let queue: PendingOp[] = [];
  let retained: PendingOp | null = null;
  let inFlight = false;
  let sending: PendingOp | null = null;
  let drainWaiters: (() => void)[] = [];

  const makeCtx = (): Ctx => ({ now: deps.clock(), newId: deps.newId });
  const referenceDate = (): Date => new Date(deps.clock());

  /** Presentation preferences of a board; the selection always starts empty. */
  const boardPrefs = (boardId: string): Pick<Core, 'activeView' | 'sort' | 'savedViews' | 'selection'> => ({
    activeView: deps.preferences?.loadLastView(boardId) ?? DEFAULT_VIEW,
    sort: DEFAULT_SORT,
    savedViews: deps.preferences?.loadViews(boardId) ?? [],
    selection: [],
  });

  /** Visible task ids in the order of the current view (sorted when in list view). */
  const visibleOrder = (board: Board, core: Core): string[] => {
    const rows = listRows(board, core.filters, referenceDate());
    return (core.activeView === 'list' ? sortRows(rows, core.sort) : rows).map((row) => row.task.id);
  };

  let state: StoreState = buildState({
    workspace: deps.workspace,
    filters: DEFAULT_FILTERS,
    theme: deps.themes.load(),
    persistence,
    ...boardPrefs(activeBoardOf(deps.workspace).id),
  });

  function buildState(core: Core): StoreState {
    const board = activeBoardOf(core.workspace);
    const selection =
      core.selection.length === 0
        ? core.selection
        : pruneSelection(core.selection, visibleOrder(board, core));
    return {
      ...core,
      selection,
      board,
      wip: getBoardWipEvaluations(board),
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
    };
  }

  const publish = (patch: Partial<Core>): void => {
    const nextBoardId = activeBoardOf(patch.workspace ?? state.workspace).id;
    state = buildState({
      workspace: state.workspace,
      filters: state.filters,
      theme: state.theme,
      activeView: state.activeView,
      sort: state.sort,
      savedViews: state.savedViews,
      selection: state.selection,
      persistence,
      // another board brings its own views and last view, and drops the selection
      ...(nextBoardId === state.board.id ? {} : boardPrefs(nextBoardId)),
      ...patch,
    });
    listeners.forEach((listener) => listener(state));
  };

  const fail = (error: Message): { readonly ok: false; readonly error: StoreError } => ({
    ok: false,
    error: { message: error.message },
  });

  // ---- write-behind queue ------------------------------------------------------------------

  const settle = (): void => {
    if (inFlight || queue.length > 0) return;
    const waiters = drainWaiters;
    drainWaiters = [];
    waiters.forEach((resolve) => resolve());
  };

  const setStatus = (next: Core['persistence']): void => {
    if (persistence === next) return;
    persistence = next;
    publish({});
  };

  const reportError = (error: PortError): void => {
    const reported: PortError =
      error.code === 'STALE' ? { code: 'STALE', message: STALE_MESSAGE } : error;
    errorListeners.forEach((listener) => listener(reported));
  };

  const toChange = (op: PendingChange): PersistChange => {
    const expectedRevs: Record<string, number> = {};
    for (const id of [...op.boards.keys(), ...op.deleteBoardIds]) {
      const known = persistedRevs[id];
      if (known !== undefined) expectedRevs[id] = known;
    }
    // a board deleted by this change is neither written nor given history
    const deleted = new Set(op.deleteBoardIds);
    return {
      putBoards: [...op.boards.values()].filter((board) => !deleted.has(board.id)),
      deleteBoardIds: op.deleteBoardIds,
      events: op.events.filter((event) => !deleted.has(event.boardId)),
      expectedRevs,
    };
  };

  /** Rejects a write the storage schema would refuse, before any network call. */
  const rejection = (violation: RowViolation | null): Result<void, PortError> | null =>
    violation === null ? null : { ok: false, error: violation === 'TOO_LARGE' ? TOO_LARGE : INVALID };

  const send = async (op: PendingOp): Promise<Result<void, PortError>> => {
    try {
      if (op.kind === 'change') {
        const change = toChange(op);
        return (
          rejection(findRowViolation(change.putBoards, change.events)) ??
          (await deps.persistence.commit(change))
        );
      }
      const known = new Set(op.workspace.boards.map((board) => board.id));
      const own = op.events.filter((event) => known.has(event.boardId));
      return (
        rejection(findRowViolation(op.workspace.boards, own)) ??
        (await deps.persistence.replaceAll(op.workspace, own))
      );
    } catch {
      return { ok: false, error: { code: 'WRITE_FAILED', message: WRITE_FAILED_MESSAGE } };
    }
  };

  const confirm = (op: PendingOp): void => {
    if (op.kind === 'replace') {
      persistedRevs = revsOf(op.workspace);
      deps.preferences?.saveActiveBoardId(op.workspace.activeBoardId);
      return;
    }
    if (op.activeBoardId !== undefined) deps.preferences?.saveActiveBoardId(op.activeBoardId);
    const next: Record<string, number> = {
      ...persistedRevs,
      ...Object.fromEntries([...op.boards.values()].map((board) => [board.id, board.rev])),
    };
    op.deleteBoardIds.forEach((id) => {
      delete next[id];
    });
    persistedRevs = next;
  };

  let failedLast = false;

  const pump = (): void => {
    if (inFlight) return;
    const op = queue.shift();
    if (op === undefined) {
      setStatus(failedLast ? 'error' : 'idle');
      settle();
      return;
    }
    inFlight = true;
    sending = op;
    void send(op).then((result) => {
      inFlight = false;
      sending = null;
      if (result.ok) {
        confirm(op);
        failedLast = false;
      } else {
        failedLast = true;
        // a stale write can never succeed; any other failure is retried with the next change
        retained = result.error.code === 'STALE' ? null : op;
        reportError(result.error);
      }
      pump();
    });
  };

  const enqueue = (op: PendingOp): void => {
    if (op.kind === 'replace') {
      // a full replacement supersedes everything not yet sent
      queue = [op];
      retained = null;
    } else {
      if (retained !== null) {
        queue.unshift(retained);
        retained = null;
      }
      const last = queue.at(-1);
      if (last !== undefined && last.kind === 'change') {
        queue[queue.length - 1] = mergeChanges(last, op);
      } else {
        queue.push(op);
      }
    }
    persistence = 'saving';
    pump();
  };

  // ---- commits -----------------------------------------------------------------------------

  const commitBoard = (
    next: Board,
    context: Ctx,
    origin: EventOrigin,
    previous: Board = state.board,
  ): void => {
    const events = diffBoard(previous, next, { ctx: context, origin });
    const workspace = withBoard(state.workspace, next);
    enqueue({
      kind: 'change',
      boards: new Map([[next.id, next]]),
      deleteBoardIds: [],
      events,
    });
    publish({ workspace });
  };

  const mutate = (apply: (board: Board, ctx: Ctx) => Result<Board, Message>): StoreResult => {
    const context = makeCtx();
    const previous = state.board;
    const result = apply(previous, context);
    if (!result.ok) return fail(result.error);
    if (result.value === previous) return OK; // nothing changed: no undo step, no commit
    history = recordChange(history, previous);
    commitBoard(result.value, context, 'user', previous);
    return OK;
  };

  const travel = (
    step: (current: Board) => HistoryStep<Board> | null,
    origin: 'undo' | 'redo',
    emptyMessage: string,
  ): StoreResult => {
    const current = state.board;
    const target = step(current);
    if (target === null) return fail({ message: emptyMessage });
    const context = makeCtx();
    history = target.history;
    // the log and the stale guard are append-only: a restored snapshot is still a new revision
    const restored: Board = { ...target.value, rev: current.rev + 1, updatedAt: context.now };
    commitBoard(restored, context, origin, current);
    return OK;
  };

  const adopt = (bundle: WorkspaceBundle): void => {
    history = emptyHistory();
    enqueue({ kind: 'replace', workspace: bundle.workspace, events: bundle.events });
    publish({ workspace: bundle.workspace, filters: DEFAULT_FILTERS, selection: [] });
  };

  const columnTasks = (columnId: ColumnId): readonly Task[] =>
    getTasksByColumn(state.board, columnId);

  const reorder = (taskId: string, index: number): StoreResult => {
    const task = state.board.tasks.find((candidate) => candidate.id === taskId);
    return task
      ? mutate((board, ctx) => moveTask(board, taskId, task.columnId, ctx, { index }))
      : fail({ message: TASK_NOT_FOUND });
  };

  const resolveLabelNames = (names: readonly string[]): Result<readonly string[], StoreError> => {
    const context = makeCtx();
    let board = state.board;
    const ids: string[] = [];
    for (const raw of names) {
      const name = raw.trim();
      if (name === '') continue;
      const lowered = name.toLowerCase();
      let found = board.labels.find((label) => label.name.toLowerCase() === lowered);
      if (found === undefined) {
        const added = addLabel(board, { name, color: deps.labelColor(name) }, context);
        if (!added.ok) return fail(added.error);
        board = added.value;
        found = board.labels.find((label) => label.name.toLowerCase() === lowered);
      }
      if (found !== undefined && !ids.includes(found.id)) ids.push(found.id);
    }
    if (board !== state.board) commitBoard(board, context, 'user');
    return { ok: true, value: ids };
  };

  /**
   * Applies a workspace-level change. Boards whose object changed are put, missing ones deleted;
   * events come from `diffBoard`. Changing the active board (or its own name/archive state)
   * resets history and filters because snapshots of the previous state are no longer valid.
   */
  const workspaceOp = (
    apply: (workspace: Workspace, ctx: Ctx) => Result<Workspace, DomainError>,
  ): StoreResult => {
    const context = makeCtx();
    const previous = state.workspace;
    const result = apply(previous, context);
    if (!result.ok) return fail(result.error);
    const next = result.value;
    const before = new Map(previous.boards.map((board) => [board.id, board]));
    const remaining = new Set(next.boards.map((board) => board.id));
    const put = next.boards.filter((board) => before.get(board.id) !== board);
    const deleteBoardIds = previous.boards
      .filter((board) => !remaining.has(board.id))
      .map((board) => board.id);
    const events = put.flatMap((board) =>
      diffBoard(before.get(board.id) ?? null, board, { ctx: context, origin: 'user' }),
    );
    const activeChanged = next.activeBoardId !== previous.activeBoardId;
    const activeTouched =
      activeChanged || before.get(previous.activeBoardId) !== activeBoardOf(next);
    enqueue({
      kind: 'change',
      boards: new Map(put.map((board) => [board.id, board])),
      deleteBoardIds,
      events,
      ...(activeChanged ? { activeBoardId: next.activeBoardId } : {}),
    });
    if (activeTouched) {
      history = emptyHistory();
      publish({ workspace: next, filters: DEFAULT_FILTERS });
    } else {
      publish({ workspace: next });
    }
    return OK;
  };

  const createBoardOp = (name: string): StoreResult =>
    workspaceOp((workspace, context) => {
      const added = addBoard(workspace, name, context);
      const created = added.ok ? added.value.boards.at(-1) : undefined;
      if (!added.ok || created === undefined) return added;
      return { ok: true, value: { ...added.value, activeBoardId: created.id } };
    });

  /** Events not yet confirmed as persisted, oldest first (in flight, retained, queued). */
  const pendingEvents = (): { readonly events: BoardEvent[]; readonly replaced: boolean } => {
    const ops: PendingOp[] = [];
    if (sending !== null) ops.push(sending);
    if (retained !== null) ops.push(retained);
    ops.push(...queue);
    let start = 0;
    ops.forEach((op, index) => {
      if (op.kind === 'replace') start = index;
    });
    const replaced = ops.slice(start).some((op) => op.kind === 'replace');
    return { events: ops.slice(start).flatMap((op) => [...op.events]), replaced };
  };

  const loadEvents = async (
    boardId?: string,
  ): Promise<Result<readonly BoardEvent[], StoreError>> => {
    const known = state.workspace.boards.map((board) => board.id);
    if (boardId !== undefined && !known.includes(boardId)) return { ok: true, value: [] };
    const wanted = new Set(boardId === undefined ? known : [boardId]);
    const queuedBefore = pendingEvents();
    const loaded = await Promise.all(
      [...wanted].map((id) => deps.persistence.loadEvents(id)),
    );
    const queuedAfter = pendingEvents();
    const merged = new Map<string, BoardEvent>();
    const take = (event: BoardEvent): void => {
      if (wanted.has(event.boardId) && !merged.has(event.id)) merged.set(event.id, event);
    };
    for (const result of loaded) {
      if (!result.ok) return fail(result.error);
      // a pending full replacement supersedes whatever storage still holds
      if (!queuedBefore.replaced) result.value.forEach(take);
    }
    queuedBefore.events.forEach(take);
    queuedAfter.events.forEach(take);
    const sorted = [...merged.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return { ok: true, value: sorted };
  };

  // ---- views and selection -----------------------------------------------------------------

  const validateViewName = (name: string, exceptId?: string): Result<string, StoreError> => {
    const trimmed = name.trim();
    if (trimmed === '' || trimmed.length > VIEW_NAME_MAX) {
      return fail({ message: `El nombre de la vista debe tener entre 1 y ${VIEW_NAME_MAX} caracteres.` });
    }
    const lowered = trimmed.toLowerCase();
    const taken = state.savedViews.some(
      (view) => view.id !== exceptId && view.name.toLowerCase() === lowered,
    );
    return taken ? fail({ message: 'Ya existe una vista con ese nombre.' }) : { ok: true, value: trimmed };
  };

  const storeViews = (views: readonly SavedView[]): StoreResult => {
    deps.preferences?.saveViews(state.board.id, views);
    publish({ savedViews: views });
    return OK;
  };

  const findView = (id: string): SavedView | undefined =>
    state.savedViews.find((view) => view.id === id);

  const VIEW_NOT_FOUND = 'No se encontró la vista guardada.';

  const setSelection = (ids: readonly string[]): void => {
    const same = ids.length === state.selection.length && ids.every((id, i) => id === state.selection[i]);
    if (!same) publish({ selection: ids });
  };

  // ---- bulk operations ---------------------------------------------------------------------

  /** Runs `step` for each distinct id on one working copy; the first failure aborts everything. */
  const bulk = (
    taskIds: readonly string[],
    step: (board: Board, task: Task, ctx: Ctx) => Result<Board, Message>,
  ): StoreResult =>
    mutate((board, ctx) => {
      let current = board;
      for (const id of new Set(taskIds)) {
        const task = current.tasks.find((candidate) => candidate.id === id);
        if (task === undefined) return fail({ message: `No se encontró la tarjeta "${id}".` });
        const result = step(current, task, ctx);
        if (!result.ok) {
          return fail({ message: `No se pudo modificar la tarjeta "${task.title}": ${result.error.message}` });
        }
        current = result.value;
      }
      return { ok: true, value: current };
    });

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onPersistError(listener) {
      errorListeners.add(listener);
      return () => {
        errorListeners.delete(listener);
      };
    },
    getState: () => state,
    getWorkspace: () => state.workspace,
    getBoard: () => state.board,
    getColumns: () => state.board.columns,
    getLabels: () => state.board.labels,
    getTheme: () => state.theme,
    getFilters: () => state.filters,
    hasActiveFilters: () => hasActiveFilters(state.filters),
    getStartupWarning: () => deps.startupWarning,
    getReferenceDate: referenceDate,
    getColumnTasks: columnTasks,
    getVisibleColumnTasks: (columnId) =>
      filterTasks(columnTasks(columnId), effectiveFilters(state.board, state.filters), referenceDate()),
    getWipEvaluations: () => state.wip,

    addTask: (input) => mutate((board, ctx) => createTask(board, input, ctx)),
    updateTask: (taskId, patch) => mutate((board, ctx) => updateTask(board, taskId, patch, ctx)),
    deleteTask: (taskId) => mutate((board, ctx) => deleteTask(board, taskId, ctx)),
    moveTask: (taskId, columnId, index) =>
      mutate((board, ctx) =>
        moveTask(board, taskId, columnId, ctx, index === undefined ? {} : { index }),
      ),
    reorderTask: reorder,
    addSubtask: (taskId, title) =>
      mutate((board, ctx) => addSubtask(board, taskId, { title }, ctx)),
    renameSubtask: (taskId, subtaskId, title) =>
      mutate((board, ctx) => updateSubtaskTitle(board, taskId, subtaskId, title, ctx)),
    toggleSubtask: (taskId, subtaskId) =>
      mutate((board, ctx) => toggleSubtask(board, taskId, subtaskId, ctx)),
    removeSubtask: (taskId, subtaskId) =>
      mutate((board, ctx) => removeSubtask(board, taskId, subtaskId, ctx)),
    resolveLabelNames,

    getActiveView: () => state.activeView,
    setActiveView(view) {
      if (view === state.activeView) return;
      deps.preferences?.saveLastView(state.board.id, view);
      // metrics has no cards to select: entering it drops the selection (and its bulk bar)
      publish(view === 'metrics' ? { activeView: view, selection: [] } : { activeView: view });
    },
    getSort: () => state.sort,
    setSort(sort) {
      if (sort.key === state.sort.key && sort.direction === state.sort.direction) return;
      publish({ sort: { key: sort.key, direction: sort.direction } });
    },
    getSavedViews: () => state.savedViews,
    saveCurrentView(name) {
      const valid = validateViewName(name);
      if (!valid.ok) return fail(valid.error);
      const view: SavedView = {
        id: deps.newId(),
        name: valid.value,
        filters: state.filters,
        view: state.activeView,
        sort: state.sort,
      };
      return storeViews([...state.savedViews, view]);
    },
    applySavedView(id) {
      const view = findView(id);
      if (view === undefined) return fail({ message: VIEW_NOT_FOUND });
      deps.preferences?.saveLastView(state.board.id, view.view);
      publish({ filters: view.filters, activeView: view.view, sort: view.sort ?? DEFAULT_SORT });
      return OK;
    },
    renameSavedView(id, name) {
      if (findView(id) === undefined) return fail({ message: VIEW_NOT_FOUND });
      const valid = validateViewName(name, id);
      if (!valid.ok) return fail(valid.error);
      return storeViews(
        state.savedViews.map((view) => (view.id === id ? { ...view, name: valid.value } : view)),
      );
    },
    deleteSavedView(id) {
      if (findView(id) === undefined) return fail({ message: VIEW_NOT_FOUND });
      return storeViews(state.savedViews.filter((view) => view.id !== id));
    },
    getSelection: () => state.selection,
    toggleSelected(taskId) {
      if (state.selection.includes(taskId)) {
        setSelection(state.selection.filter((id) => id !== taskId));
      } else if (visibleOrder(state.board, state).includes(taskId)) {
        setSelection([...state.selection, taskId]);
      }
    },
    selectRange(fromId, toId) {
      const order = visibleOrder(state.board, state);
      const from = order.indexOf(fromId);
      const to = order.indexOf(toId);
      if (from === -1 || to === -1) return;
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      setSelection([...state.selection, ...range.filter((id) => !state.selection.includes(id))]);
    },
    selectAllVisible: () => setSelection(visibleOrder(state.board, state)),
    clearSelection: () => setSelection([]),

    moveTasks: (taskIds, columnId) =>
      bulk(taskIds, (board, task, ctx) => moveTask(board, task.id, columnId, ctx)),
    setLabelOnTasks: (taskIds, labelId, on) =>
      bulk(taskIds, (board, task, ctx) => {
        if (task.labelIds.includes(labelId) === on) return { ok: true, value: board };
        const labelIds = on ? [...task.labelIds, labelId] : task.labelIds.filter((id) => id !== labelId);
        return updateTask(board, task.id, { labelIds }, ctx);
      }),
    archiveTasks: (taskIds) => bulk(taskIds, (board, task, ctx) => archiveTask(board, task.id, ctx)),
    setPriorityOnTasks: (taskIds, priority) =>
      bulk(taskIds, (board, task, ctx) =>
        task.priority === priority && !task.archivedAt
          ? { ok: true, value: board }
          : updateTask(board, task.id, { priority }, ctx),
      ),
    deleteTasks: (taskIds) => bulk(taskIds, (board, task, ctx) => deleteTask(board, task.id, ctx)),

    switchBoard(boardId) {
      if (boardId === state.workspace.activeBoardId) return OK;
      const switched = setActiveBoard(state.workspace, boardId, makeCtx());
      if (!switched.ok) return fail(switched.error);
      history = emptyHistory();
      enqueue({
        kind: 'change',
        boards: new Map(),
        deleteBoardIds: [],
        events: [],
        activeBoardId: boardId,
      });
      publish({ workspace: switched.value, filters: DEFAULT_FILTERS });
      return OK;
    },

    getBoards: () => state.workspace.boards.filter((board) => board.archivedAt === null),
    getArchivedBoards: () => state.workspace.boards.filter((board) => board.archivedAt !== null),
    getActiveBoardId: () => state.board.id,
    createBoard: createBoardOp,
    renameBoard: (boardId, name) => workspaceOp((ws, ctx) => renameBoard(ws, boardId, name, ctx)),
    duplicateBoard: (boardId) => workspaceOp((ws, ctx) => duplicateBoard(ws, boardId, ctx)),
    archiveBoard: (boardId) => workspaceOp((ws, ctx) => archiveBoard(ws, boardId, ctx)),
    restoreBoard: (boardId) => workspaceOp((ws, ctx) => restoreBoard(ws, boardId, ctx)),
    deleteBoard: (boardId) => workspaceOp((ws, ctx) => deleteBoard(ws, boardId, ctx)),

    addColumn: (title) => mutate((board, ctx) => addColumn(board, { title }, ctx)),
    renameColumn: (columnId, title) =>
      mutate((board, ctx) => renameColumn(board, columnId, title, ctx)),
    moveColumn: (columnId, toIndex) =>
      mutate((board, ctx) => moveColumn(board, columnId, toIndex, ctx)),
    removeColumn: (columnId, moveTasksTo) =>
      mutate((board, ctx) =>
        removeColumn(board, columnId, ctx, moveTasksTo === undefined ? {} : { moveTasksTo }),
      ),
    setColumnWipLimit: (columnId, limit) =>
      mutate((board, ctx) => setColumnWipLimit(board, columnId, limit, ctx)),
    setDoneColumn: (columnId) => mutate((board, ctx) => setDoneColumn(board, columnId, ctx)),

    getLabelColors: () => LABEL_COLORS,
    addLabel: (name, color) => mutate((board, ctx) => addLabel(board, { name, color }, ctx)),
    updateLabel: (labelId, patch) => mutate((board, ctx) => updateLabel(board, labelId, patch, ctx)),
    removeLabel: (labelId) => mutate((board, ctx) => removeLabel(board, labelId, ctx)),

    blockTask: (taskId, reason) => mutate((board, ctx) => blockTask(board, taskId, reason, ctx)),
    unblockTask: (taskId) => mutate((board, ctx) => unblockTask(board, taskId, ctx)),
    archiveTask: (taskId) => mutate((board, ctx) => archiveTask(board, taskId, ctx)),
    restoreTask: (taskId) => mutate((board, ctx) => restoreTask(board, taskId, ctx)),
    getArchivedTasks: () => getArchivedTasks(state.board),
    addComment: (taskId, body) => mutate((board, ctx) => addComment(board, taskId, body, ctx)),
    editComment: (taskId, commentId, body) =>
      mutate((board, ctx) => editComment(board, taskId, commentId, body, ctx)),
    deleteComment: (taskId, commentId) =>
      mutate((board, ctx) => deleteComment(board, taskId, commentId, ctx)),

    getTemplates: () => state.board.templates,
    addTemplate: (input) => mutate((board, ctx) => addTemplate(board, input, ctx)),
    updateTemplate: (templateId, patch) =>
      mutate((board, ctx) => updateTemplate(board, templateId, patch, ctx)),
    removeTemplate: (templateId) => mutate((board, ctx) => removeTemplate(board, templateId, ctx)),
    createTaskFromTemplate: (templateId, columnId) =>
      mutate((board, ctx) =>
        createTaskFromTemplate(board, templateId, ctx, columnId === undefined ? {} : { columnId }),
      ),

    loadEvents,
    async loadMetrics(range) {
      const loaded = await loadEvents(state.board.id);
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        value: computeFlowMetrics(state.board, loaded.value, range, deps.clock()),
      };
    },
    async getTaskEvents(taskId) {
      const loaded = await loadEvents(state.board.id);
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        value: loaded.value.filter((event) => 'taskId' in event && event.taskId === taskId),
      };
    },

    undo: () => travel((current) => undoStep(history, current), 'undo', 'No hay nada que deshacer.'),
    redo: () => travel((current) => redoStep(history, current), 'redo', 'No hay nada que rehacer.'),
    canUndo: () => state.canUndo,
    canRedo: () => state.canRedo,

    setFilters: (patch) => publish({ filters: { ...state.filters, ...patch } }),
    clearFilters: () => publish({ filters: DEFAULT_FILTERS }),
    toggleTheme() {
      const theme: Theme = state.theme === 'light' ? 'dark' : 'light';
      deps.themes.save(theme);
      publish({ theme });
    },
    resetDemo() {
      adopt(deps.createDemo(makeCtx(), referenceDate()));
      return OK;
    },
    async exportJson() {
      await this.flush();
      const workspace = state.workspace;
      const loaded = await Promise.all(
        workspace.boards.map((board) => deps.persistence.loadEvents(board.id)),
      );
      const events: BoardEvent[] = [];
      for (const result of loaded) {
        if (!result.ok) return fail(result.error);
        events.push(...result.value);
      }
      return { ok: true, value: deps.serializer.serialize(workspace, events, deps.clock()) };
    },
    importJson(raw) {
      const parsed = deps.serializer.deserialize(raw, makeCtx());
      if (!parsed.ok) return fail(parsed.error);
      adopt(parsed.value);
      return OK;
    },
    flush: () => {
      // a failed write is retained until the next change: retry it now so flush reports the truth
      if (retained !== null && !inFlight) {
        queue.unshift(retained);
        retained = null;
        persistence = 'saving';
        pump();
      }
      const saved = (): boolean => !failedLast && retained === null && queue.length === 0 && !inFlight;
      return inFlight || queue.length > 0
        ? new Promise<void>((resolve) => {
            drainWaiters.push(resolve);
          }).then(saved)
        : Promise.resolve(saved());
    },
  };
}
