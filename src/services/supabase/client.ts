import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseConfig } from './config.ts';
import type { SupabaseConfig } from './config.ts';

/** Builds the browser client with the publishable key; `null` when the config is missing or invalid. */
export function createSupabaseClient(
  config: SupabaseConfig | null = getSupabaseConfig(),
): SupabaseClient | null {
  if (config === null) return null;
  return createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}
