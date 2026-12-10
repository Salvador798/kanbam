import { describe, expect, it } from 'vitest';
import { Breadcrumb, breadcrumbTrail } from '../../../../src/components/navigation/Breadcrumb.ts';

describe('breadcrumbTrail', () => {
  it('is only "Inicio" on the dashboard', () => {
    expect(breadcrumbTrail({ kind: 'home' }, 'Mi tablero')).toEqual([{ label: 'Inicio' }]);
  });

  it('is Inicio > board > view on a view route', () => {
    expect(breadcrumbTrail({ kind: 'view', view: 'list' }, 'Mi tablero')).toEqual([
      { label: 'Inicio', href: '#/' },
      { label: 'Mi tablero', href: '#/tablero' },
      { label: 'Lista' },
    ]);
  });

  it('ends with the not-found title on unknown routes', () => {
    expect(breadcrumbTrail({ kind: 'not-found', path: '/x' }, 'B')).toEqual([
      { label: 'Inicio', href: '#/' },
      { label: 'Página no encontrada' },
    ]);
  });
});

describe('Breadcrumb', () => {
  it('renders a labelled nav with an ordered list and aria-current on the last item', () => {
    const crumb = Breadcrumb();
    crumb.sync([{ label: 'Inicio', href: '#/' }, { label: 'Mi tablero', href: '#/tablero' }, { label: 'Métricas' }]);
    expect(crumb.element.tagName).toBe('NAV');
    expect(crumb.element.getAttribute('aria-label')).toBe('Ruta');
    const items = Array.from(crumb.element.querySelectorAll('ol > li'));
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Inicio', 'Mi tablero', 'Métricas']);
    expect(items[0]?.querySelector('a')?.getAttribute('href')).toBe('#/');
    expect(items[1]?.querySelector('a')?.getAttribute('href')).toBe('#/tablero');
    expect(items[2]?.querySelector('a')).toBeNull();
    expect(items[2]?.getAttribute('aria-current')).toBe('page');
    expect(items.slice(0, 2).every((item) => !item.hasAttribute('aria-current'))).toBe(true);
  });

  it('is a single current item on the dashboard', () => {
    const crumb = Breadcrumb();
    crumb.sync([{ label: 'Inicio' }]);
    const items = crumb.element.querySelectorAll('li');
    expect(items).toHaveLength(1);
    expect(items[0]?.getAttribute('aria-current')).toBe('page');
  });

  it('escapes board names', () => {
    const crumb = Breadcrumb();
    crumb.sync([{ label: '<b>x</b>', href: '#/tablero' }, { label: 'Lista' }]);
    expect(crumb.element.querySelector('b')).toBeNull();
    expect(crumb.element.textContent).toContain('<b>x</b>');
  });
});
