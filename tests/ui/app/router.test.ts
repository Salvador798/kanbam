import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRouter } from '../../../src/app/router.ts';
import type { ResolvedRoute, RouteChange, Router } from '../../../src/app/router.ts';

type Seen = { route: ResolvedRoute; change: RouteChange };

let router: Router | null = null;

function setup() {
  const seen: Seen[] = [];
  router = createRouter({
    win: window,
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
  it.each(['', '#/', '#/login', '#/nada', '#/lista/extra'])('sends %j to the board, replacing the entry', (hash) => {
    window.location.hash = hash;
    const { router, seen } = setup();
    const entries = window.history.length;
    router.start();
    expect(window.location.hash).toBe('#/tablero');
    expect(window.history.length).toBe(entries);
    expect(seen).toEqual([{ route: { kind: 'view', view: 'board' }, change: 'initial' }]);
  });

  it('honours a deep link instead of the default view', () => {
    window.location.hash = '#/metricas';
    const { router, seen } = setup();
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
    window.location.hash = '#/tablero';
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

  it('redirects an unknown hash typed later to the board', async () => {
    window.location.hash = '#/lista';
    const { router, seen } = setup();
    router.start();
    window.location.hash = '#/nada';
    await vi.waitFor(() => expect(seen.at(-1)?.route).toEqual({ kind: 'view', view: 'board' }));
    expect(window.location.hash).toBe('#/tablero');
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
