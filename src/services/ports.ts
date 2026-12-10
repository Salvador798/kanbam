import type { BoardEvent } from '../domain/events.ts';
import type { Board, Ctx, LabelColor, Priority, Result, Workspace } from '../domain/model.ts';
import type { DueDateStatus } from '../domain/index.ts';

/** Filter criteria of a board view; persisted inside saved views and preferences. */
export interface BoardFilters {
  readonly search: string;
  readonly priority: Priority | 'all';
  /** Label id, or `ALL_LABELS`. */
  readonly labelId: string;
  readonly dueStatus: DueDateStatus | 'all';
  readonly blocked: 'all' | 'blocked' | 'unblocked';
}

export type Theme = 'light' | 'dark';

export type PortErrorCode = 'STALE' | 'UNAVAILABLE' | 'QUOTA' | 'WRITE_FAILED';

export interface PortError {
  readonly message: string;
  readonly code: PortErrorCode;
}

/** Theme preference port (a UI preference, intentionally outside the domain board). */
export interface ThemePersistence {
  load(): Theme;
  save(theme: Theme): void;
}

/** Sidebar preference port (per device, outside the domain). */
export interface SidebarPersistence {
  loadCollapsed(): boolean;
  saveCollapsed(collapsed: boolean): void;
}

/** One atomic write-behind commit (coalesced by the store's serial queue). */
export interface PersistChange {
  readonly putBoards: readonly Board[];
  readonly deleteBoardIds: readonly string[];
  readonly events: readonly BoardEvent[];
  /** Board id -> `rev` last confirmed as persisted; a mismatch in storage fails with `STALE`. */
  readonly expectedRevs: Readonly<Record<string, number>>;
}

/** Boards as stored, in display order. `skipped` counts stored rows that were not valid boards. */
export interface StoredBoards {
  readonly boards: readonly Board[];
  readonly skipped: number;
}

/**
 * Workspace persistence port (v3): storage primitives only. Async write-behind; the store stays
 * synchronous. Deciding what to seed, which board is active or whether a write is acceptable is
 * the store layer's job.
 */
export interface WorkspacePersistence {
  /** Lists the stored (non-deleted) boards ordered by position. Rejects when storage is unreachable. */
  loadBoards(): Promise<StoredBoards>;
  /** Stores the bundle as the first data of an empty account; ignored when boards already exist. */
  seedWorkspace(bundle: WorkspaceBundle): Promise<void>;
  commit(change: PersistChange): Promise<Result<void, PortError>>;
  replaceAll(workspace: Workspace, events: readonly BoardEvent[]): Promise<Result<void, PortError>>;
  loadEvents(boardId: string): Promise<Result<readonly BoardEvent[], PortError>>;
}

/** Workspace and its event history, as moved through JSON export/import and the demo seed. */
export interface WorkspaceBundle {
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
}

/** JSON export/import port. Wired to the infrastructure serialization in `main.ts`. */
export interface WorkspaceSerializer {
  serialize(workspace: Workspace, events: readonly BoardEvent[], exportedAt: string): string;
  deserialize(raw: string, ctx: Ctx): Result<WorkspaceBundle, { readonly message: string }>;
}

/** Builds the demo workspace; `referenceDate` anchors the relative due dates. */
export type DemoFactory = (ctx: Ctx, referenceDate: Date) => WorkspaceBundle;

/** Deterministic label color for a new label name. */
export type LabelColorPicker = (name: string) => LabelColor;

/** Presentation of the active board. */
export type ViewMode = 'board' | 'list' | 'calendar' | 'metrics';

export type SortKey = 'title' | 'column' | 'priority' | 'dueDate' | 'updatedAt' | 'estimate';
export type SortDirection = 'asc' | 'desc';

export interface SortSpec {
  readonly key: SortKey;
  readonly direction: SortDirection;
}

/** A named filter preset. Presentation preference: never part of the board data. */
export interface SavedView {
  readonly id: string;
  readonly name: string;
  readonly filters: BoardFilters;
  readonly view: ViewMode;
  readonly sort?: SortSpec;
}

/** Per-device preferences port (active board, per-board saved views and last used view). Best-effort. */
export interface PreferencesPersistence {
  /** Id of the board last active on this device for the signed-in account. */
  loadActiveBoardId(): string | null;
  saveActiveBoardId(boardId: string): void;
  loadViews(boardId: string): readonly SavedView[];
  saveViews(boardId: string, views: readonly SavedView[]): void;
  loadLastView(boardId: string): ViewMode | null;
  saveLastView(boardId: string, view: ViewMode): void;
}

/** Signed-in account as the UI needs it. */
export interface AuthUser {
  readonly id: string;
  /** Empty for anonymous (demo) users. */
  readonly email: string;
  /**
   * True for a demo visitor signed in anonymously. Presentation only: it must never gate access,
   * isolation is enforced by row-level security on `auth.uid()`.
   */
  readonly isAnonymous: boolean;
}

/** Outcome of a sign-up: either a live session or a pending e-mail confirmation. */
export type SignUpOutcome =
  | { readonly kind: 'signed-in'; readonly user: AuthUser }
  | { readonly kind: 'confirm-email' };

export interface AuthFailure {
  readonly message: string;
}

/** Authentication port (Supabase Auth in production). Messages are user-facing. */
export interface AuthService {
  getSession(): Promise<Result<AuthUser | null, AuthFailure>>;
  signIn(email: string, password: string): Promise<Result<AuthUser, AuthFailure>>;
  signUp(email: string, password: string): Promise<Result<SignUpOutcome, AuthFailure>>;
  signOut(): Promise<Result<void, AuthFailure>>;
  /** Creates an isolated anonymous account (portfolio demo); fails when anonymous sign-ins are off. */
  signInAnonymously(): Promise<Result<AuthUser, AuthFailure>>;
  /** Notifies session changes (including the initial one); returns the unsubscribe function. */
  onAuthChange(callback: (user: AuthUser | null) => void): () => void;
}
