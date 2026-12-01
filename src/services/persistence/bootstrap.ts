// First-run data source: localStorage (v2 / MVP) migrated to v3, or the demo seed.
import type { BoardEvent } from '../../domain/events.ts';
import type { Ctx, Workspace } from '../../domain/model.ts';
import { isWorkspace } from './guards-v3.ts';
import { migratePayloadToV3 } from './migrate-v3.ts';
import { createSeedWorkspace } from './seed.ts';
import { BOARD_STORAGE_KEY, LEGACY_BOARD_STORAGE_KEY } from './v2/schema.ts';
import { readItem } from './v2/storage.ts';
import type { StorageAdapter } from './v2/storage.ts';

export interface InitialData {
  readonly workspace: Workspace;
  readonly events: readonly BoardEvent[];
  readonly source: 'seed' | 'localStorage';
  readonly warning?: string;
}

export const CORRUPTION_WARNING =
  'Los datos guardados estaban dañados o eran incompatibles. Se cargó el tablero de demostración.';

function skippedWarning(skipped: number): string {
  return skipped === 1
    ? 'Se omitió 1 tarea del tablero anterior porque sus datos no eran válidos.'
    : `Se omitieron ${skipped} tareas del tablero anterior porque sus datos no eran válidos.`;
}

type Parsed = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

function parseJson(raw: string): Parsed {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function seedData(ctx: Ctx, warning?: string): InitialData {
  const seed = createSeedWorkspace(ctx, new Date(ctx.now));
  return warning === undefined
    ? { ...seed, source: 'seed' }
    : { ...seed, source: 'seed', warning };
}

function migrateRaw(raw: string, ctx: Ctx): InitialData | null {
  const parsed = parseJson(raw);
  if (!parsed.ok) return null;
  const migrated = migratePayloadToV3(parsed.value, ctx);
  if (!migrated.ok || !isWorkspace(migrated.value.workspace)) return null;
  const { workspace, events, skipped } = migrated.value;
  return skipped > 0
    ? { workspace, events, source: 'localStorage', warning: skippedWarning(skipped) }
    : { workspace, events, source: 'localStorage' };
}

/**
 * Reads `kanbam:board` (falling back to the MVP key) and migrates it to v3; otherwise seeds.
 * Never writes to or deletes from `storage`. A corrupt current key yields the seed plus a warning
 * (the legacy key is then ignored, like v2); a corrupt legacy key is skipped silently.
 */
export function resolveInitialData(storage: StorageAdapter | null, ctx: Ctx): InitialData {
  if (storage === null) {
    return seedData(ctx);
  }
  const current = readItem(storage, BOARD_STORAGE_KEY);
  if (!current.ok) {
    return seedData(ctx, current.error.message);
  }
  if (current.value !== null) {
    return migrateRaw(current.value, ctx) ?? seedData(ctx, CORRUPTION_WARNING);
  }
  const legacy = readItem(storage, LEGACY_BOARD_STORAGE_KEY);
  if (legacy.ok && legacy.value !== null) {
    const migrated = migrateRaw(legacy.value, ctx);
    if (migrated !== null) return migrated;
  }
  return seedData(ctx);
}
