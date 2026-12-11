import { describe, expect, it } from 'vitest';
import { VIEW_ROUTES, parseRoute, resolveRoute, viewHash } from '../../../src/app/router.ts';

describe('parseRoute', () => {
  it.each([
    ['#/tablero', 'board'],
    ['#/lista', 'list'],
    ['#/calendario', 'calendar'],
    ['#/metricas', 'metrics'],
  ] as const)('maps %s to the %s view', (hash, view) => {
    expect(parseRoute(hash)).toEqual({ kind: 'view', view });
  });

  it.each(['', '#', '#/', '/'])('treats %j as no view chosen yet', (hash) => {
    expect(parseRoute(hash)).toBeNull();
  });

  it('tolerates a trailing slash and a query string', () => {
    expect(parseRoute('#/lista/')).toEqual({ kind: 'view', view: 'list' });
    expect(parseRoute('#/metricas?rango=30')).toEqual({ kind: 'view', view: 'metrics' });
  });

  it('works without the leading hash character', () => {
    expect(parseRoute('/calendario')).toEqual({ kind: 'view', view: 'calendar' });
  });

  it('reports unknown and legacy paths as no view', () => {
    expect(parseRoute('#/nada')).toBeNull();
    expect(parseRoute('#/login')).toBeNull();
    expect(parseRoute('#/lista/extra')).toBeNull();
    expect(parseRoute('#/Lista')).toBeNull();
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

describe('resolveRoute', () => {
  it('returns the view the hash points at', () => {
    expect(resolveRoute('#/lista')).toEqual({ kind: 'view', view: 'list' });
  });

  it.each(['', '#/', '#/nada', '#/board'])('falls back to the board for %j, like the router does', (hash) => {
    expect(resolveRoute(hash)).toEqual({ kind: 'view', view: 'board' });
  });
});
