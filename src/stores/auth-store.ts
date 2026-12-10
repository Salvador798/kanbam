import type { AuthService, AuthUser } from '../services/ports.ts';

export interface AuthState {
  readonly status: 'loading' | 'signed-out' | 'signed-in';
  readonly user: AuthUser | null;
  /** Last failure of an action, as a user-facing message. */
  readonly error: string | null;
  /** Informational message (e.g. "check your email to confirm"). */
  readonly notice: string | null;
  /** True while a sign-in / sign-up / sign-out request is running. */
  readonly pending: boolean;
}

export type AuthListener = (state: AuthState) => void;

export interface AuthStore {
  getState(): AuthState;
  subscribe(listener: AuthListener): () => void;
  /** Resolves the initial session and follows later session changes. Idempotent. */
  start(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Starts the portfolio demo with an isolated anonymous account; a failure leaves a notice. */
  signInAnonymously(): Promise<void>;
  clearMessages(): void;
  dispose(): void;
}

export const CONFIRM_EMAIL_NOTICE = 'Cuenta creada. Revisa tu correo para confirmar tu cuenta e inicia sesión.';

export const DEMO_UNAVAILABLE_NOTICE = 'La demo no está disponible ahora. Inicia sesión o crea una cuenta.';

const INITIAL: AuthState = { status: 'loading', user: null, error: null, notice: null, pending: false };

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
    if (state.status === 'signed-in' && state.user?.id === user.id && state.user.email === user.email && state.user.isAnonymous === user.isAnonymous) return;
    set({ status: 'signed-in', user, error: null, notice: null });
  };

  async function run(action: () => Promise<{ ok: boolean; error?: { message: string } }>): Promise<void> {
    set({ pending: true, error: null, notice: null });
    const result = await action();
    set({ pending: false, ...(result.ok ? {} : { error: result.error?.message ?? null }) });
  }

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
    signIn: (email, password) =>
      run(async () => {
        const result = await service.signIn(email, password);
        if (result.ok) applyUser(result.value);
        return result;
      }),
    signUp: (email, password) =>
      run(async () => {
        const result = await service.signUp(email, password);
        if (!result.ok) return result;
        if (result.value.kind === 'signed-in') applyUser(result.value.user);
        else set({ notice: CONFIRM_EMAIL_NOTICE });
        return { ok: true };
      }),
    signOut: () =>
      run(async () => {
        const result = await service.signOut();
        if (result.ok) applyUser(null);
        return result;
      }),
    async signInAnonymously() {
      set({ pending: true, error: null, notice: null });
      const result = await service.signInAnonymously();
      if (result.ok) {
        applyUser(result.value);
        set({ pending: false });
      } else {
        // not an error of the visitor's: a non-blocking notice next to the normal login
        set({ pending: false, notice: DEMO_UNAVAILABLE_NOTICE });
      }
    },
    clearMessages() {
      if (state.error !== null || state.notice !== null) set({ error: null, notice: null });
    },
    dispose() {
      unsubscribeAuth?.();
      unsubscribeAuth = null;
      listeners.clear();
    },
  };
}
