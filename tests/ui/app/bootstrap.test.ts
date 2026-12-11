import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootstrap } from '../../../src/app/bootstrap.ts';
import type { Bootstrap } from '../../../src/app/bootstrap.ts';
import type { CardShape } from '../../../src/lib/board-shape.ts';
import { NEWCOMER, RETURNING, createFakeAuth } from '../../support/fake-auth.ts';
import { createTestStore } from '../../support/store.ts';
import type { TestStore } from '../../support/store.ts';

const card: CardShape = { lines: 1, size: 'short', labels: 0, due: false, subtasks: false, description: false, blocked: false };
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

// like Supabase: a successful sign-in notifies the session listeners
const demoAuth = () => {
  const auth = createFakeAuth();
  const original = auth.signInAnonymously;
  auth.signInAnonymously = async () => {
    const result = await original();
    if (result.ok) auth.emit(result.value);
    return result;
  };
  return auth;
};
const open = (): Promise<TestStore['store']> => Promise.resolve(createTestStore([{ title: 'Alfa' }]).store);


describe('bootstrap', () => {
  it('shows the configuration error screen when Supabase is not configured', () => {
    running = bootstrap({ root, auth: null, openWorkspace: () => Promise.reject(new Error('unused')) });
    expect(root.textContent).toContain('Falta la configuración de Supabase');
    expect(root.querySelector('form')).toBeNull();
  });

  it('applies the saved theme before the first screen renders', async () => {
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
      openWorkspace: open,
    });
    expect(themeAtFirstRender).toBe('dark');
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

  it('signs in anonymously without a session and lands on the board, with a board skeleton meanwhile', async () => {
    const auth = demoAuth();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    running = bootstrap({ root, auth, openWorkspace: async () => (await gate, await open()) });
    expect(root.querySelector('.skeleton-board[aria-busy="true"]')).not.toBeNull();
    expect(root.querySelector('.app-shell > .toolbar[inert]')).not.toBeNull();
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously']);
    expect(root.querySelector('.skeleton-board')).not.toBeNull();
    release();
    await tick();
    expect(window.location.hash).toBe('#/tablero');
    expect(root.querySelector('[aria-busy="true"]')).toBeNull();
    expect(root.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('board');
    expect(root.querySelector('form input[type="password"]')).toBeNull();
  });

  it.each([
    ['#/lista', '.skeleton-list', 'list'],
    ['#/calendario', '.skeleton-calendar', 'calendar'],
    ['#/metricas', '.skeleton-metrics', 'metrics'],
    ['#/tablero', '.skeleton-board', 'board'],
    ['', '.skeleton-board', 'board'],
    ['#/desconocida', '.skeleton-board', 'board'],
  ])('on a cold load of %j shows only the %s skeleton, with its tab checked', (hash, selector, view) => {
    window.location.hash = hash;
    running = bootstrap({ root, auth: demoAuth(), openWorkspace: () => new Promise(() => undefined) });
    expect(root.querySelectorAll('.skeleton-region')).toHaveLength(1);
    expect(root.querySelector(`.app-page > ${selector}[aria-busy="true"]`)).not.toBeNull();
    expect(root.querySelector('.view-option[aria-checked="true"]')?.getAttribute('data-view')).toBe(view);
  });

  it('draws the skeleton from the saved board shape', () => {
    const auth = demoAuth();
    running = bootstrap({
      root,
      auth,
      boardShapes: {
        load: () => ({
          columns: [
            { title: 'Pendiente', cards: [card, card, card] },
            { title: 'Hecho', cards: [] },
          ],
        }),
        save: () => undefined,
      },
      openWorkspace: () => new Promise(() => undefined),
    });
    const lanes = Array.from(root.querySelectorAll('.skeleton-board .column'));
    expect(lanes.map((lane) => lane.querySelectorAll('.task-card').length)).toEqual([3, 0]);
    expect(lanes.map((lane) => lane.querySelector('.column-title')?.textContent)).toEqual(['Pendiente', 'Hecho']);
  });

  it('saves the board shape after the board renders', async () => {
    const saved: unknown[] = [];
    running = bootstrap({
      root,
      auth: demoAuth(),
      boardShapes: { load: () => null, save: (shape) => void saved.push(shape) },
      openWorkspace: open,
    });
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(saved.length).toBeGreaterThan(0);
    const last = saved.at(-1) as { columns: { cards: unknown[] }[] };
    expect(last.columns.reduce((sum, column) => sum + column.cards.length, 0)).toBe(1);
  });

  it('reuses an existing session instead of signing in again', async () => {
    const auth = demoAuth();
    auth.next.session = { ok: true, value: RETURNING };
    const opened: string[] = [];
    running = bootstrap({
      root,
      auth,
      openWorkspace: (user) => {
        opened.push(user.id);
        return open();
      },
    });
    await tick();
    expect(auth.calls).toEqual([]);
    expect(opened).toEqual([RETURNING.id]);
    expect(window.location.hash).toBe('#/tablero');
  });

  it('keeps a deep link', async () => {
    const auth = demoAuth();
    window.location.hash = '#/lista';
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    expect(window.location.hash).toBe('#/lista');
    expect(root.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('list');
  });

  it.each(['', '#/', '#/login', '#/nada'])('sends %j to the board', async (hash) => {
    const auth = demoAuth();
    window.location.hash = hash;
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    expect(window.location.hash).toBe('#/tablero');
    expect(root.querySelector('[data-slot="board"]')?.getAttribute('data-view')).toBe('board');
  });

  it('shows an accessible error with a retry button when the anonymous sign-in fails, and never retries by itself', async () => {
    const auth = createFakeAuth();
    auth.next.anonymous = { ok: false, error: { message: 'desactivado' } };
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously']);
    const page = root.querySelector('[role="alert"]');
    expect(page?.querySelector('h1')?.textContent).toBe('No se pudo abrir el tablero');
    expect(page?.querySelector('p')?.textContent).toBe(
      'No hay conexión con el servidor o el acceso de invitados está desactivado.',
    );
    expect(root.querySelector('input')).toBeNull();
    expect(root.querySelector('[data-slot="board"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Reintentar');
  });

  it('retries the anonymous sign-in only when asked', async () => {
    const auth = createFakeAuth();
    auth.next.anonymous = { ok: false, error: { message: 'sin conexión' } };
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    const retry = () =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reintentar')?.click();
    retry();
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously', 'signInAnonymously']);
    expect(root.textContent).toContain('No se pudo abrir el tablero');
    auth.next.anonymous = { ok: true, value: NEWCOMER };
    retry();
    await tick();
    expect(auth.calls).toHaveLength(3);
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
    expect(root.textContent).not.toContain('No se pudo abrir el tablero');
  });

  it('still tries to open an anonymous session when the stored session cannot be read', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: false, error: { message: 'sin conexión' } };
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously']);
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
  });

  it('opens a new anonymous session once when the session ends by itself', async () => {
    const auth = demoAuth();
    auth.next.session = { ok: true, value: RETURNING };
    running = bootstrap({ root, auth, openWorkspace: open });
    await tick();
    auth.emit(null);
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously']);
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
  });

  it('offers retry and a fresh start when the workspace fails to load', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: RETURNING };
    let attempts = 0;
    running = bootstrap({
      root,
      auth,
      openWorkspace: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error('Sin conexión.')) : open();
      },
    });
    await tick();
    expect(root.textContent).toContain('Sin conexión.');
    expect(root.querySelector('[data-action="restart"]')?.textContent).toBe('Empezar de nuevo');
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reintentar')?.click();
    await tick();
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
  });

  it('"Empezar de nuevo" signs out and opens a new anonymous workspace', async () => {
    const auth = demoAuth();
    auth.next.session = { ok: true, value: RETURNING };
    let attempts = 0;
    running = bootstrap({
      root,
      auth,
      openWorkspace: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error('Datos dañados.')) : open();
      },
    });
    await tick();
    root.querySelector<HTMLButtonElement>('[data-action="restart"]')?.click();
    await tick();
    await tick();
    expect(auth.calls).toEqual(['signOut', 'signInAnonymously']);
    expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
  });

  describe('"Restablecer datos de ejemplo"', () => {
    const reset = async () => {
      root.querySelector<HTMLButtonElement>('.menu-panel [data-action="reset-data"]')?.click();
      root.querySelector<HTMLButtonElement>('.confirm-dialog [data-action="confirm"]')?.click();
      for (let i = 0; i < 4; i += 1) await tick();
    };

    it('signs out and starts a fresh anonymous session after confirming', async () => {
      const auth = demoAuth();
      const opened: string[] = [];
      let n = 0;
      const base = auth.signInAnonymously;
      auth.signInAnonymously = () => {
        n += 1;
        auth.next.anonymous = { ok: true, value: { id: `anon${n}` } };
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
      await reset();
      expect(auth.calls).toEqual(['signOut', 'signInAnonymously']);
      expect(opened).toEqual(['anon1', 'anon2']);
      expect(root.querySelector('[data-slot="board"]')).not.toBeNull();
    });

    it('shows the retryable error when the new session cannot be opened', async () => {
      const auth = demoAuth();
      running = bootstrap({ root, auth, openWorkspace: open });
      await tick();
      auth.next.anonymous = { ok: false, error: { message: 'sin conexión' } };
      await reset();
      expect(root.textContent).toContain('No se pudo abrir el tablero');
      expect(root.querySelector('[data-slot="board"]')).toBeNull();
    });
  });

  it('stops everything after dispose', async () => {
    const auth = demoAuth();
    running = bootstrap({ root, auth, openWorkspace: open });
    running.dispose();
    running = null;
    await tick();
    expect(root.childElementCount).toBe(0);
    auth.emit(null);
    await tick();
    expect(root.childElementCount).toBe(0);
  });
});
