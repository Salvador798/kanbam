export { EXPORT_APP_ID } from './persistence/schema-error.ts';
export type { SchemaError, SchemaErrorCode } from './persistence/schema-error.ts';
export type { StorageAdapter } from './storage.ts';

export {
  isBoard,
  isBoardEvent,
  isCardTemplate,
  isColumn,
  isComment,
  isLabel,
  isTask,
  isWorkspace,
  sanitizeBoard,
  sanitizeEvent,
  sanitizeWorkspace,
} from './persistence/guards-v3.ts';

export {
  exportWorkspaceToJson,
  importWorkspaceFromJson,
} from './persistence/serialization.ts';
export type { ExportedWorkspaceEnvelope, ImportedWorkspace } from './persistence/serialization.ts';

export { createSeedWorkspace } from './persistence/seed.ts';
export { STALE_MESSAGE } from './persistence/persist-rules.ts';

export { createLocalStorageThemeRepository } from './theme.ts';
export type { ThemeRepository } from './theme.ts';

export { PREFERENCES_KEY_PREFIX, createLocalStoragePreferences } from './preferences.ts';

export { createSupabaseClient } from './supabase/client.ts';
export { getSupabaseConfig, parseSupabaseConfig } from './supabase/config.ts';
export type { SupabaseConfig } from './supabase/config.ts';
export { AUTH_MESSAGES, createSupabaseAuthService, mapAuthError } from './supabase/auth.ts';
export {
  createSupabaseWorkspaceRepository,
  toPortError,
} from './supabase/workspace-repository.ts';
export type { SupabaseWorkspaceRepositoryOptions } from './supabase/workspace-repository.ts';
