import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRouter } from '../../../src/app/router.ts';
import type { ResolvedRoute, RouteChange, Router } from '../../../src/app/router.ts';
import type { ViewMode } from '../../../src/services/ports.ts';

type Seen = { route: ResolvedRoute; change: RouteChange };

let router: Router | null = null;

function setup(defaultView: ViewMode = 'board') {
  const seen: Seen[] = [];
  router = createRouter({
    win: window,
    defaultView: () => defaultView,
    onRoute: (route, change) => seen.push({ route, change }),
  });
  return { router, seen };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => {
  router?.dispose();
  router = null;
});

describe('createRouter', () => {
  it('redirects an empty hash to the default view and reports it as initial', () => {
    const { router, seen } = setup('list');
    router.start();
    expect(window.location.hash).toBe('#/lista');
    expect(seen).toEqual([{ route: { kind: 'view', view: 'list' }, change: 'initial' }]);
  });

  it('honours a deep link instead of the default view', () => {
    window.location.hash = '#/metricas';
    const { router, seen } = setup('board');
    router.start();
    expect(window.location.hash).toBe('#/metricas');
    expect(seen).toEqual([{ route: { kind: 'view', view: 'metrics' }, change: 'initial' }]);
  });

  it('navigate updates the hash and notifies synchronously, once', async () => {
    const { router, seen } = setup();
    router.start();
    router.navigate('calendar');
    expect(window.location.hash).toBe('#/calendario');
    expect(seen.at(-1)).toEqual({ route: { kind: 'view', view: 'calendar' }, change: 'navigate' });
    await tick();
    expect(seen).toHaveLength(2);
  });

  it('ignores navigating to the view that is already shown', () => {
    const { router, seen } = setup();
    router.start();
    router.navigate('board');
    expect(seen).toHaveLength(1);
  });

  it('follows back and forward through hashchange', async () => {
    const { router, seen } = setup();
    router.start();
    router.navigate('list');
    router.navigate('metrics');
    window.history.back();
    await vi.waitFor(() => expect(seen.at(-1)?.route).toEqual({ kind: 'view', view: 'list' }));
    expect(seen.at(-1)?.change).toBe('history');
    expect(router.current()).toEqual({ kind: 'view', view: 'list' });
  });

  it('resolves an unknown hash to not-found without touching the url', async () => {
    const { router, seen } = setup();
    router.start();
    window.location.hash = '#/nada';
    await vi.waitFor(() => expect(seen.at(-1)?.route).toEqual({ kind: 'not-found', path: '/nada' }));
    expect(window.location.hash).toBe('#/nada');
  });

  it('stops listening after dispose', async () => {
    const { router, seen } = setup();
    router.start();
    router.dispose();
    window.location.hash = '#/lista';
    await tick();
    expect(seen).toHaveLength(1);
  });
});
