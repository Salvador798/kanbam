import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../src/app/App.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';
import { createTestStore } from '../../support/store.ts';

function mount(hash: string, options: Parameters<typeof App>[1] = {}) {
  window.location.hash = hash;
  const created = createTestStore([{ title: 'Alfa' }]);
  const app = App(created.store, options);
  document.body.replaceChildren(app);
  return { ...created, app };
}

const menuItem = (app: HTMLElement, action: string) =>
  app.querySelector<HTMLButtonElement>(`.menu-panel [data-action="${action}"]`);

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App frame', () => {
  it.each(['#/tablero', '#/lista', '#/calendario', '#/metricas'])(
    'is only the board on %s: no sidebar, breadcrumb, back link, account bar or banner',
    (hash) => {
      const { app } = mount(hash);
      expect(app.querySelector('.app-shell > .toolbar')).not.toBeNull();
      for (const selector of [
        'nav:not([aria-label="Columnas"])',
        '.sidebar',
        '.sidebar-toggle',
        '.app-topbar',
        '.app-back',
        '.app-account',
        '.account-menu',
        '.demo-banner',
        '[data-action="sign-out"]',
      ]) {
        expect(app.querySelector(selector), selector).toBeNull();
      }
    },
  );

  it('creates boards from the board switcher', () => {
    const { app, store } = mount('#/tablero');
    const input = app.querySelector<HTMLInputElement>('[data-role="new-board-name"]');
    if (input) input.value = 'Segundo';
    app.querySelector('form[data-action="create-board"]')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(store.getBoards().map((board) => board.name)).toContain('Segundo');
  });
});

describe('App reset data action', () => {
  it('is in the "⋯" menu and asks for confirmation before resetting', () => {
    const onResetData = vi.fn(() => Promise.resolve());
    const { app } = mount('#/tablero', { onResetData });
    const item = menuItem(app, 'reset-data');
    expect(item?.textContent).toBe('Restablecer datos de ejemplo');
    item?.click();
    expect(onResetData).not.toHaveBeenCalled();
    const dialog = app.querySelector<HTMLDialogElement>('.confirm-dialog');
    expect(dialog?.open).toBe(true);
    dialog?.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();
    expect(onResetData).not.toHaveBeenCalled();
    item?.click();
    app.querySelector<HTMLButtonElement>('.confirm-dialog [data-action="confirm"]')?.click();
    expect(onResetData).toHaveBeenCalledTimes(1);
  });

  it('is left out of the menu when the app has no way to reset', () => {
    const { app } = mount('#/tablero');
    expect(menuItem(app, 'reset-data')).toBeNull();
  });
});
