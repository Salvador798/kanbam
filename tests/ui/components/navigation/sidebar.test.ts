import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSidebar } from '../../../../src/components/navigation/Sidebar.ts';
import type { ResolvedRoute } from '../../../../src/app/router.ts';
import type { SidebarPersistence } from '../../../../src/services/ports.ts';
import { createTestStore } from '../../../support/store.ts';

beforeEach(() => document.body.replaceChildren());

function memoryPreference(collapsed = false): SidebarPersistence & { saved: boolean[] } {
  const saved: boolean[] = [];
  return {
    saved,
    loadCollapsed: () => collapsed,
    saveCollapsed: (value) => void saved.push(value),
  };
}

function mount(options: { route?: ResolvedRoute; collapsed?: boolean; narrow?: boolean } = {}) {
  const { store } = createTestStore();
  const onOpenBoard = vi.fn();
  const onNewBoard = vi.fn();
  const preference = memoryPreference(options.collapsed ?? false);
  const sidebar = createSidebar({
    store,
    preference,
    isNarrow: () => options.narrow ?? false,
    onOpenBoard,
    onNewBoard,
  });
  document.body.append(sidebar.toggle, sidebar.element);
  sidebar.sync(options.route ?? { kind: 'home' });
  const links = () =>
    Array.from(sidebar.element.querySelectorAll<HTMLAnchorElement>('a')).map((link) => link.textContent?.trim());
  return { store, sidebar, preference, onOpenBoard, onNewBoard, links };
}

describe('Sidebar navigation', () => {
  it('is a labelled navigation with Inicio and the boards', () => {
    const { sidebar, store, links } = mount();
    store.createBoard('Segundo');
    sidebar.sync({ kind: 'home' });
    expect(sidebar.element.querySelector('nav')?.getAttribute('aria-label')).toBe('Navegación principal');
    expect(links()).toEqual(['Inicio', 'Test board', 'Segundo']);
  });

  it('marks Inicio as the current page on the dashboard and shows no view links', () => {
    const { sidebar } = mount();
    expect(sidebar.element.querySelector('a[href="#/"]')?.getAttribute('aria-current')).toBe('page');
    expect(sidebar.element.querySelector('a[href="#/lista"]')).toBeNull();
  });

  it('highlights the active board with aria-current', () => {
    const { sidebar, store } = mount();
    store.createBoard('Segundo');
    sidebar.sync({ kind: 'home' });
    const current = sidebar.element.querySelectorAll('a[data-board-id][aria-current="true"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent?.trim()).toBe('Segundo');
  });

  it('opens a board without following the link', () => {
    const { sidebar, onOpenBoard, store } = mount();
    const link = sidebar.element.querySelector<HTMLAnchorElement>('a[data-board-id]');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link?.dispatchEvent(event);
    expect(onOpenBoard).toHaveBeenCalledWith(store.getActiveBoardId());
    expect(event.defaultPrevented).toBe(true);
  });

  it('lists Inicio and the boards, without a views section', () => {
    const { sidebar, links } = mount({ route: { kind: 'home' } });
    expect(links()).toEqual(['Inicio', 'Test board']);
    expect(sidebar.element.textContent).not.toContain('Vistas');
    expect(sidebar.element.querySelector('a[href="#/"]')?.getAttribute('aria-current')).toBe('page');
  });

  it('dismiss closes the off-canvas panel on narrow screens', () => {
    const { sidebar } = mount({ narrow: true });
    sidebar.toggle.click();
    expect(sidebar.element.hidden).toBe(false);
    sidebar.dismiss();
    expect(sidebar.element.hidden).toBe(true);
    expect(sidebar.toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('escapes board names', () => {
    const { sidebar, store } = mount();
    store.renameBoard(store.getActiveBoardId(), '<i>x</i>');
    sidebar.sync({ kind: 'home' });
    expect(sidebar.element.querySelector('i')).toBeNull();
    expect(sidebar.element.textContent).toContain('<i>x</i>');
  });

  it('offers a "Nuevo tablero" action', () => {
    const { sidebar, onNewBoard } = mount();
    const button = Array.from(sidebar.element.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nuevo tablero'),
    );
    button?.click();
    expect(onNewBoard).toHaveBeenCalledOnce();
  });
});

describe('Sidebar collapsing', () => {
  it('starts expanded and the toggle controls the panel', () => {
    const { sidebar } = mount();
    expect(sidebar.toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.toggle.getAttribute('aria-controls')).toBe(sidebar.element.id);
    expect(sidebar.element.hidden).toBe(false);
  });

  it('collapses on toggle and persists the choice', () => {
    const { sidebar, preference } = mount();
    sidebar.toggle.click();
    expect(sidebar.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.element.hidden).toBe(true);
    expect(preference.saved).toEqual([true]);
    sidebar.toggle.click();
    expect(sidebar.element.hidden).toBe(false);
    expect(preference.saved).toEqual([true, false]);
  });

  it('restores the persisted collapsed state', () => {
    const { sidebar } = mount({ collapsed: true });
    expect(sidebar.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.element.hidden).toBe(true);
  });

  it('starts closed on narrow screens regardless of the preference and does not persist there', () => {
    const { sidebar, preference } = mount({ narrow: true, collapsed: false });
    expect(sidebar.toggle.getAttribute('aria-expanded')).toBe('false');
    sidebar.toggle.click();
    expect(sidebar.element.hidden).toBe(false);
    expect(preference.saved).toEqual([]);
  });

  it('closes the off-canvas panel on Escape, returning focus to the toggle', () => {
    const { sidebar } = mount({ narrow: true });
    sidebar.toggle.click();
    sidebar.element.querySelector<HTMLElement>('a')?.focus();
    sidebar.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sidebar.element.hidden).toBe(true);
    expect(document.activeElement).toBe(sidebar.toggle);
  });

  it('closes the off-canvas panel after choosing a link or tapping the backdrop', () => {
    const { sidebar } = mount({ narrow: true });
    sidebar.toggle.click();
    sidebar.element.querySelector<HTMLAnchorElement>('a[href="#/"]')?.click();
    expect(sidebar.element.hidden).toBe(true);
    sidebar.toggle.click();
    sidebar.element.querySelector<HTMLElement>('[data-action="close-sidebar"]')?.click();
    expect(sidebar.element.hidden).toBe(true);
  });

  it('keeps the panel open after choosing a link on wide screens', () => {
    const { sidebar } = mount();
    sidebar.element.querySelector<HTMLAnchorElement>('a[href="#/"]')?.click();
    expect(sidebar.element.hidden).toBe(false);
  });
});
