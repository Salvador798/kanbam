// v2 (single board, free-text tags) -> v3 (workspace with labels and event log).
import type { BoardEvent } from '../../domain/events.ts';
import { LABEL_COLORS } from '../../domain/model.ts';
import type { Board, Column, Ctx, Label, LabelColor, Task, Workspace } from '../../domain/model.ts';
import { isRecord } from './guards-v3.ts';
import { migrateLegacyBoard } from './v2/legacy.ts';
import { migrateBoardPayload } from './v2/migrations.ts';
import { err, ok } from './v2/result.ts';
import type { PersistedBoardEnvelope, SchemaError } from './v2/schema.ts';
import type { Result } from './v2/types.ts';
import type { Task as TaskV2 } from './v2/types.ts';

export const DEFAULT_BOARD_ID = 'board-default';
export const DEFAULT_BOARD_NAME = 'Mi tablero';
const EPOCH_SENTINEL = '1970-01-01T00:00:00.000Z';

export interface MigratedWorkspace {
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
}

export interface MigrationOutcome extends MigratedWorkspace {
  /** Legacy (MVP) tasks that were dropped because their data was invalid. */
  readonly skipped: number;
}

/** 32-bit FNV-1a over UTF-16 code units. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function labelColorForName(name: string): LabelColor {
  return LABEL_COLORS[fnv1a(name.toLowerCase()) % LABEL_COLORS.length] ?? 'gray';
}

function realTime(value: string, ctx: Ctx): string {
  return value === EPOCH_SENTINEL ? ctx.now : value;
}

interface LabelIndex {
  readonly labels: Label[];
  readonly byKey: Map<string, string>;
}

function buildLabelIndex(tasks: readonly TaskV2[]): LabelIndex {
  const index: LabelIndex = { labels: [], byKey: new Map() };
  for (const task of tasks) {
    for (const tag of task.tags) {
      const key = tag.toLowerCase();
      if (!index.byKey.has(key)) {
        const id = `label-${index.labels.length + 1}`;
        index.byKey.set(key, id);
        index.labels.push({ id, name: tag, color: labelColorForName(tag) });
      }
    }
  }
  return index;
}

function mapTask(task: TaskV2, labelIndex: LabelIndex): Task {
  const labelIds = new Set<string>();
  for (const tag of task.tags) {
    const id = labelIndex.byKey.get(tag.toLowerCase());
    if (id !== undefined) labelIds.add(id);
  }
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    columnId: task.columnId,
    order: task.order,
    priority: task.priority,
    labelIds: [...labelIds],
    dueDate: task.dueDate,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: task.subtasks.map((subtask) => ({ ...subtask })),
    comments: [],
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function earliest(values: readonly string[]): string | null {
  let best: string | null = null;
  for (const value of values) {
    if (best === null || Date.parse(value) < Date.parse(best)) best = value;
  }
  return best;
}

export function migrateV2ToV3(envelope: PersistedBoardEnvelope, ctx: Ctx): MigratedWorkspace {
  const v2 = envelope.board;
  const columnsV2 = [...v2.columns].sort((a, b) => a.order - b.order);
  const columnRank = new Map(columnsV2.map((column, rank) => [column.id, rank]));
  const scanOrder = [...v2.tasks].sort(
    (a, b) =>
      (columnRank.get(a.columnId) ?? 0) - (columnRank.get(b.columnId) ?? 0) || a.order - b.order,
  );
  const labelIndex = buildLabelIndex(scanOrder);
  const columns: readonly Column[] = columnsV2.map((column) => ({
    id: column.id,
    title: column.title,
    wipLimit: column.wipLimit,
    isDone: column.id === 'done',
  }));
  const tasks = scanOrder.map((task) => mapTask(task, labelIndex));
  const createdAt = realTime(
    earliest(v2.tasks.map((task) => task.createdAt).filter((at) => at !== EPOCH_SENTINEL)) ??
      envelope.updatedAt,
    ctx,
  );
  const board: Board = {
    id: DEFAULT_BOARD_ID,
    name: DEFAULT_BOARD_NAME,
    rev: 0,
    columns,
    labels: labelIndex.labels,
    tasks,
    templates: [],
    createdAt,
    updatedAt: realTime(envelope.updatedAt, ctx),
    archivedAt: null,
  };
  const chronological = [...tasks].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const events: BoardEvent[] = [
    { id: ctx.newId(), boardId: board.id, at: createdAt, origin: 'migration', type: 'board.created' },
    ...chronological.map(
      (task): BoardEvent => ({
        id: ctx.newId(),
        boardId: board.id,
        at: realTime(task.createdAt, ctx),
        origin: 'migration',
        type: 'task.created',
        taskId: task.id,
        columnId: task.columnId,
        title: task.title,
      }),
    ),
  ];
  return { workspace: { boards: [board], activeBoardId: board.id }, events };
}

function invalidSchema(): SchemaError {
  return {
    code: 'INVALID_SCHEMA',
    message: 'Los datos del tablero no tienen una estructura válida.',
  };
}

/** Whether a payload is the MVP raw state: `{ version, tasks, theme }` with no schema marker. */
function isLegacyMvp(payload: Record<string, unknown>): boolean {
  return !('app' in payload) && !('schemaVersion' in payload) && !('board' in payload);
}

/**
 * Full chain for any pre-v3 payload: legacy MVP / v0 -> v1 -> v2 (frozen v2 code) -> v3.
 * Accepts persisted envelopes and their bare shapes; untrusted input.
 */
export function migratePayloadToV3(payload: unknown, ctx: Ctx): Result<MigrationOutcome, SchemaError> {
  if (!isRecord(payload)) {
    return err(invalidSchema());
  }
  if (isLegacyMvp(payload) && Array.isArray(payload.tasks) && !('columns' in payload)) {
    const legacy = migrateLegacyBoard(payload, ctx.now);
    if (!legacy.ok) return legacy;
    const envelope: PersistedBoardEnvelope = {
      schemaVersion: 2,
      updatedAt: ctx.now,
      board: legacy.value.board,
    };
    return ok({ ...migrateV2ToV3(envelope, ctx), skipped: legacy.value.skipped });
  }
  const migrated = migrateBoardPayload(payload);
  if (!migrated.ok) return migrated;
  return ok({ ...migrateV2ToV3(migrated.value, ctx), skipped: 0 });
}
