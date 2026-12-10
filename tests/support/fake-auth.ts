import type { AuthFailure, AuthService, AuthUser, SignUpOutcome } from '../../src/services/ports.ts';
import type { Result } from '../../src/domain/model.ts';

export interface FakeAuth extends AuthService {
  emit(user: AuthUser | null): void;
  readonly calls: string[];
  next: {
    session: Result<AuthUser | null, AuthFailure>;
    signIn: Result<AuthUser, AuthFailure>;
    signUp: Result<SignUpOutcome, AuthFailure>;
    signOut: Result<void, AuthFailure>;
    anonymous: Result<AuthUser, AuthFailure>;
  };
}

export const ALICE: AuthUser = { id: 'u1', email: 'alice@example.com', isAnonymous: false };
export const GUEST: AuthUser = { id: 'anon1', email: '', isAnonymous: true };

export function createFakeAuth(): FakeAuth {
  const listeners = new Set<(user: AuthUser | null) => void>();
  const calls: string[] = [];
  const fake: FakeAuth = {
    calls,
    next: {
      session: { ok: true, value: null },
      signIn: { ok: true, value: ALICE },
      signUp: { ok: true, value: { kind: 'confirm-email' } },
      signOut: { ok: true, value: undefined },
      // anonymous sign-ins are off by default so signed-out tests keep seeing the login screen
      anonymous: { ok: false, error: { message: 'anonymous disabled' } },
    },
    getSession: () => Promise.resolve(fake.next.session),
    signIn: (email) => {
      calls.push(`signIn:${email}`);
      return Promise.resolve(fake.next.signIn);
    },
    signUp: (email) => {
      calls.push(`signUp:${email}`);
      return Promise.resolve(fake.next.signUp);
    },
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
