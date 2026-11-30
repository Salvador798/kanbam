export { BOARD_STORAGE_KEY, EXPORT_APP_ID, LEGACY_BOARD_STORAGE_KEY } from './v2/schema.ts';
export type { SchemaError, SchemaErrorCode } from './v2/schema.ts';
export type { StorageAdapter } from './v2/storage.ts';

export {
  isBoard,
  isBoardEvent,
  isCardTemplate,
  isColumn,
  isComment,
  isLabel,
  isSubtask,
  isTask,
  isWorkspace,
  sanitizeBoard,
  sanitizeEvent,
  sanitizeWorkspace,
} from './guards-v3.ts';

export {
  DEFAULT_BOARD_ID,
  DEFAULT_BOARD_NAME,
  fnv1a,
  labelColorForName,
  migratePayloadToV3,
  migrateV2ToV3,
} from './migrate-v3.ts';
export type { MigratedWorkspace, MigrationOutcome } from './migrate-v3.ts';

export {
  EXPORT_SCHEMA_VERSION,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
} from './serialization.ts';
export type { ExportedWorkspaceEnvelope, ImportedWorkspace } from './serialization.ts';

export { createSeedWorkspace } from './seed.ts';
export { STALE_MESSAGE } from './persist-rules.ts';

export { createIdbWorkspaceRepository } from './idb-repository.ts';
export type { IdbWorkspaceRepositoryOptions, WorkspaceMeta } from './idb-repository.ts';
export { createMemoryWorkspaceRepository } from './memory-repository.ts';
export type {
  MemoryWorkspaceRepository,
  MemoryWorkspaceRepositoryOptions,
} from './memory-repository.ts';

export { THEME_STORAGE_KEY, createLocalStorageThemeRepository } from './theme.ts';
export type { ThemeRepository } from './theme.ts';

export { PREFERENCES_KEY_PREFIX, createLocalStoragePreferences } from './preferences.ts';
