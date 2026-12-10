import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/app/App.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';
import { createTestStore } from '../../support/store.ts';

function mount(hash: string) {
  window.location.hash = hash;
  const created = createTestStore([{ title: 'Alfa' }]);
  const app = App(created.store);
  document.body.replaceChildren(app);
  return { ...created, app };
}

const crumbs = (app: HTMLElement) =>
  Array.from(app.querySelectorAll('nav[aria-label="Ruta"] li')).map((item) => item.textContent?.trim());

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App navigation chrome', () => {
  it('shows only "Inicio" in the breadcrumb on the dashboard', () => {
    const { app } = mount('#/');
    expect(crumbs(app)).toEqual(['Inicio']);
    expect(app.querySelector('nav[aria-label="Ruta"] li')?.getAttribute('aria-current')).toBe('page');
  });

  it.each(['#/tablero', '#/lista', '#/calendario', '#/metricas'])(
    'shows no breadcrumb on %s: the "Volver al inicio" link is the only top bar item',
    (hash) => {
      const { app } = mount(hash);
      expect(app.querySelector('nav[aria-label="Ruta"]')).toBeNull();
      const topbar = app.querySelector('.app-topbar');
      expect(topbar?.children).toHaveLength(1);
      expect(topbar?.firstElementChild?.getAttribute('aria-label')).toBe('Volver al inicio');
    },
  );

  it('renders the sidebar with Inicio and the boards on the dashboard only', () => {
    const { app } = mount('#/');
    const nav = app.querySelector('nav[aria-label="Navegación principal"]');
    expect(nav?.querySelector('a[href="#/"]')?.textContent).toBe('Inicio');
    expect(nav?.querySelector('a[data-board-id][aria-current="true"]')?.textContent).toBe('Test board');
    expect(nav?.querySelector('a[href="#/calendario"]')).toBeNull();
    expect(app.querySelector('.app-back')).toBeNull();
  });

  it.each(['#/tablero', '#/lista', '#/calendario', '#/metricas'])(
    'has no sidebar or toggle on %s, only a "Volver al inicio" link to the dashboard',
    (hash) => {
      const { app } = mount(hash);
      expect(app.querySelector('nav[aria-label="Navegación principal"]')).toBeNull();
      expect(app.querySelector('.sidebar-shell')).toBeNull();
      expect(app.querySelector('.sidebar-toggle')).toBeNull();
      const back = app.querySelector<HTMLAnchorElement>('.app-topbar a[aria-label="Volver al inicio"]');
      expect(back?.getAttribute('href')).toBe('#/');
      expect(app.querySelector('.app-topbar')?.firstElementChild).toBe(back);
    },
  );

  it('removes the sidebar when leaving home and restores it when coming back', () => {
    const { app } = mount('#/');
    const go = (hash: string) => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    expect(app.querySelector('.sidebar-toggle')).not.toBeNull();
    go('#/lista');
    expect(app.querySelector('.sidebar-shell')).toBeNull();
    expect(app.querySelector('.sidebar-toggle')).toBeNull();
    go('#/');
    expect(app.querySelector('.sidebar-shell')).not.toBeNull();
    expect(app.querySelector('.sidebar-toggle')).not.toBeNull();
    expect(app.querySelector('.app-back')).toBeNull();
  });

  it('switches board from the sidebar and lands on the board view', () => {
    const { app, store } = mount('#/');
    const first = store.getBoards()[0]?.id ?? '';
    store.createBoard('Segundo');
    app.querySelector<HTMLElement>(`nav a[data-board-id="${first}"]`)?.click();
    expect(store.getActiveBoardId()).toBe(first);
    expect(window.location.hash).toBe('#/tablero');
  });

  it('opens the new board modal from the sidebar', () => {
    const { app } = mount('#/');
    const button = Array.from(app.querySelectorAll<HTMLButtonElement>('.sidebar button')).find(
      (candidate) => candidate.textContent === 'Nuevo tablero',
    );
    button?.click();
    expect(app.querySelector<HTMLDialogElement>('#new-board-dialog-title')?.closest('dialog')?.open).toBe(true);
  });

  it('has a toggle in the top bar that collapses the sidebar', () => {
    const { app } = mount('#/');
    const toggle = app.querySelector<HTMLButtonElement>('.app-topbar .sidebar-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    toggle?.click();
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(app.querySelector<HTMLElement>('.sidebar-shell')?.hidden).toBe(true);
  });

  it('opens a due card from the dashboard: board view plus its detail', () => {
    window.location.hash = '#/';
    const created = createTestStore([{ title: 'Atrasada', dueDate: '2026-03-01' }]);
    const app = App(created.store);
    document.body.replaceChildren(app);
    app.querySelector<HTMLAnchorElement>('#home-overdue a[data-action="open-card"]')?.click();
    expect(window.location.hash).toBe('#/tablero');
    const detail = app.querySelector<HTMLDialogElement>('dialog.task-detail');
    expect(detail?.open).toBe(true);
    expect(detail?.textContent).toContain('Atrasada');
  });
});
