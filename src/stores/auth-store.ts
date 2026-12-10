import type { AuthService, AuthUser } from '../services/ports.ts';

export interface AuthState {
  readonly status: 'loading' | 'signed-out' | 'signed-in';
  readonly user: AuthUser | null;
  /** Last failure of an action, as a user-facing message. */
  readonly error: string | null;
  /** True while a sign-in / sign-out request is running. */
  readonly pending: boolean;
}

export type AuthListener = (state: AuthState) => void;

export interface AuthStore {
  getState(): AuthState;
  subscribe(listener: AuthListener): () => void;
  /** Resolves the initial session and follows later session changes. Idempotent. */
  start(): Promise<void>;
  /** Gives the visitor an isolated anonymous account; a failure leaves `error` and stays signed out. */
  signInAnonymously(): Promise<void>;
  signOut(): Promise<void>;
  dispose(): void;
}

const INITIAL: AuthState = { status: 'loading', user: null, error: null, pending: false };

export function createAuthStore(service: AuthService): AuthStore {
  let state: AuthState = INITIAL;
  const listeners = new Set<AuthListener>();
  let unsubscribeAuth: (() => void) | null = null;
  let started: Promise<void> | null = null;

  const set = (patch: Partial<AuthState>): void => {
    state = { ...state, ...patch };
    [...listeners].forEach((listener) => listener(state));
  };

  const applyUser = (user: AuthUser | null): void => {
    if (user === null) {
      if (state.status !== 'signed-out') set({ status: 'signed-out', user: null });
      return;
    }
    if (state.status === 'signed-in' && state.user?.id === user.id) return;
    set({ status: 'signed-in', user, error: null });
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      started ??= (async () => {
        unsubscribeAuth = service.onAuthChange(applyUser);
        const session = await service.getSession();
        if (session.ok) {
          applyUser(session.value);
        } else if (state.status === 'loading') {
          set({ status: 'signed-out', error: session.error.message });
        }
      })();
      return started;
    },
    async signInAnonymously() {
      set({ pending: true, error: null });
      const result = await service.signInAnonymously();
      if (result.ok) {
        applyUser(result.value);
        set({ pending: false });
      } else {
        set({ pending: false, error: result.error.message });
      }
    },
    async signOut() {
      set({ pending: true, error: null });
      const result = await service.signOut();
      if (result.ok) applyUser(null);
      set({ pending: false, ...(result.ok ? {} : { error: result.error.message }) });
    },
    dispose() {
      unsubscribeAuth?.();
      unsubscribeAuth = null;
      listeners.clear();
    },
  };
}
