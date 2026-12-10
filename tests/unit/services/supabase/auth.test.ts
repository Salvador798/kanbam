import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AUTH_MESSAGES, createSupabaseAuthService, mapAuthError } from '../../../../src/services/supabase/auth.ts';

describe('mapAuthError', () => {
  it.each([
    [{ code: 'invalid_credentials', message: 'x' }, AUTH_MESSAGES.invalidCredentials],
    [{ message: 'Invalid login credentials' }, AUTH_MESSAGES.invalidCredentials],
    [{ code: 'email_not_confirmed', message: 'x' }, AUTH_MESSAGES.emailNotConfirmed],
    [{ code: 'user_already_exists', message: 'x' }, AUTH_MESSAGES.userExists],
    [{ message: 'User already registered' }, AUTH_MESSAGES.userExists],
    [{ code: 'weak_password', message: 'x' }, AUTH_MESSAGES.weakPassword],
    [{ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }, AUTH_MESSAGES.network],
    [{ status: 429, message: 'x' }, AUTH_MESSAGES.rateLimited],
    [{ message: 'something odd' }, AUTH_MESSAGES.generic],
  ])('maps %j', (error, expected) => {
    expect(mapAuthError(error)).toBe(expected);
  });
});

function clientWith(auth: Record<string, unknown>): SupabaseClient {
  return { auth } as unknown as SupabaseClient;
}

const USER = { id: 'u1', email: 'a@b.co', identities: [{}], is_anonymous: false };

describe('createSupabaseAuthService', () => {
  it('signs in and returns the user', async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({ data: { user: USER, session: {} }, error: null });
    const service = createSupabaseAuthService(clientWith({ signInWithPassword }));
    expect(await service.signIn('a@b.co', 'secret1')).toEqual({ ok: true, value: { id: 'u1', email: 'a@b.co', isAnonymous: false } });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: 'secret1' });
  });

  it('maps sign-in errors and thrown network failures', async () => {
    const failing = createSupabaseAuthService(
      clientWith({
        signInWithPassword: vi.fn().mockResolvedValue({ data: {}, error: { code: 'invalid_credentials', message: 'x' } }),
      }),
    );
    expect(await failing.signIn('a', 'b')).toEqual({ ok: false, error: { message: AUTH_MESSAGES.invalidCredentials } });
    const offline = createSupabaseAuthService(
      clientWith({ signInWithPassword: vi.fn().mockRejectedValue(new Error('Failed to fetch')) }),
    );
    expect(await offline.signIn('a', 'b')).toEqual({ ok: false, error: { message: AUTH_MESSAGES.network } });
  });

  it('reports a pending e-mail confirmation when sign-up returns no session', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: USER, session: null }, error: null });
    const service = createSupabaseAuthService(clientWith({ signUp }));
    expect(await service.signUp('a@b.co', 'secret1')).toEqual({ ok: true, value: { kind: 'confirm-email' } });
  });

  it('signs in right after sign-up when a session is returned', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: USER, session: {} }, error: null });
    const service = createSupabaseAuthService(clientWith({ signUp }));
    expect(await service.signUp('a@b.co', 'secret1')).toEqual({
      ok: true,
      value: { kind: 'signed-in', user: { id: 'u1', email: 'a@b.co', isAnonymous: false } },
    });
  });

  it('detects an already registered address (obfuscated response)', async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: { ...USER, identities: [] }, session: null }, error: null });
    const service = createSupabaseAuthService(clientWith({ signUp }));
    expect(await service.signUp('a@b.co', 'secret1')).toEqual({ ok: false, error: { message: AUTH_MESSAGES.userExists } });
  });

  it('reads the session, signs out and unsubscribes', async () => {
    const unsubscribe = vi.fn();
    let listener: (event: string, session: unknown) => void = () => undefined;
    const auth = {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: USER } }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn((cb: typeof listener) => {
        listener = cb;
        return { data: { subscription: { unsubscribe } } };
      }),
    };
    const service = createSupabaseAuthService(clientWith(auth));
    expect(await service.getSession()).toEqual({ ok: true, value: { id: 'u1', email: 'a@b.co', isAnonymous: false } });
    expect(await service.signOut()).toEqual({ ok: true, value: undefined });
    const seen: unknown[] = [];
    const off = service.onAuthChange((user) => seen.push(user));
    listener('SIGNED_IN', { user: USER });
    listener('SIGNED_OUT', null);
    expect(seen).toEqual([{ id: 'u1', email: 'a@b.co', isAnonymous: false }, null]);
    off();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('signs in anonymously and flags the user as anonymous', async () => {
    const signInAnonymously = vi
      .fn()
      .mockResolvedValue({ data: { user: { id: 'g1', is_anonymous: true }, session: {} }, error: null });
    const service = createSupabaseAuthService(clientWith({ signInAnonymously }));
    expect(await service.signInAnonymously()).toEqual({ ok: true, value: { id: 'g1', email: '', isAnonymous: true } });
  });

  it('maps anonymous sign-in errors and thrown failures', async () => {
    const disabled = createSupabaseAuthService(
      clientWith({
        signInAnonymously: vi.fn().mockResolvedValue({ data: {}, error: { code: 'anonymous_provider_disabled', message: 'x' } }),
      }),
    );
    expect(await disabled.signInAnonymously()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.generic } });
    const offline = createSupabaseAuthService(
      clientWith({ signInAnonymously: vi.fn().mockRejectedValue(new Error('Failed to fetch')) }),
    );
    expect(await offline.signInAnonymously()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.network } });
  });

  it('fails when anonymous sign-in returns no user', async () => {
    const service = createSupabaseAuthService(
      clientWith({ signInAnonymously: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) }),
    );
    expect(await service.signInAnonymously()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.generic } });
  });
});
