import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app/App.ts';
import type { AppHandle } from '../../../src/app/App.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';
import { createTestStore } from '../../support/store.ts';

let handle: AppHandle | null = null;

function mount(hash: string, demo = true) {
  window.location.hash = hash;
  window.sessionStorage.clear();
  const created = createTestStore([{ title: 'Alfa' }]);
  const signIn = vi.fn().mockResolvedValue(undefined);
  const restart = vi.fn().mockResolvedValue(undefined);
  const app = createApp(created.store, {
    account: {
      email: demo ? '' : 'alice@example.com',
      signOut: () => Promise.resolve({ error: null }),
      ...(demo ? { demo: { signIn, restart } } : {}),
    },
  });
  handle = app;
  document.body.replaceChildren(app.element);
  return { ...created, app: app.element, signIn, restart };
}

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  handle?.dispose();
  handle = null;
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App as a demo visitor', () => {
  it.each(['#/', '', '#/login'])('redirects %j to the board', (hash) => {
    const { app } = mount(hash);
    expect(window.location.hash).toBe('#/tablero');
    expect(app.querySelector('.home')).toBeNull();
    expect(app.querySelector('[data-view="board"]')).not.toBeNull();
  });

  it.each(['#/tablero', '#/lista', '#/calendario', '#/metricas'])('has no sidebar, back link or breadcrumb on %s', (hash) => {
    const { app } = mount(hash);
    expect(app.querySelector('nav[aria-label="Navegación principal"]')).toBeNull();
    expect(app.querySelector('.app-back')).toBeNull();
    expect(app.querySelector('nav[aria-label="Ruta"]')).toBeNull();
    expect(app.querySelector('.sidebar-toggle, [data-action="toggle-sidebar"]')).toBeNull();
  });

  it('shows "Modo demo" instead of an e-mail and the demo banner', () => {
    const { app } = mount('#/tablero');
    expect(app.querySelector('.account-email')?.textContent).toBe('Modo demo');
    expect(app.querySelector('.demo-banner')).not.toBeNull();
  });

  it('"Iniciar sesión" in the banner calls the sign-in action', () => {
    const { app, signIn } = mount('#/tablero');
    app.querySelector<HTMLButtonElement>('[data-action="demo-sign-in"]')?.click();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('"Reiniciar demo" asks for confirmation before restarting', () => {
    const { app, restart } = mount('#/tablero');
    app.querySelector<HTMLButtonElement>('[data-action="demo-restart"]')?.click();
    expect(restart).not.toHaveBeenCalled();
    const dialog = app.querySelector('.confirm-dialog[open]');
    expect(dialog).not.toBeNull();
    dialog?.querySelector<HTMLButtonElement>('[data-action="confirm"]')?.click();
    expect(restart).toHaveBeenCalledTimes(1);
  });
});

describe('App as a real user', () => {
  it('keeps the dashboard, sidebar and no demo banner', () => {
    const { app } = mount('#/', false);
    expect(window.location.hash).toBe('#/');
    expect(app.querySelector('.home')).not.toBeNull();
    expect(app.querySelector('nav[aria-label="Navegación principal"]')).not.toBeNull();
    expect(app.querySelector('.demo-banner')).toBeNull();
    expect(app.querySelector('.account-email')?.textContent).toBe('alice@example.com');
  });
});
