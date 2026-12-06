import { describe, expect, it } from 'vitest';
import { parseSupabaseConfig } from '../../../../src/services/supabase/config.ts';

const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const KEY_OK = 'sb_publishable_abc123XYZ';

describe('parseSupabaseConfig', () => {
  it('returns the config when url and publishable key are valid', () => {
    expect(
      parseSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK }),
    ).toEqual({ url: URL_OK, publishableKey: KEY_OK });
  });

  it('trims whitespace and a trailing slash from the url', () => {
    expect(
      parseSupabaseConfig({
        VITE_SUPABASE_URL: ` ${URL_OK}/ `,
        VITE_SUPABASE_PUBLISHABLE_KEY: ` ${KEY_OK} `,
      }),
    ).toEqual({ url: URL_OK, publishableKey: KEY_OK });
  });

  it('returns null when a variable is missing or empty (guest mode)', () => {
    expect(parseSupabaseConfig({})).toBeNull();
    expect(parseSupabaseConfig({ VITE_SUPABASE_URL: URL_OK })).toBeNull();
    expect(parseSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: '' })).toBeNull();
  });

  it('allows plain http only for a local Supabase (localhost / 127.0.0.1)', () => {
    for (const host of ['http://localhost:54321', 'http://127.0.0.1:54321']) {
      expect(
        parseSupabaseConfig({ VITE_SUPABASE_URL: host, VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK }),
      ).toEqual({ url: host, publishableKey: KEY_OK });
    }
    expect(
      parseSupabaseConfig({ VITE_SUPABASE_URL: 'http://localhost.evil.com', VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK }),
    ).toBeNull();
  });

  it('rejects non-https urls', () => {
    expect(
      parseSupabaseConfig({
        VITE_SUPABASE_URL: 'http://abcdefghijklmnop.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK,
      }),
    ).toBeNull();
    expect(
      parseSupabaseConfig({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_PUBLISHABLE_KEY: KEY_OK }),
    ).toBeNull();
  });

  it('rejects secret keys so they can never be shipped to the browser', () => {
    expect(
      parseSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }),
    ).toBeNull();
  });
});
