import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/app/App.ts';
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

beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App routing', () => {
  it('redirects the bare url to the stored view', () => {
    const { app } = mount('');
    expect(window.location.hash).toBe('#/tablero');
    expect(app.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('board');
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
