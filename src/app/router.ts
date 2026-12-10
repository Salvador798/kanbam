import type { ViewMode } from '../services/ports.ts';

/** Hash route of each view; the URL is the source of truth for which view is shown. */
export const VIEW_ROUTES: Readonly<Record<ViewMode, { readonly path: string; readonly title: string }>> = {
  board: { path: '/tablero', title: 'Tablero' },
  list: { path: '/lista', title: 'Lista' },
  calendar: { path: '/calendario', title: 'Calendario' },
  metrics: { path: '/metricas', title: 'Métricas' },
};

/** Hash of the sign-in screen (shown by the bootstrap while signed out). */
const LOGIN_PATH = '/login';
export const LOGIN_HASH = `#${LOGIN_PATH}`;

export type Route =
  | { readonly kind: 'root' }
  | { readonly kind: 'login' }
  | { readonly kind: 'view'; readonly view: ViewMode }
  | { readonly kind: 'not-found'; readonly path: string };

/** Hash of the home dashboard (the bare root). */
export const HOME_HASH = '#/';

/** A route that renders a page: the bare root is the home dashboard; the login url redirects to it. */
export type ResolvedRoute =
  | { readonly kind: 'home' }
  | Exclude<Route, { kind: 'root' | 'login' }>;

export type RouteChange = 'initial' | 'navigate' | 'history';

const VIEW_BY_PATH = new Map<string, ViewMode>(
  (Object.entries(VIEW_ROUTES) as [ViewMode, { path: string }][]).map(([view, { path }]) => [path, view]),
);

export function parseRoute(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const path = raw.split('?')[0] ?? '';
  if (path === '' || path === '/') return { kind: 'root' };
  const normalized = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (normalized === LOGIN_PATH) return { kind: 'login' };
  const view = VIEW_BY_PATH.get(normalized);
  return view === undefined ? { kind: 'not-found', path: normalized } : { kind: 'view', view };
}

export function viewHash(view: ViewMode): string {
  return `#${VIEW_ROUTES[view].path}`;
}

export interface RouterOptions {
  readonly win?: Window;
  /** Demo visitors have no dashboard: the root and the login url lead to the board. */
  readonly demo?: boolean;
  readonly onRoute: (route: ResolvedRoute, change: RouteChange) => void;
}

export interface Router {
  start(): void;
  navigate(view: ViewMode): void;
  navigateHome(): void;
  current(): ResolvedRoute | null;
  dispose(): void;
}

const sameRoute = (a: ResolvedRoute | null, b: ResolvedRoute): boolean => {
  if (a === null || a.kind !== b.kind) return false;
  if (a.kind === 'view') return a.view === (b as typeof a).view;
  if (a.kind === 'not-found') return a.path === (b as typeof a).path;
  return true;
};

export function createRouter({ win = window, demo = false, onRoute }: RouterOptions): Router {
  let current: ResolvedRoute | null = null;
  let started = false;

  const resolve = (): ResolvedRoute => {
    const route = parseRoute(win.location.hash);
    if (demo && (route.kind === 'login' || route.kind === 'root')) {
      win.history.replaceState(null, '', viewHash('board'));
      return { kind: 'view', view: 'board' };
    }
    if (route.kind === 'login') {
      // a signed-in user visiting the login url lands on the dashboard; replace, not push,
      // so the login url does not become a back-button trap
      win.history.replaceState(null, '', HOME_HASH);
      return { kind: 'home' };
    }
    return route.kind === 'root' ? { kind: 'home' } : route;
  };

  const apply = (route: ResolvedRoute, change: RouteChange): void => {
    if (sameRoute(current, route)) return;
    current = route;
    onRoute(route, change);
  };

  const onHashChange = (): void => apply(resolve(), 'history');

  return {
    start() {
      if (started) return;
      started = true;
      win.addEventListener('hashchange', onHashChange);
      apply(resolve(), 'initial');
    },
    navigate(view) {
      const route: ResolvedRoute = { kind: 'view', view };
      if (sameRoute(current, route)) return;
      win.location.hash = viewHash(view);
      apply(route, 'navigate');
    },
    navigateHome() {
      const route: ResolvedRoute = { kind: 'home' };
      if (sameRoute(current, route)) return;
      win.location.hash = HOME_HASH;
      apply(route, 'navigate');
    },
    current: () => current,
    dispose() {
      win.removeEventListener('hashchange', onHashChange);
      started = false;
    },
  };
}
