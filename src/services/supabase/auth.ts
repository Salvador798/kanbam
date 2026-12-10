import type { AuthError, SupabaseClient, User } from '@supabase/supabase-js';
import type { AuthFailure, AuthService, AuthUser } from '../ports.ts';
import { err, ok } from '../../domain/result.ts';

export const AUTH_MESSAGES = {
  guestsDisabled: 'El acceso de invitados está desactivado en el servidor.',
  network: 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.',
  rateLimited: 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
  generic: 'No se pudo completar la operación. Inténtalo de nuevo.',
} as const;

interface AuthErrorLike {
  readonly message?: string;
  readonly code?: string;
  readonly name?: string;
  readonly status?: number;
}

/** Maps a Supabase auth error to a short user-facing message. */
export function mapAuthError(error: AuthErrorLike): string {
  const code = error.code ?? '';
  const text = (error.message ?? '').toLowerCase();
  if (code === 'anonymous_provider_disabled' || text.includes('anonymous sign-ins are disabled')) {
    return AUTH_MESSAGES.guestsDisabled;
  }
  if (code === 'over_request_rate_limit' || error.status === 429) {
    return AUTH_MESSAGES.rateLimited;
  }
  if (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    text.includes('failed to fetch') ||
    text.includes('network')
  ) {
    return AUTH_MESSAGES.network;
  }
  return AUTH_MESSAGES.generic;
}

function toAuthUser(user: User | null | undefined): AuthUser | null {
  if (user === null || user === undefined) return null;
  return { id: user.id };
}

function fail(error: AuthError | AuthErrorLike): ReturnType<typeof err<AuthFailure>> {
  return err({ message: mapAuthError(error) });
}

function thrown(cause: unknown): ReturnType<typeof err<AuthFailure>> {
  return err({ message: mapAuthError(cause instanceof Error ? { message: cause.message } : {}) });
}

export function createSupabaseAuthService(client: SupabaseClient): AuthService {
  return {
    async getSession() {
      try {
        const { data, error } = await client.auth.getSession();
        if (error !== null) return fail(error);
        return ok(toAuthUser(data.session?.user));
      } catch (cause) {
        return thrown(cause);
      }
    },
    async signOut() {
      try {
        const { error } = await client.auth.signOut();
        return error === null ? ok(undefined) : fail(error);
      } catch (cause) {
        return thrown(cause);
      }
    },
    async signInAnonymously() {
      try {
        const { data, error } = await client.auth.signInAnonymously();
        if (error !== null) return fail(error);
        const user = toAuthUser(data.user);
        return user === null ? err({ message: AUTH_MESSAGES.generic }) : ok(user);
      } catch (cause) {
        return thrown(cause);
      }
    },
    onAuthChange(callback) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        callback(toAuthUser(session?.user));
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
