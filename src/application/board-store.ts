import {
  addLabel,
  addSubtask,
  createTask,
  deleteTask,
  diffBoard,
  getBoardWipEvaluations,
  getTasksByColumn,
  moveTask,
  removeSubtask,
  setActiveBoard,
  toggleSubtask,
  updateSubtaskTitle,
  updateTask,
} from '../domain/index.ts';
import type {
  Board,
  BoardEvent,
  Column,
  ColumnId,
  CreateTaskInput,
  Ctx,
  DomainError,
  EventOrigin,
  Label,
  Result,
  Task,
  UpdateTaskPatch,
  WipEvaluation,
  Workspace,
} from '../domain/index.ts';
import { DEFAULT_FILTERS, filterTasks, hasActiveFilters } from './filters.ts';
import type { BoardFilters } from './filters.ts';
import { emptyHistory, recordChange, redoStep, undoStep } from './history.ts';
import type { History, HistoryStep } from './history.ts';
import type {
  DemoFactory,
  LabelColorPicker,
  PersistChange,
  PortError,
  Theme,
  ThemePersistence,
  WorkspaceBundle,
  WorkspacePersistence,
  WorkspaceSerializer,
} from './ports.ts';

export interface StoreError {
  readonly message: string;
}

export type StoreResult = Result<void, StoreError>;

export const STALE_MESSAGE = 'Datos modificados en otra pestaña; recarga.';

export interface BoardStoreDeps {
  /** Workspace obtained from `persistence.load()` before the store is created. */
  readonly workspace: Workspace;
  readonly persistence: WorkspacePersistence;
  readonly themes: ThemePersistence;
  readonly serializer: WorkspaceSerializer;
  readonly createDemo: DemoFactory;
  readonly labelColor: LabelColorPicker;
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
  /** Activates another board; resets undo/redo history and filters. */
  switchBoard(boardId: string): StoreResult;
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
  /** Resolves once every queued write has been attempted. */
  flush(): Promise<void>;
}

const OK: StoreResult = { ok: true, value: undefined };
const TASK_NOT_FOUND = 'No se encontró la tarea solicitada.';
const WRITE_FAILED_MESSAGE = 'No se pudieron guardar los cambios.';

type Message = DomainError | { readonly message: string };
type Core = Pick<StoreState, 'workspace' | 'filters' | 'theme' | 'persistence'>;

interface PendingChange {
  readonly kind: 'change';
  readonly boards: ReadonlyMap<string, Board>;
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
  return {
    kind: 'change',
    boards: new Map([...older.boards, ...newer.boards]),
    events: [...older.events, ...newer.events],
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
  let drainWaiters: (() => void)[] = [];

  const makeCtx = (): Ctx => ({ now: deps.clock(), newId: deps.newId });
  const referenceDate = (): Date => new Date(deps.clock());

  let state: StoreState = buildState({
    workspace: deps.workspace,
    filters: DEFAULT_FILTERS,
    theme: deps.themes.load(),
    persistence,
  });

  function buildState(core: Core): StoreState {
    const board = activeBoardOf(core.workspace);
    return {
      ...core,
      board,
      wip: getBoardWipEvaluations(board),
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
    };
  }

  const publish = (patch: Partial<Core>): void => {
    state = buildState({
      workspace: state.workspace,
      filters: state.filters,
      theme: state.theme,
      persistence,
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
    const putBoards = [...op.boards.values()];
    const expectedRevs: Record<string, number> = {};
    for (const board of putBoards) {
      const known = persistedRevs[board.id];
      if (known !== undefined) expectedRevs[board.id] = known;
    }
    return {
      putBoards,
      deleteBoardIds: [],
      events: op.events,
      expectedRevs,
      ...(op.activeBoardId === undefined ? {} : { activeBoardId: op.activeBoardId }),
    };
  };

  const send = async (op: PendingOp): Promise<Result<void, PortError>> => {
    try {
      return op.kind === 'change'
        ? await deps.persistence.commit(toChange(op))
        : await deps.persistence.replaceAll(op.workspace, op.events);
    } catch {
      return { ok: false, error: { code: 'WRITE_FAILED', message: WRITE_FAILED_MESSAGE } };
    }
  };

  const confirm = (op: PendingOp): void => {
    if (op.kind === 'replace') {
      persistedRevs = revsOf(op.workspace);
      return;
    }
    persistedRevs = {
      ...persistedRevs,
      ...Object.fromEntries([...op.boards.values()].map((board) => [board.id, board.rev])),
    };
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
    void send(op).then((result) => {
      inFlight = false;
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
    enqueue({ kind: 'change', boards: new Map([[next.id, next]]), events });
    publish({ workspace });
  };

  const mutate = (apply: (board: Board, ctx: Ctx) => Result<Board, DomainError>): StoreResult => {
    const context = makeCtx();
    const previous = state.board;
    const result = apply(previous, context);
    if (!result.ok) return fail(result.error);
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
    publish({ workspace: bundle.workspace, filters: DEFAULT_FILTERS });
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
      filterTasks(columnTasks(columnId), state.filters, referenceDate()),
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

    switchBoard(boardId) {
      if (boardId === state.workspace.activeBoardId) return OK;
      const switched = setActiveBoard(state.workspace, boardId, makeCtx());
      if (!switched.ok) return fail(switched.error);
      history = emptyHistory();
      enqueue({ kind: 'change', boards: new Map(), events: [], activeBoardId: boardId });
      publish({ workspace: switched.value, filters: DEFAULT_FILTERS });
      return OK;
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
    flush: () =>
      inFlight || queue.length > 0
        ? new Promise<void>((resolve) => {
            drainWaiters.push(resolve);
          })
        : Promise.resolve(),
  };
}
