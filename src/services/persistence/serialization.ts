// v3 JSON export/import. Import also accepts every earlier format through the migration chain.
import type { BoardEvent } from '../../domain/events.ts';
import type { Ctx, Workspace } from '../../domain/model.ts';
import { isBoardEvent, isRecord, isWorkspace, sanitizeEvent, sanitizeWorkspace } from './guards-v3.ts';
import { migratePayloadToV3 } from './migrate-v3.ts';
import { err, ok } from './v2/result.ts';
import { EXPORT_APP_ID } from './v2/schema.ts';
import type { SchemaError } from './v2/schema.ts';
import type { Result } from './v2/types.ts';

export const EXPORT_SCHEMA_VERSION = 3;

export interface ExportedWorkspaceEnvelope {
  readonly app: string;
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
}

export interface ImportedWorkspace {
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
  /** Legacy (MVP) tasks dropped because their data was invalid. */
  readonly skipped: number;
}

export function exportWorkspaceToJson(
  workspace: Workspace,
  events: readonly BoardEvent[],
  exportedAt: string = new Date().toISOString(),
): string {
  const envelope: ExportedWorkspaceEnvelope = {
    app: EXPORT_APP_ID,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt,
    workspace,
    events,
  };
  return JSON.stringify(envelope, null, 2);
}

function invalidSchema(message: string): SchemaError {
  return { code: 'INVALID_SCHEMA', message };
}

function parseJson(raw: string): Result<unknown, SchemaError> {
  try {
    return ok(JSON.parse(raw));
  } catch {
    return err({ code: 'INVALID_JSON', message: 'El archivo no contiene JSON válido.' });
  }
}

/** The MVP exported its raw state: `{ version, tasks, theme }` with no `app` marker. */
function isLegacyExport(payload: Record<string, unknown>): boolean {
  return !('app' in payload) && !('schemaVersion' in payload) && Array.isArray(payload.tasks);
}

function importV3(payload: Record<string, unknown>): Result<ImportedWorkspace, SchemaError> {
  const { workspace, events } = payload;
  if (!isWorkspace(workspace) || !Array.isArray(events) || !events.every(isBoardEvent)) {
    return err(invalidSchema('El archivo no es un respaldo válido de este tablero.'));
  }
  const clean = sanitizeWorkspace(workspace);
  const boardIds = new Set(clean.boards.map((board) => board.id));
  return ok({
    workspace: clean,
    events: events.filter((event) => boardIds.has(event.boardId)).map(sanitizeEvent),
    skipped: 0,
  });
}

export function importWorkspaceFromJson(
  raw: string,
  ctx: Ctx,
): Result<ImportedWorkspace, SchemaError> {
  const parsed = parseJson(raw);
  if (!parsed.ok) return parsed;
  const payload = parsed.value;
  if (!isRecord(payload)) {
    return err(invalidSchema('El archivo no es un respaldo válido de este tablero.'));
  }
  if (isLegacyExport(payload)) {
    return migratePayloadToV3(payload, ctx);
  }
  if (payload.app !== EXPORT_APP_ID || typeof payload.schemaVersion !== 'number') {
    return err(invalidSchema('El archivo no es un respaldo válido de este tablero.'));
  }
  if (payload.schemaVersion === EXPORT_SCHEMA_VERSION) {
    return importV3(payload);
  }
  if (payload.schemaVersion > EXPORT_SCHEMA_VERSION) {
    return err({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: 'La versión del esquema de datos no es compatible con esta aplicación.',
    });
  }
  return migratePayloadToV3(
    { schemaVersion: payload.schemaVersion, updatedAt: payload.exportedAt, board: payload.board },
    ctx,
  );
}
