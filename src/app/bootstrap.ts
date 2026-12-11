import { AuthLayout } from '../layouts/AuthLayout.ts';
import { ConfigErrorPage, LoadFailedPage, SessionFailedPage } from '../pages/StatusPages.ts';
import { createAuthStore } from '../stores/auth-store.ts';
import type { AuthStore } from '../stores/auth-store.ts';
import type { BoardStore } from '../stores/index.ts';
import type { AuthService, AuthUser, BoardShapePersistence, ThemePersistence } from '../services/ports.ts';
import { readBoardShape } from '../components/board/board-shape.ts';
import { createApp } from './App.ts';
import { resolveRoute } from './router.ts';
import { skeletonFor } from './skeletons.ts';
import type { AppHandle } from './App.ts';

export interface BootstrapDeps {
  readonly root: HTMLElement;
  /** `null` when the Supabase configuration is missing: the app shows a configuration screen. */
  readonly auth: AuthService | null;
  /** Loads the visitor's workspace and builds its board store; rejects with a user-facing message. */
  readonly openWorkspace: (user: AuthUser) => Promise<BoardStore>;
  /** Saved light/dark preference, applied before anything renders so the first screen follows it. */
  readonly themes?: ThemePersistence;
  /** Remembers how the board looked, so the next load's skeleton has the same lanes and cards. */
  readonly boardShapes?: BoardShapePersistence;
  readonly win?: Window;
}

export interface Bootstrap {
  dispose(): void;
}

/**
 * Decides what the page shows: configuration error, the skeleton of the current view, session error or the board.
 * Every visitor gets a session without asking: an existing one is reused, otherwise an anonymous one is created.
 */
export function bootstrap({ root, auth, openWorkspace, themes, boardShapes, win = window }: BootstrapDeps): Bootstrap {
  if (themes !== undefined) win.document.documentElement.dataset.theme = themes.load();
  if (auth === null) {
    root.replaceChildren(wrapStatus(ConfigErrorPage()));
    return { dispose: () => root.replaceChildren() };
  }

  const authStore: AuthStore = createAuthStore(auth);
  let mounted: { app: AppHandle; userId: string } | null = null;
  /** Bumped by every action that replaces what is on screen, so a slower earlier one cannot overwrite it. */
  let generation = 0;
  let disposed = false;
  /** True while the visitor's session is being replaced on purpose: the sign-out must not start another one. */
  let restarting = false;

  const teardownApp = (): void => {
    mounted?.app.dispose();
    mounted = null;
  };

  /** Session check, anonymous sign-in and workspace load all wait behind the placeholder of the view the url points at. */
  const showSkeleton = (): void => {
    teardownApp();
    root.replaceChildren(skeletonFor(resolveRoute(win.location.hash).view, boardShapes?.load() ?? null));
  };

  /** Measured once the board is laid out; a burst of renders collapses into one snapshot. */
  let shapeFrame: number | null = null;
  const rememberBoardShape = (board: HTMLElement): void => {
    if (boardShapes === undefined) return;
    if (shapeFrame !== null) win.cancelAnimationFrame(shapeFrame);
    shapeFrame = win.requestAnimationFrame(() => {
      shapeFrame = null;
      if (!disposed && board.isConnected) boardShapes.save(readBoardShape(board));
    });
  };

  const showSessionFailed = (): void => {
    teardownApp();
    root.replaceChildren(wrapStatus(SessionFailedPage({ onRetry: () => void startSession() })));
    root.querySelector<HTMLElement>('[data-action="retry"]')?.focus({ preventScroll: true });
  };

  /** Opens an anonymous session once; a failure shows the error page and never retries by itself. */
  async function startSession(): Promise<void> {
    generation += 1;
    const mine = generation;
    showSkeleton();
    await authStore.signInAnonymously();
    if (disposed || mine !== generation) return;
    if (authStore.getState().status === 'signed-out') showSessionFailed();
  }

  /** Ends the current session and starts a fresh one: a new anonymous account with newly seeded data. */
  async function restart(): Promise<void> {
    restarting = true;
    generation += 1;
    showSkeleton();
    await authStore.signOut();
    restarting = false;
    if (!disposed) await startSession();
  }

  const openFor = async (user: AuthUser): Promise<void> => {
    generation += 1;
    const mine = generation;
    showSkeleton();
    let store: BoardStore;
    try {
      store = await openWorkspace(user);
    } catch (cause) {
      if (mine !== generation || disposed) return;
      const message = cause instanceof Error ? cause.message : 'Error desconocido.';
      root.replaceChildren(
        wrapStatus(
          LoadFailedPage({
            message,
            onRetry: () => void openFor(user),
            onRestart: () => void restart(),
          }),
        ),
      );
      return;
    }
    if (mine !== generation || disposed) return;
    const app = createApp(store, {
      onResetData: restart,
      onBoardRendered: (board) => rememberBoardShape(board),
    });
    mounted = { app, userId: user.id };
    root.replaceChildren(app.element);
  };

  const render = (): void => {
    const state = authStore.getState();
    if (state.status === 'loading' || restarting) {
      showSkeleton();
    } else if (state.status === 'signed-out') {
      void startSession();
    } else if (state.user !== null && mounted?.userId !== state.user.id) {
      void openFor(state.user);
    }
  };

  let lastStatus = authStore.getState().status;
  let lastUserId = authStore.getState().user?.id ?? null;
  const unsubscribe = authStore.subscribe((state) => {
    // request progress (pending / error) is not a session change
    const userId = state.user?.id ?? null;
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
      if (shapeFrame !== null) win.cancelAnimationFrame(shapeFrame);
      unsubscribe();
      authStore.dispose();
      teardownApp();
      root.replaceChildren();
    },
  };
}

function wrapStatus(content: HTMLElement): HTMLElement {
  const layout = AuthLayout();
  layout.outlet.append(content);
  return layout.element;
}
