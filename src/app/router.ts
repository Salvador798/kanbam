import type { ViewMode } from '../services/ports.ts';

/** Hash route of each view; the URL is the source of truth for which view is shown. */
export const VIEW_ROUTES: Readonly<Record<ViewMode, { readonly path: string; readonly title: string }>> = {
  board: { path: '/tablero', title: 'Tablero' },
  list: { path: '/lista', title: 'Lista' },
  calendar: { path: '/calendario', title: 'Calendario' },
  metrics: { path: '/metricas', title: 'Métricas' },
};

/** The only kind of route there is: a view of the board. */
export interface Route {
  readonly kind: 'view';
  readonly view: ViewMode;
}

export type ResolvedRoute = Route;

export type RouteChange = 'initial' | 'navigate' | 'history';

const VIEW_BY_PATH = new Map<string, ViewMode>(
  (Object.entries(VIEW_ROUTES) as [ViewMode, { path: string }][]).map(([view, { path }]) => [path, view]),
);

/** The view a hash points at, or `null` for the bare root and any unknown or legacy path. */
export function parseRoute(hash: string): Route | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const path = raw.split('?')[0] ?? '';
  const normalized = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const view = VIEW_BY_PATH.get(normalized);
  return view === undefined ? null : { kind: 'view', view };
}

/** Where the bare root and any unknown or legacy hash land. */
export const FALLBACK_ROUTE: Route = { kind: 'view', view: 'board' };

/** The route a hash will actually render, without touching the url (what the router resolves to). */
export function resolveRoute(hash: string): Route {
  return parseRoute(hash) ?? FALLBACK_ROUTE;
}

export function viewHash(view: ViewMode): string {
  return `#${VIEW_ROUTES[view].path}`;
}

export interface RouterOptions {
  readonly win?: Window;
  readonly onRoute: (route: ResolvedRoute, change: RouteChange) => void;
}

export interface Router {
  start(): void;
  navigate(view: ViewMode): void;
  current(): ResolvedRoute | null;
  dispose(): void;
}

export function createRouter({ win = window, onRoute }: RouterOptions): Router {
  let current: ResolvedRoute | null = null;
  let started = false;

  /** Anything that is not a view (root, empty hash, legacy urls) lands on the board; replace, not push. */
  const resolve = (): ResolvedRoute => {
    const route = parseRoute(win.location.hash);
    if (route !== null) return route;
    win.history.replaceState(null, '', viewHash('board'));
    return FALLBACK_ROUTE;
  };

  const apply = (route: ResolvedRoute, change: RouteChange): void => {
    if (current?.view === route.view) return;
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
      if (current?.view === view) return;
      win.location.hash = viewHash(view);
      apply({ kind: 'view', view }, 'navigate');
    },
    current: () => current,
    dispose() {
      win.removeEventListener('hashchange', onHashChange);
      started = false;
    },
  };
}
