import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrap } from '../../../src/app/bootstrap.ts';
import type { Bootstrap } from '../../../src/app/bootstrap.ts';
import { ALICE, GUEST, createFakeAuth } from '../../support/fake-auth.ts';
import { createTestStore } from '../../support/store.ts';
import type { TestStore } from '../../support/store.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let running: Bootstrap | null = null;
let root: HTMLDivElement;

beforeEach(() => {
  delete document.documentElement.dataset.theme;
  root = document.createElement('div');
  document.body.replaceChildren(root);
  window.location.hash = '';
});
afterEach(() => {
  running?.dispose();
  running = null;
  document.body.replaceChildren();
  window.location.hash = '';
});

const visibleText = (el: HTMLElement): string =>
  Array.from(el.querySelectorAll('.visually-hidden')).reduce(
    (text, hidden) => text.replace(hidden.textContent ?? '', ''),
    el.textContent ?? '',
  ).trim();

describe('bootstrap', () => {
  it('shows the configuration error screen when Supabase is not configured', () => {
    running = bootstrap({ root, auth: null, openWorkspace: () => Promise.reject(new Error('unused')) });
    expect(root.textContent).toContain('Falta la configuración de Supabase');
    expect(root.querySelector('form')).toBeNull();
  });

  it('applies the saved theme before the login screen renders', async () => {
    const auth = createFakeAuth();
    let themeAtFirstRender: string | undefined;
    const originalReplace = root.replaceChildren.bind(root);
    root.replaceChildren = (...nodes: (Node | string)[]) => {
      themeAtFirstRender ??= document.documentElement.dataset.theme;
      originalReplace(...nodes);
    };
    running = bootstrap({
      root,
      auth,
      themes: { load: () => 'dark', save: () => undefined },
      openWorkspace: () => Promise.resolve(createTestStore().store),
    });
    expect(themeAtFirstRender).toBe('dark');
    await tick();
    expect(root.querySelector('#login-email')).not.toBeNull();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('applies the saved theme on the configuration error screen too', () => {
    running = bootstrap({
      root,
      auth: null,
      themes: { load: () => 'dark', save: () => undefined },
      openWorkspace: () => Promise.reject(new Error('unused')),
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('shows the login screen and redirects every route there when signed out', async () => {
    const auth = createFakeAuth();
    window.location.hash = '#/metricas';
    running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(createTestStore().store) });
    expect(root.querySelector('.skeleton-login[aria-busy="true"]')).not.toBeNull();
    expect(visibleText(root)).toBe('');
    await tick();
    expect(window.location.hash).toBe('#/login');
    expect(root.querySelector('#login-email')).not.toBeNull();
    expect(root.querySelector('[data-slot="board"]')).toBeNull();
    window.location.hash = '#/tablero';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('#/login');
  });

  it('opens the workspace after signing in and returns to the requested url', async () => {
    const auth = createFakeAuth();
    const opened: string[] = [];
    window.location.hash = '#/lista';
    running = bootstrap({
      root,
      auth,
      openWorkspace: (user) => {
        opened.push(user.id);
        return Promise.resolve(createTestStore([{ title: 'Alfa' }]).store);
      },
    });
    await tick();
    auth.emit(ALICE);
    await tick();
    expect(opened).toEqual([ALICE.id]);
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
    expect(window.location.hash).toBe('#/lista');
    expect(root.querySelector('.account-email')?.textContent).toBe(ALICE.email);
  });

  it('lands on the dashboard after a plain sign-in', async () => {
    const auth = createFakeAuth();
    running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(createTestStore().store) });
    await tick();
    expect(window.location.hash).toBe('#/login');
    auth.emit(ALICE);
    await tick();
    expect(window.location.hash).toBe('#/');
    expect(root.querySelector('.home')).not.toBeNull();
  });

  it('keeps a deep link when reloading while already signed in', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    window.location.hash = '#/lista';
    running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(createTestStore().store) });
    await tick();
    expect(window.location.hash).toBe('#/lista');
    expect(root.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('list');
  });

  it('sends a signed-in user visiting #/login to the dashboard', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    window.location.hash = '#/login';
    running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(createTestStore().store) });
    await tick();
    expect(window.location.hash).toBe('#/');
    expect(root.querySelector('.home')).not.toBeNull();
  });

  it('flushes the store, tears the app down and shows login on sign-out', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(createTestStore().store) });
    await tick();
    root.querySelector<HTMLButtonElement>('[data-action="sign-out"]')?.click();
    await tick();
    await tick();
    expect(auth.calls).toContain('signOut');
    expect(root.querySelector('[data-slot="board"]')).toBeNull();
    expect(root.querySelector('#login-email')).not.toBeNull();
    expect(window.location.hash).toBe('#/login');
  });

  it('offers retry and sign-out when the workspace fails to load', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    let attempts = 0;
    running = bootstrap({
      root,
      auth,
      openWorkspace: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error('Sin conexión.')) : Promise.resolve(createTestStore().store);
      },
    });
    await tick();
    expect(root.textContent).toContain('Sin conexión.');
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reintentar')?.click();
    await tick();
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
  });

  describe('sign-out and session loss', () => {
    async function signedIn(created: TestStore = createTestStore([{ title: 'Alfa' }])) {
      const auth = createFakeAuth();
      auth.next.session = { ok: true, value: ALICE };
      running = bootstrap({ root, auth, openWorkspace: () => Promise.resolve(created.store) });
      await tick();
      return { auth, ...created };
    }
    const signOutButton = () => root.querySelector<HTMLButtonElement>('[data-action="sign-out"]');
    const settle = async () => {
      for (let i = 0; i < 4; i += 1) await tick();
    };

    it('asks for confirmation when changes could not be saved, and only signs out on confirm', async () => {
      const { auth, store, repository } = await signedIn();
      repository.failNext({ code: 'UNAVAILABLE', message: 'offline' });
      repository.failNext({ code: 'UNAVAILABLE', message: 'offline' });
      store.addTask({ title: 'Nueva' });
      repository.failNext({ code: 'UNAVAILABLE', message: 'offline' });
      signOutButton()?.click();
      await settle();
      const dialog = root.querySelector<HTMLDialogElement>('.confirm-dialog');
      expect(dialog?.textContent).toContain('cambios sin guardar');
      expect(auth.calls).not.toContain('signOut');
      dialog?.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.click();
      await settle();
      expect(auth.calls).not.toContain('signOut');
      expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
      signOutButton()?.click();
      await settle();
      root.querySelector<HTMLDialogElement>('.confirm-dialog')?.querySelector<HTMLButtonElement>('[data-action="confirm"]')?.click();
      await settle();
      expect(auth.calls).toContain('signOut');
      expect(root.querySelector('#login-email')).not.toBeNull();
    });

    it('signs out without asking when everything is saved', async () => {
      const { auth } = await signedIn();
      signOutButton()?.click();
      await settle();
      expect(auth.calls).toContain('signOut');
      expect(root.querySelector('.confirm-dialog[open]')).toBeNull();
    });

    it('shows a toast when sign-out fails and keeps the app', async () => {
      const { auth } = await signedIn();
      auth.next.signOut = { ok: false, error: { message: 'No se pudo conectar.' } };
      signOutButton()?.click();
      await settle();
      expect(root.querySelector('.toast-region')?.textContent).toContain('No se pudo conectar.');
      expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
    });

    it('warns that unsaved changes were lost when the session ends by itself', async () => {
      const { auth, store, repository } = await signedIn();
      repository.failNext({ code: 'UNAVAILABLE', message: 'offline' });
      store.addTask({ title: 'Nueva' });
      await settle();
      auth.emit(null);
      await settle();
      expect(root.querySelector('#login-email')).not.toBeNull();
      expect(root.textContent).toContain('algunos cambios no se pudieron guardar');
    });

    it('does not warn when the session ends with everything saved', async () => {
      const { auth } = await signedIn();
      auth.emit(null);
      await settle();
      expect(root.textContent).not.toContain('no se pudieron guardar');
    });

    it('updates the header email on USER_UPDATED', async () => {
      const { auth } = await signedIn();
      auth.emit({ ...ALICE, email: 'new@example.com' });
      await settle();
      expect(root.querySelector('.account-email')?.textContent).toBe('new@example.com');
    });

    it('forgets the remembered url after an intentional sign-out', async () => {
      window.location.hash = '#/metricas';
      const { auth } = await signedIn();
      signOutButton()?.click();
      await settle();
      auth.emit(ALICE);
      await settle();
      expect(window.location.hash).not.toBe('#/metricas');
    });
  });

  it('shows a dashboard skeleton on the home route and a board skeleton on view routes, without visible text', async () => {
    for (const [hash, shape] of [['#/', '.skeleton-dashboard'], ['#/lista', '.skeleton-board']] as const) {
      const auth = createFakeAuth();
      auth.next.session = { ok: true, value: ALICE };
      window.location.hash = hash;
      let release: (store: TestStore['store']) => void = () => undefined;
      const pending = new Promise<TestStore['store']>((resolve) => (release = resolve));
      running = bootstrap({ root, auth, openWorkspace: () => pending });
      await tick();
      const region = root.querySelector(shape);
      expect(region?.getAttribute('aria-busy')).toBe('true');
      expect(root.querySelector('.skeleton-dashboard, .skeleton-board')).toBe(region);
      expect(visibleText(root)).toBe('');
      expect(root.querySelectorAll('.skeleton[aria-hidden="true"]').length).toBeGreaterThan(0);
      release(createTestStore().store);
      await tick();
      expect(root.querySelector('[aria-busy="true"]')).toBeNull();
      expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
      running.dispose();
      running = null;
    }
  });

  describe('home skeleton sidebar', () => {
    const sidebarSkeleton = async (collapsed: boolean, width: number, hash = '#/') => {
      const auth = createFakeAuth();
      auth.next.session = { ok: true, value: ALICE };
      window.location.hash = hash;
      const previous = window.innerWidth;
      window.innerWidth = width;
      const pending = new Promise<TestStore['store']>(() => undefined);
      const sidebar = { loadCollapsed: () => collapsed, saveCollapsed: () => undefined };
      running = bootstrap({ root, auth, openWorkspace: () => pending, sidebar });
      await tick();
      window.innerWidth = previous;
      return root.querySelector('.skeleton-sidebar') !== null;
    };

    it('draws the placeholder when the sidebar is expanded on a wide viewport', async () => {
      expect(await sidebarSkeleton(false, 1280)).toBe(true);
    });

    it('omits it when the persisted state is collapsed', async () => {
      expect(await sidebarSkeleton(true, 1280)).toBe(false);
    });

    it('omits it on narrow viewports', async () => {
      expect(await sidebarSkeleton(false, 600)).toBe(false);
    });

    it('omits it outside the dashboard', async () => {
      expect(await sidebarSkeleton(false, 1280, '#/lista')).toBe(false);
    });
  });

  describe('portfolio demo', () => {
    const demoAuth = () => {
      const auth = createFakeAuth();
      auth.next.anonymous = { ok: true, value: GUEST };
      // like Supabase: a successful sign-in notifies the session listeners
      const original = auth.signInAnonymously;
      auth.signInAnonymously = async () => {
        const result = await original();
        if (result.ok) auth.emit(result.value);
        return result;
      };
      return auth;
    };
    const open = () => Promise.resolve(createTestStore([{ title: 'Alfa' }]).store);

    it('signs in anonymously without a session and lands on the board with a board skeleton meanwhile', async () => {
      const auth = demoAuth();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      running = bootstrap({ root, auth, openWorkspace: async () => (await gate, (await open())) });
      await tick();
      expect(auth.calls).toEqual(['signInAnonymously']);
      expect(root.querySelector('.skeleton-board')).not.toBeNull();
      expect(visibleText(root)).toBe('');
      release();
      await tick();
      expect(window.location.hash).toBe('#/tablero');
      expect(root.querySelector('#login-email')).toBeNull();
      expect(root.querySelector('.home')).toBeNull();
      expect(root.querySelector('.account-email')?.textContent).toBe('Modo demo');
      expect(root.querySelector('.demo-banner')).not.toBeNull();
      expect(root.querySelector('.app-back')).toBeNull();
      expect(root.querySelector('nav[aria-label="Navegación principal"]')).toBeNull();
    });

    it('keeps a deep link for the demo user', async () => {
      const auth = demoAuth();
      window.location.hash = '#/lista';
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      expect(window.location.hash).toBe('#/lista');
      expect(root.querySelector('.demo-banner')).not.toBeNull();
    });

    it('reuses an existing anonymous session instead of signing in again', async () => {
      const auth = demoAuth();
      auth.next.session = { ok: true, value: GUEST };
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      expect(auth.calls).toEqual([]);
      expect(window.location.hash).toBe('#/tablero');
      expect(root.querySelector('.demo-banner')).not.toBeNull();
    });

    it('sends #/ and #/login to the board for a demo user', async () => {
      const auth = demoAuth();
      auth.next.session = { ok: true, value: GUEST };
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(window.location.hash).toBe('#/tablero');
      window.location.hash = '#/login';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(window.location.hash).toBe('#/tablero');
    });

    it('falls back to the login with a notice when the anonymous sign-in fails', async () => {
      const auth = createFakeAuth();
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      expect(auth.calls).toEqual(['signInAnonymously']);
      expect(window.location.hash).toBe('#/login');
      expect(root.querySelector('#login-email')).not.toBeNull();
      expect(root.querySelector('#login-notice')?.textContent).toContain('La demo no está disponible ahora');
    });

    it('does not start the demo on an explicit login url, and "Ver la demo" starts it', async () => {
      const auth = demoAuth();
      window.location.hash = '#/login';
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      expect(auth.calls).toEqual([]);
      expect(root.querySelector('#login-email')).not.toBeNull();
      root.querySelector<HTMLButtonElement>('[data-action="start-demo"]')?.click();
      await tick();
      expect(auth.calls).toEqual(['signInAnonymously']);
      expect(window.location.hash).toBe('#/tablero');
      expect(root.querySelector('.demo-banner')).not.toBeNull();
    });

    it('does not start the demo when a real session expires', async () => {
      const auth = demoAuth();
      auth.next.session = { ok: true, value: ALICE };
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      auth.emit(null);
      await tick();
      expect(auth.calls).toEqual([]);
      expect(root.querySelector('#login-email')).not.toBeNull();
    });

    it('"Iniciar sesión" in the banner signs the demo user out and shows the login', async () => {
      const auth = demoAuth();
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      auth.calls.length = 0;
      root.querySelector<HTMLButtonElement>('[data-action="demo-sign-in"]')?.click();
      auth.emit(null);
      await tick();
      expect(auth.calls).toEqual(['signOut']);
      expect(root.querySelector('#login-email')).not.toBeNull();
      expect(window.location.hash).toBe('#/login');
      expect(root.querySelector('.demo-banner')).toBeNull();
    });

    it('"Reiniciar demo" signs out and starts a fresh anonymous session after confirming', async () => {
      const auth = demoAuth();
      const opened: string[] = [];
      let n = 0;
      const base = auth.signInAnonymously;
      auth.signInAnonymously = async () => {
        n += 1;
        auth.next.anonymous = { ok: true, value: { ...GUEST, id: `anon${n}` } };
        return base();
      };
      const originalSignOut = auth.signOut;
      auth.signOut = async () => {
        const result = await originalSignOut();
        auth.emit(null);
        return result;
      };
      running = bootstrap({
        root,
        auth,
        openWorkspace: (user) => {
          opened.push(user.id);
          return open();
        },
      });
      await tick();
      auth.calls.length = 0;
      root.querySelector<HTMLButtonElement>('[data-action="demo-restart"]')?.click();
      root.querySelector<HTMLButtonElement>('.confirm-dialog [data-action="confirm"]')?.click();
      await tick();
      expect(auth.calls).toEqual(['signOut', 'signInAnonymously']);
      expect(opened).toEqual(['anon1', 'anon2']);
      expect(root.querySelector('#login-email')).toBeNull();
      expect(root.querySelector('.demo-banner')).not.toBeNull();
    });
  });
});
