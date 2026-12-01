/**
 * Supabase connection settings, read from Vite env vars (see .env.example).
 * Missing or invalid settings return null: the app then runs in guest mode (local data only).
 * Only the publishable key may reach the browser; secret / service_role keys are rejected.
 */
export interface SupabaseConfig {
  readonly url: string;
  readonly publishableKey: string;
}

export interface SupabaseEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

const SECRET_KEY_PREFIXES: readonly string[] = ['sb_secret_'];

function parseHttpsUrl(raw: string | undefined): string | null {
  const value = raw?.trim().replace(/\/+$/, '') ?? '';
  if (value === '') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname !== '' ? url.origin : null;
  } catch {
    return null;
  }
}

function parsePublishableKey(raw: string | undefined): string | null {
  const value = raw?.trim() ?? '';
  if (value === '') return null;
  return SECRET_KEY_PREFIXES.some((prefix) => value.startsWith(prefix)) ? null : value;
}

export function parseSupabaseConfig(env: SupabaseEnv): SupabaseConfig | null {
  const url = parseHttpsUrl(env.VITE_SUPABASE_URL);
  const publishableKey = parsePublishableKey(env.VITE_SUPABASE_PUBLISHABLE_KEY);
  return url === null || publishableKey === null ? null : { url, publishableKey };
}

/** Reads the config from the build-time env injected by Vite. */
export function getSupabaseConfig(): SupabaseConfig | null {
  return parseSupabaseConfig(import.meta.env);
}
