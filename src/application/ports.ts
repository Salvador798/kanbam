import type { BoardEvent } from '../domain/events.ts';
import type { Board, Ctx, LabelColor, Result, Workspace } from '../domain/model.ts';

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

/** One atomic write-behind commit (coalesced by the store's serial queue). */
export interface PersistChange {
  readonly putBoards: readonly Board[];
  readonly deleteBoardIds: readonly string[];
  readonly events: readonly BoardEvent[];
  readonly activeBoardId?: string;
  /** Board id -> `rev` last confirmed as persisted; a mismatch in storage fails with `STALE`. */
  readonly expectedRevs: Readonly<Record<string, number>>;
}

/** Workspace persistence port (v3). Async write-behind; the store stays synchronous. */
export interface WorkspacePersistence {
  load(): Promise<{ workspace: Workspace; warning?: string }>;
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
