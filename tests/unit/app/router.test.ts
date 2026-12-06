import { describe, expect, it } from 'vitest';
import { VIEW_ROUTES, parseRoute, viewHash } from '../../../src/app/router.ts';

describe('parseRoute', () => {
  it.each([
    ['#/tablero', 'board'],
    ['#/lista', 'list'],
    ['#/calendario', 'calendar'],
    ['#/metricas', 'metrics'],
  ] as const)('maps %s to the %s view', (hash, view) => {
    expect(parseRoute(hash)).toEqual({ kind: 'view', view });
  });

  it.each(['', '#', '#/', '/'])('treats %j as the root (no view chosen yet)', (hash) => {
    expect(parseRoute(hash)).toEqual({ kind: 'root' });
  });

  it('tolerates a trailing slash and a query string', () => {
    expect(parseRoute('#/lista/')).toEqual({ kind: 'view', view: 'list' });
    expect(parseRoute('#/metricas?rango=30')).toEqual({ kind: 'view', view: 'metrics' });
  });

  it('works without the leading hash character', () => {
    expect(parseRoute('/calendario')).toEqual({ kind: 'view', view: 'calendar' });
  });

  it('reports unknown paths as not found, keeping the path', () => {
    expect(parseRoute('#/nada')).toEqual({ kind: 'not-found', path: '/nada' });
    expect(parseRoute('#/lista/extra')).toEqual({ kind: 'not-found', path: '/lista/extra' });
    expect(parseRoute('#/Lista')).toEqual({ kind: 'not-found', path: '/Lista' });
  });
});

describe('viewHash', () => {
  it('serializes every view to its hash and round-trips through parseRoute', () => {
    for (const view of Object.keys(VIEW_ROUTES) as (keyof typeof VIEW_ROUTES)[]) {
      expect(viewHash(view)).toBe(`#${VIEW_ROUTES[view].path}`);
      expect(parseRoute(viewHash(view))).toEqual({ kind: 'view', view });
    }
  });
});

describe('login route', () => {
  it('parses #/login as the login route', () => {
    expect(parseRoute('#/login')).toEqual({ kind: 'login' });
  });
});
