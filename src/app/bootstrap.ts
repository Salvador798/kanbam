import { AuthLayout } from '../layouts/AuthLayout.ts';
import { ConfigErrorPage, LoadFailedPage } from '../pages/StatusPages.ts';
import { LoginPage } from '../pages/LoginPage.ts';
import { BoardSkeleton, DashboardSkeleton, FrameSkeleton, LoginSkeleton } from '../components/ui/Skeleton.ts';
import { createToast } from '../components/ui/Toast.ts';
import { createAuthStore } from '../stores/auth-store.ts';
import type { AuthStore } from '../stores/auth-store.ts';
import type { BoardStore } from '../stores/index.ts';
import type { AuthService, AuthUser, SidebarPersistence, ThemePersistence } from '../services/ports.ts';
import { createApp } from './App.ts';
import type { AppHandle } from './App.ts';
import { HOME_HASH, LOGIN_HASH, parseRoute, viewHash } from './router.ts';

export interface BootstrapDeps {
  readonly root: HTMLElement;
  /** `null` when the Supabase configuration is missing: the app shows a configuration screen. */
  readonly auth: AuthService | null;
  /** Loads the user's workspace and builds its board store; rejects with a user-facing message. */
  readonly openWorkspace: (user: AuthUser) => Promise<BoardStore>;
  /** Saved light/dark preference, applied before anything renders so the login screen follows it. */
  readonly themes?: ThemePersistence;
  /** Remembers the sidebar's collapsed state across visits. */
  readonly sidebar?: SidebarPersistence;
  readonly win?: Window;
}

/** Below this viewport width the sidebar is off-canvas, so the skeleton draws none. */
const SIDEBAR_MIN_WIDTH = 720;

export interface Bootstrap {
  dispose(): void;
}

