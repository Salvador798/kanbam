import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AUTH_MESSAGES, createSupabaseAuthService, mapAuthError } from '../../../../src/services/supabase/auth.ts';

describe('mapAuthError', () => {
  it.each([
    [{ code: 'anonymous_provider_disabled', message: 'x' }, AUTH_MESSAGES.guestsDisabled],
    [{ message: 'Anonymous sign-ins are disabled' }, AUTH_MESSAGES.guestsDisabled],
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

const USER = { id: 'u1', is_anonymous: true };

describe('createSupabaseAuthService', () => {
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
    expect(await service.getSession()).toEqual({ ok: true, value: { id: 'u1' } });
    expect(await service.signOut()).toEqual({ ok: true, value: undefined });
    const seen: unknown[] = [];
    const off = service.onAuthChange((user) => seen.push(user));
    listener('SIGNED_IN', { user: USER });
    listener('SIGNED_OUT', null);
    expect(seen).toEqual([{ id: 'u1' }, null]);
    off();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('reports no session as a null user', async () => {
    const service = createSupabaseAuthService(
      clientWith({ getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }) }),
    );
    expect(await service.getSession()).toEqual({ ok: true, value: null });
  });

  it('maps session and sign-out failures', async () => {
    const service = createSupabaseAuthService(
      clientWith({
        getSession: vi.fn().mockRejectedValue(new Error('Failed to fetch')),
        signOut: vi.fn().mockResolvedValue({ error: { message: 'x' } }),
      }),
    );
    expect(await service.getSession()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.network } });
    expect(await service.signOut()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.generic } });
  });

  it('signs in anonymously', async () => {
    const signInAnonymously = vi
      .fn()
      .mockResolvedValue({ data: { user: { id: 'g1', is_anonymous: true }, session: {} }, error: null });
    const service = createSupabaseAuthService(clientWith({ signInAnonymously }));
    expect(await service.signInAnonymously()).toEqual({ ok: true, value: { id: 'g1' } });
  });

  it('maps anonymous sign-in errors and thrown failures', async () => {
    const disabled = createSupabaseAuthService(
      clientWith({
        signInAnonymously: vi.fn().mockResolvedValue({ data: {}, error: { code: 'anonymous_provider_disabled', message: 'x' } }),
      }),
    );
    expect(await disabled.signInAnonymously()).toEqual({ ok: false, error: { message: AUTH_MESSAGES.guestsDisabled } });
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
