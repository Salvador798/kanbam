/**
 * Supabase connection settings, read from Vite env vars (see .env.example).
 * Missing or invalid settings return null: the app then shows a configuration error screen (no guest mode).
 * Only the publishable key may reach the browser; secret / service_role keys are rejected.
 */
export interface SupabaseConfig {
  readonly url: string;
  readonly publishableKey: string;
}

interface SupabaseEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

const SECRET_KEY_PREFIXES: readonly string[] = ['sb_secret_'];

const LOCAL_HOSTS: readonly string[] = ['localhost', '127.0.0.1'];

/** https only, except plain http for a local Supabase (`supabase start`) on localhost / 127.0.0.1. */
function parseHttpsUrl(raw: string | undefined): string | null {
  const value = raw?.trim().replace(/\/+$/, '') ?? '';
  if (value === '') return null;
  try {
    const url = new URL(value);
    const allowed =
      url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname));
    return allowed && url.hostname !== '' ? url.origin : null;
  } catch {
    return null;
  }
}

const JWT_SHAPE = /^[^.]+\.([^.]+)\.[^.]*$/;

/** Reads the `role` claim of a legacy JWT key, or null when the payload cannot be decoded. */
function readJwtRole(payloadSegment: string): string | null {
  try {
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) =>
      c.charCodeAt(0),
    );
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof payload !== 'object' || payload === null) return null;
    const role = (payload as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

/**
 * Misconfiguration guard, not a security check: the JWT signature cannot be verified client-side.
 * A legacy JWT key is only accepted when it claims the `anon` role (service_role bypasses RLS).
 */
function parsePublishableKey(raw: string | undefined): string | null {
  const value = raw?.trim() ?? '';
  if (value === '') return null;
  if (SECRET_KEY_PREFIXES.some((prefix) => value.startsWith(prefix))) return null;
  const jwt = JWT_SHAPE.exec(value);
  if (jwt !== null && readJwtRole(jwt[1] ?? '') !== 'anon') return null;
  return value;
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
