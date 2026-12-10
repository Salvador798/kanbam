import type { AuthError, SupabaseClient, User } from '@supabase/supabase-js';
import type { AuthFailure, AuthService, AuthUser } from '../ports.ts';
import { err, ok } from '../../domain/result.ts';

export const AUTH_MESSAGES = {
  invalidCredentials: 'Correo o contraseña incorrectos.',
  emailNotConfirmed: 'Confirma tu correo antes de iniciar sesión.',
  userExists: 'Ya existe una cuenta con ese correo.',
  weakPassword: 'La contraseña es demasiado débil (mínimo 6 caracteres).',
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
  if (code === 'invalid_credentials' || text.includes('invalid login credentials')) {
    return AUTH_MESSAGES.invalidCredentials;
  }
  if (code === 'email_not_confirmed' || text.includes('email not confirmed')) {
    return AUTH_MESSAGES.emailNotConfirmed;
  }
  if (code === 'user_already_exists' || code === 'email_exists' || text.includes('already registered')) {
    return AUTH_MESSAGES.userExists;
  }
  if (code === 'weak_password' || text.includes('password should be')) {
    return AUTH_MESSAGES.weakPassword;
  }
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || error.status === 429) {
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
  return { id: user.id, email: user.email ?? '', isAnonymous: user.is_anonymous === true };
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
    async signIn(email, password) {
      try {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error !== null) return fail(error);
        const user = toAuthUser(data.user);
        return user === null ? err({ message: AUTH_MESSAGES.generic }) : ok(user);
      } catch (cause) {
        return thrown(cause);
      }
    },
    async signUp(email, password) {
      try {
        const { data, error } = await client.auth.signUp({ email, password });
        if (error !== null) return fail(error);
        // with e-mail confirmation on, an already registered address comes back with no identities
        if (data.user !== null && data.user.identities?.length === 0) {
          return err({ message: AUTH_MESSAGES.userExists });
        }
        const user = data.session === null ? null : toAuthUser(data.user);
        return ok(user === null ? { kind: 'confirm-email' as const } : { kind: 'signed-in' as const, user });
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
