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

  describe('legacy JWT keys', () => {
    const b64url = (value: object | string): string =>
      Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
    const jwt = (payload: object | string): string =>
      `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.c2lnbmF0dXJl`;
    const parse = (key: string) =>
      parseSupabaseConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: key });

    it('accepts a JWT whose role is anon', () => {
      const key = jwt({ iss: 'supabase', role: 'anon' });
      expect(parse(key)).toEqual({ url: URL_OK, publishableKey: key });
    });

    it('rejects a service_role JWT', () => {
      expect(parse(jwt({ iss: 'supabase', role: 'service_role' }))).toBeNull();
    });

    it('rejects a JWT with an unknown or missing role', () => {
      expect(parse(jwt({ role: 'authenticated' }))).toBeNull();
      expect(parse(jwt({ iss: 'supabase' }))).toBeNull();
    });

    it('rejects a malformed JWT', () => {
      expect(parse(jwt('not json'))).toBeNull();
      expect(parse(`${b64url({ alg: 'HS256' })}.%%%.sig`)).toBeNull();
      expect(parse(jwt('null'))).toBeNull();
    });
  });
});
