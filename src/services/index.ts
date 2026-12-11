export type { StorageAdapter } from './storage.ts';

export { createLocalStorageThemeRepository } from './theme.ts';
export type { ThemeRepository } from './theme.ts';


export { BOARD_SHAPE_KEY, createLocalStorageBoardShape } from './board-shape.ts';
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
