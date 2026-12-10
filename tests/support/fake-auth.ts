import type { AuthFailure, AuthService, AuthUser } from '../../src/services/ports.ts';
import type { Result } from '../../src/domain/model.ts';

export interface FakeAuth extends AuthService {
  emit(user: AuthUser | null): void;
  readonly calls: string[];
  next: {
    session: Result<AuthUser | null, AuthFailure>;
    signOut: Result<void, AuthFailure>;
    anonymous: Result<AuthUser, AuthFailure>;
  };
}

/** A visitor that already has a session when the app opens. */
export const RETURNING: AuthUser = { id: 'u1' };
/** The visitor the next anonymous sign-in creates. */
export const NEWCOMER: AuthUser = { id: 'anon1' };

export function createFakeAuth(): FakeAuth {
  const listeners = new Set<(user: AuthUser | null) => void>();
  const calls: string[] = [];
  const fake: FakeAuth = {
    calls,
    next: {
      session: { ok: true, value: null },
      signOut: { ok: true, value: undefined },
      anonymous: { ok: true, value: NEWCOMER },
    },
    getSession: () => Promise.resolve(fake.next.session),
    signOut: () => {
      calls.push('signOut');
      return Promise.resolve(fake.next.signOut);
    },
    signInAnonymously: () => {
      calls.push('signInAnonymously');
      return Promise.resolve(fake.next.anonymous);
    },
    onAuthChange(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    emit: (user) => listeners.forEach((listener) => listener(user)),
  };
  return fake;
}
