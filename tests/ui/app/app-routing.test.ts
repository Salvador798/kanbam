import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/app/App.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';
import { createTestStore } from '../../support/store.ts';

const SEED = [{ title: 'Alfa' }, { title: 'Beta', columnId: 'done' }];

function mount(hash: string) {
  window.location.hash = hash;
  const created = createTestStore(SEED);
  const app = App(created.store);
  document.body.replaceChildren(app);
  return { ...created, app };
}

const radio = (app: HTMLElement, name: string) =>
  Array.from(app.querySelectorAll<HTMLButtonElement>('.view-option')).find((b) => b.textContent === name);

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App routing', () => {
  it('shows the home dashboard on the bare url, without redirecting', () => {
    const { app } = mount('');
    expect(window.location.hash).toBe('');
    expect(app.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('home');
    expect(app.querySelector('.home h1')?.textContent).toBe('Inicio');
    expect(app.querySelector('.board-card')).not.toBeNull();
  });

  it('shows the home dashboard on #/ and hides the board toolbar there', () => {
    const { app } = mount('#/');
    expect(app.querySelector('.home')).not.toBeNull();
    expect(app.querySelector<HTMLElement>('.toolbar')?.hidden).toBe(true);
    window.location.hash = '#/tablero';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.querySelector<HTMLElement>('.toolbar')?.hidden).toBe(false);
  });

  it('keeps the dashboard when the store changes the active view while on it', () => {
    const { app, store } = mount('#/');
    store.setActiveView('list');
    expect(window.location.hash).toBe('#/');
    expect(app.querySelector('.home')).not.toBeNull();
  });

  it('opens a board from the dashboard on the board view', () => {
    const { app, store } = mount('#/');
    store.createBoard('Segundo');
    const first = store.getBoards()[0]?.id ?? '';
    app.querySelector<HTMLElement>(`.home a[data-board-id="${first}"]`)?.click();
    expect(store.getActiveBoardId()).toBe(first);
    expect(window.location.hash).toBe('#/tablero');
    expect(app.querySelector('.board')).not.toBeNull();
  });

  it('creates a board from the dashboard modal and lands on it', () => {
    const { app, store } = mount('#/');
    const open = Array.from(app.querySelectorAll<HTMLButtonElement>('.home button')).find(
      (button) => button.textContent === 'Nuevo tablero',
    );
    open?.click();
    const dialog = app.querySelector<HTMLDialogElement>('#new-board-dialog-title')?.closest('dialog');
    expect(dialog?.open).toBe(true);
    const input = dialog?.querySelector<HTMLInputElement>('input[type="text"]');
    if (input) input.value = 'Nuevo de prueba';
    dialog?.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(store.getBoards().map((board) => board.name)).toContain('Nuevo de prueba');
    expect(store.getBoards().find((board) => board.id === store.getActiveBoardId())?.name).toBe('Nuevo de prueba');
    expect(window.location.hash).toBe('#/tablero');
    expect(dialog?.open).toBe(false);
  });

  it('opens a deep link and syncs the store', () => {
    const { app, store } = mount('#/metricas');
    expect(store.getActiveView()).toBe('metrics');
    expect(app.querySelector('.metrics-view')).not.toBeNull();
    expect(radio(app, 'Métricas')?.getAttribute('aria-checked')).toBe('true');
  });

  it('switches view through the view switcher by navigating', () => {
    const { app, store } = mount('#/tablero');
    radio(app, 'Lista')?.click();
    expect(window.location.hash).toBe('#/lista');
    expect(store.getActiveView()).toBe('list');
    expect(app.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('list');
  });

  it('follows the back button', async () => {
    const { app, store } = mount('#/tablero');
    radio(app, 'Calendario')?.click();
    expect(store.getActiveView()).toBe('calendar');
    window.history.back();
    await new Promise<void>((resolve) => {
      const done = () => (store.getActiveView() === 'board' ? resolve() : setTimeout(done, 10));
      done();
    });
    expect(window.location.hash).toBe('#/tablero');
    expect(app.querySelector('.board')).not.toBeNull();
  });

  it('shows the not-found page with a link back', () => {
    const { app } = mount('#/nada');
    const link = app.querySelector<HTMLAnchorElement>('.not-found a');
    expect(link?.getAttribute('href')).toBe('#/tablero');
    expect(app.querySelector('.not-found h2')?.textContent).toBe('Página no encontrada');
    const options = Array.from(app.querySelectorAll<HTMLButtonElement>('.view-option'));
    expect(options).toHaveLength(4);
    expect(options.every((option) => option.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  it('follows view changes made through the store (saved view, board switch)', () => {
    const { app, store } = mount('#/tablero');
    store.setActiveView('list');
    expect(window.location.hash).toBe('#/lista');
    expect(app.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('list');
  });
});