/** Decides what the page shows: configuration error, loading, login or the board app. */
export function bootstrap({ root, auth, openWorkspace, sidebar, themes, win = window }: BootstrapDeps): Bootstrap {
  if (themes !== undefined) win.document.documentElement.dataset.theme = themes.load();
  if (auth === null) {
    root.replaceChildren(wrapAuth(ConfigErrorPage()));
    return { dispose: () => root.replaceChildren() };
  }

  const authStore: AuthStore = createAuthStore(auth);
  let mounted: { app: AppHandle; store: BoardStore; userId: string } | null = null;
  /** True while the user themselves is ending the session (expiry is the other way to get signed out). */
  let signingOut = false;
  let loginPage: { dispose(): void } | null = null;
  let generation = 0;
  let returnTo: string | null = null;
  let disposed = false;
  /** The automatic demo start happens once, and only for a visitor who arrives without any session. */
  let autoDemoSpent = false;
  /** True while the demo is being replaced by a fresh one: no login flash in between. */
  let restartingDemo = false;

  const clearLogin = (): void => {
    loginPage?.dispose();
    loginPage = null;
  };

  const teardownApp = (): void => {
    mounted?.app.dispose();
    mounted = null;
  };

  /** Session check: a placeholder of the sign-in card. */
  const showCheckingSession = (): void => {
    clearLogin();
    root.replaceChildren(wrapAuth(LoginSkeleton()));
  };

  /** Anonymous sign-in or demo restart: the demo only has the board, so that is the placeholder. */
  const showStartingDemo = (): void => {
    teardownApp();
    clearLogin();
    generation += 1;
    root.replaceChildren(FrameSkeleton(BoardSkeleton(), false));
  };

  /** Workspace load: a placeholder shaped like the route that will be shown. */
  const showLoadingWorkspace = (demo: boolean): void => {
    clearLogin();
    const route = parseRoute(win.location.hash);
    const home = !demo && (route.kind === 'root' || route.kind === 'login');
    // the sidebar only shows on the dashboard, and not when it is collapsed or the screen is narrow
    const withSidebar = home && !(sidebar?.loadCollapsed() ?? false) && win.innerWidth >= SIDEBAR_MIN_WIDTH;
    root.replaceChildren(FrameSkeleton(home ? DashboardSkeleton() : BoardSkeleton(), withSidebar));
  };

  const showLogin = (): void => {
    // an expired session cannot save anything any more: tell the user what was lost
    const lostChanges = !signingOut && mounted !== null && mounted.store.getState().persistence !== 'idle';
    teardownApp();
    clearLogin();
    generation += 1;
    const current = parseRoute(win.location.hash);
    if (current.kind !== 'login') {
      if (current.kind !== 'root') returnTo = win.location.hash;
      win.history.replaceState(null, '', LOGIN_HASH);
    }
    // signing out on purpose must not bring the next login back to this url
    if (signingOut) returnTo = null;
    const page = LoginPage(authStore);
    loginPage = page;
    root.replaceChildren(wrapAuth(page.element));
    if (lostChanges) {
      const toast = createToast();
      root.append(toast.element);
      toast.show('Tu sesión terminó y algunos cambios no se pudieron guardar.', 'error', { duration: 10_000 });
    }
    root.querySelector<HTMLElement>('#login-email')?.focus({ preventScroll: true });
  };

  const openFor = async (user: AuthUser): Promise<void> => {
    generation += 1;
    const mine = generation;
    teardownApp();
    // `isAnonymous` only shapes the UI (board-only demo); access is enforced by row-level security
    const demo = user.isAnonymous;
    showLoadingWorkspace(demo);
    let store: BoardStore;
    try {
      store = await openWorkspace(user);
    } catch (cause) {
      if (mine !== generation || disposed) return;
      const message = cause instanceof Error ? cause.message : 'Error desconocido.';
      root.replaceChildren(
        wrapAuth(
          LoadFailedPage({
            message,
            onRetry: () => void openFor(user),
            onSignOut: () => void authStore.signOut(),
          }),
        ),
      );
      return;
    }
    if (mine !== generation || disposed) return;
    // a fresh sign-in lands on the dashboard; a reload on a deep link keeps it
    const current = parseRoute(win.location.hash);
    const entry = demo ? viewHash('board') : HOME_HASH;
    const landing = returnTo ?? (current.kind === 'login' || current.kind === 'root' ? entry : win.location.hash);
    if (landing !== win.location.hash) win.history.replaceState(null, '', landing);
    returnTo = null;
    const app = createApp(store, {
      ...(sidebar === undefined ? {} : { sidebar }),
      account: {
        email: user.email,
        ...(demo ? { demo: { signIn: leaveDemo, restart: restartDemo } } : {}),
        signOut: async () => {
          signingOut = true;
          await authStore.signOut();
          signingOut = false;
          return { error: authStore.getState().error };
        },
      },
    });
    mounted = { app, store, userId: user.id };
    root.replaceChildren(app.element);
  };

  /** Ends the demo account on purpose and shows the normal login. */
  async function leaveDemo(): Promise<void> {
    signingOut = true;
    await authStore.signOut();
    signingOut = false;
  }

  /** Discards the demo account and starts a fresh one (new seeded data). */
  async function restartDemo(): Promise<void> {
    restartingDemo = true;
    signingOut = true;
    showStartingDemo();
    await authStore.signOut();
    signingOut = false;
    if (authStore.getState().status === 'signed-out') await authStore.signInAnonymously();
    restartingDemo = false;
    if (!disposed && authStore.getState().status === 'signed-out') showLogin();
  }

  /** First visit without a session: the portfolio demo, falling back to the login if it cannot start. */
  async function startDemo(): Promise<void> {
    autoDemoSpent = true;
    showStartingDemo();
    await authStore.signInAnonymously();
    if (!disposed && authStore.getState().status === 'signed-out') showLogin();
  }

  const render = (): void => {
    const state = authStore.getState();
    if (state.status === 'loading') {
      showCheckingSession();
    } else if (state.status === 'signed-out') {
      if (restartingDemo) {
        showStartingDemo();
      } else if (!autoDemoSpent && parseRoute(win.location.hash).kind !== 'login') {
        void startDemo();
      } else {
        showLogin();
      }
    } else if (state.user !== null && mounted?.userId !== state.user.id) {
      autoDemoSpent = true;
      void openFor(state.user);
    }
  };

  // while signed out every url leads to the login screen
  const onHashChange = (): void => {
    if (authStore.getState().status === 'signed-out' && parseRoute(win.location.hash).kind !== 'login') {
      returnTo = win.location.hash;
      win.history.replaceState(null, '', LOGIN_HASH);
    }
  };
  win.addEventListener('hashchange', onHashChange);

  let lastStatus = authStore.getState().status;
  let lastUserId = authStore.getState().user?.id ?? null;
  const unsubscribe = authStore.subscribe((state) => {
    // action progress (pending / messages) is handled by the login page itself
    const userId = state.user?.id ?? null;
    if (state.user !== null && userId === lastUserId && state.status === lastStatus) {
      // same account, new address (USER_UPDATED)
      if (!state.user.isAnonymous) mounted?.app.setAccountEmail(state.user.email);
      return;
    }
    if (state.status === lastStatus && userId === lastUserId) return;
    lastStatus = state.status;
    lastUserId = userId;
    render();
  });

  render();
  void authStore.start();

  return {
    dispose() {
      disposed = true;
      generation += 1;
      win.removeEventListener('hashchange', onHashChange);
      unsubscribe();
      authStore.dispose();
      clearLogin();
      teardownApp();
      root.replaceChildren();
    },
  };
}

function wrapAuth(content: HTMLElement): HTMLElement {
  const layout = AuthLayout();
  layout.outlet.append(content);
  return layout.element;
}
