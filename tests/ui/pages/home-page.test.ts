import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../../../src/pages/HomePage.ts';
import type { BoardStore } from '../../../src/stores/index.ts';
import { createTestStore } from '../../support/store.ts';

// reference date of the test store is 2026-03-10
const SEED = [
  { title: 'Atrasada', dueDate: '2026-03-01' },
  { title: 'Pronto', dueDate: '2026-03-12' },
  { title: 'Hecha', columnId: 'done' as const, dueDate: '2026-03-11' },
  { title: 'Lejos', dueDate: '2026-06-01' },
];

function mount(inputs: Parameters<typeof createTestStore>[0] = SEED) {
  const { store } = createTestStore(inputs);
  const handlers = { onOpenBoard: vi.fn(), onOpenCard: vi.fn(), onNewBoard: vi.fn() };
  const page = HomePage({ store, ...handlers });
  document.body.replaceChildren(page);
  return { store, page, ...handlers };
}

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim();

afterEach(() => document.body.replaceChildren());

describe('HomePage', () => {
  it('is titled "Inicio" with the long date', () => {
    const { page } = mount();
    const heading = page.querySelector('h1');
    expect(heading?.textContent).toBe('Inicio');
    expect(page.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(page.querySelector('.home-date')?.textContent).toBe('martes, 10 de marzo');
  });

  describe('status sentence', () => {
    it('counts overdue and due-this-week cards, with the counts as buttons to their sections', () => {
      const { page } = mount();
      expect(text(page.querySelector('.home-status'))).toBe('Tienes 1 tarjeta vencida y 1 que vence esta semana.');
      const jumps = Array.from(page.querySelectorAll<HTMLElement>('.home-status [data-action="jump"]'));
      expect(jumps.map((jump) => jump.dataset.target)).toEqual(['home-overdue', 'home-due']);
      for (const jump of jumps) expect(page.querySelector(`#${jump.dataset.target}`)).not.toBeNull();
    });

    it('uses plural forms', () => {
      const { page } = mount([
        { title: 'A', dueDate: '2026-03-01' },
        { title: 'B', dueDate: '2026-03-02' },
        { title: 'C', dueDate: '2026-03-12' },
        { title: 'D', dueDate: '2026-03-13' },
      ]);
      expect(text(page.querySelector('.home-status'))).toBe('Tienes 2 tarjetas vencidas y 2 que vencen esta semana.');
    });

    it('mentions only the kind that exists', () => {
      expect(text(mount([{ title: 'A', dueDate: '2026-03-01' }]).page.querySelector('.home-status'))).toBe(
        'Tienes 1 tarjeta vencida.',
      );
      expect(text(mount([{ title: 'A', dueDate: '2026-03-12' }]).page.querySelector('.home-status'))).toBe(
        'Tienes 1 tarjeta que vence esta semana.',
      );
    });

    it('says so when nothing is pending', () => {
      const { page } = mount([{ title: 'Lejos', dueDate: '2026-06-01' }]);
      expect(text(page.querySelector('.home-status'))).toBe('No tienes tarjetas pendientes de fecha.');
      expect(page.querySelector('.home-status button')).toBeNull();
    });

    it('scrolls to the matching section', () => {
      const { page } = mount();
      const target = page.querySelector<HTMLElement>('#home-overdue');
      const scroll = vi.fn();
      if (target !== null) target.scrollIntoView = scroll;
      page.querySelector<HTMLElement>('.home-status [data-target="home-overdue"]')?.click();
      expect(scroll).toHaveBeenCalledOnce();
    });
  });

  describe('board cards', () => {
    it('shows one card per board with a lane bar, counts and completion', () => {
      const { page } = mount();
      const card = page.querySelector('.board-card');
      expect(card?.querySelector('.board-card-name')?.textContent).toBe('Test board');
      const lane = card?.querySelector('.lane-bar');
      expect(lane?.getAttribute('role')).toBe('img');
      expect(lane?.getAttribute('aria-label')).toBe('Por hacer 3, En progreso 0, En revisión 0, Completado 1');
      expect(lane?.getAttribute('title')).toBe(lane?.getAttribute('aria-label'));
      const segments = Array.from(lane?.querySelectorAll('.lane-segment') ?? []);
      expect(segments).toHaveLength(2);
      expect(segments.map((segment) => segment.classList.contains('lane-done'))).toEqual([false, true]);
      expect(text(card?.querySelector('.board-card-meta'))).toBe('4 tarjetas · 1 vencida · 25 % completado');
    });

    it('omits the overdue figure when there is none and singularizes one card', () => {
      const { page } = mount([{ title: 'Sola', dueDate: '2026-06-01' }]);
      expect(text(page.querySelector('.board-card-meta'))).toBe('1 tarjeta · 0 % completado');
    });

    it('flags boards with a column over its WIP limit', () => {
      const wip = Array.from({ length: 4 }, (_, i) => ({ title: `W${i}`, columnId: 'in_progress' as const }));
      expect(text(mount(wip).page.querySelector('.board-card-wip'))).toBe('Límite WIP superado');
      expect(mount().page.querySelector('.board-card-wip')).toBeNull();
    });

    it('lists boards in order and ends the grid with a "Nuevo tablero" tile', () => {
      const { page, store } = mount();
      store.createBoard('Segundo');
      const fresh = HomePage({ store, onOpenBoard: vi.fn(), onOpenCard: vi.fn(), onNewBoard: vi.fn() });
      document.body.replaceChildren(fresh);
      const names = Array.from(fresh.querySelectorAll('.board-card-name')).map((name) => name.textContent);
      expect(names).toEqual(['Test board', 'Segundo']);
      const last = fresh.querySelector('.board-grid > li:last-child');
      expect(last?.classList.contains('board-card-new')).toBe(true);
      expect(text(last)).toBe('Nuevo tablero');
      expect(page).not.toBe(fresh);
    });

    it('opens a board from its card without following the link', () => {
      const { page, store, onOpenBoard } = mount();
      const link = page.querySelector<HTMLAnchorElement>('.board-card a[data-action="open-board"]');
      expect(link?.getAttribute('href')).toBe('#/tablero');
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      link?.dispatchEvent(event);
      expect(onOpenBoard).toHaveBeenCalledWith(store.getActiveBoardId());
      expect(event.defaultPrevented).toBe(true);
    });

    it('collapses archived boards in a details element and keeps them out of the grid', () => {
      const { page, store } = mount();
      store.createBoard('Vieja');
      store.archiveBoard(store.getBoards().find((board) => board.name === 'Vieja')?.id ?? '');
      const fresh = HomePage({ store, onOpenBoard: vi.fn(), onOpenCard: vi.fn(), onNewBoard: vi.fn() });
      expect(Array.from(fresh.querySelectorAll('.board-card-name')).map((n) => n.textContent)).toEqual(['Test board']);
      const details = fresh.querySelector('details');
      expect(details?.open).toBe(false);
      expect(text(details?.querySelector('summary'))).toBe('Archivados (1)');
      expect(text(details)).toContain('Vieja');
      expect(page.querySelector('details')).toBeNull();
    });
  });

  describe('overdue and due-soon', () => {
    it('lists overdue cards with board, priority and date', () => {
      const { page } = mount();
      const items = Array.from(page.querySelectorAll('#home-overdue .due-item'));
      expect(items).toHaveLength(1);
      expect(items[0]?.textContent).toContain('Atrasada');
      expect(items[0]?.textContent).toContain('Test board');
      expect(items[0]?.querySelector('.priority-dot')).not.toBeNull();
      expect(items[0]?.querySelector('time')?.getAttribute('datetime')).toBe('2026-03-01');
    });

    it('groups upcoming cards under Hoy, Mañana and Esta semana, only the non-empty ones', () => {
      const { page } = mount([
        { title: 'P1', dueDate: '2026-03-10' },
        { title: 'P2', dueDate: '2026-03-11' },
        { title: 'P3', dueDate: '2026-03-14' },
      ]);
      const groups = Array.from(page.querySelectorAll('#home-due h3'));
      expect(groups.map((group) => group.textContent)).toEqual(['Hoy', 'Mañana', 'Esta semana']);
      const only = mount([{ title: 'P3', dueDate: '2026-03-14' }]).page;
      expect(Array.from(only.querySelectorAll('#home-due h3')).map((g) => g.textContent)).toEqual(['Esta semana']);
    });

    it('shows an empty state with an action for each section', () => {
      const { page, onNewBoard } = mount([{ title: 'Lejos', dueDate: '2026-06-01' }]);
      expect(page.querySelector('#home-overdue .home-empty')?.textContent).toContain('Nada vencido');
      expect(page.querySelector('#home-due .home-empty')?.textContent).toContain('Nada vence');
      expect(page.querySelectorAll('.home-aside .home-empty [data-action="jump"]')).toHaveLength(2);
      expect(onNewBoard).not.toHaveBeenCalled();
    });

    it('opens the board and the card detail from an item', () => {
      const { page, store, onOpenCard, onOpenBoard } = mount();
      const link = page.querySelector<HTMLAnchorElement>('#home-overdue a[data-action="open-card"]');
      expect(link?.getAttribute('href')).toBe('#/tablero');
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      link?.dispatchEvent(event);
      const task = store.getBoards()[0]?.tasks.find((t) => t.title === 'Atrasada');
      expect(onOpenCard).toHaveBeenCalledWith(store.getActiveBoardId(), task?.id);
      expect(onOpenBoard).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('empty workspace', () => {
    it('invites to create the first board', () => {
      // the store never lets the last board go: stub the empty list a fresh account could show
      const store = { ...createTestStore().store, getBoards: () => [] } as unknown as BoardStore;
      const onNewBoard = vi.fn();
      const page = HomePage({ store, onOpenBoard: vi.fn(), onOpenCard: vi.fn(), onNewBoard });
      document.body.replaceChildren(page);
      expect(page.querySelector('.board-card')).toBeNull();
      const cta = Array.from(page.querySelectorAll('button')).find((b) => b.textContent === 'Crear tu primer tablero');
      cta?.click();
      expect(onNewBoard).toHaveBeenCalledOnce();
    });
  });

  it('asks for a new board from the primary button', () => {
    const { page, onNewBoard } = mount();
    const button = page.querySelector<HTMLButtonElement>('.home-header .btn-primary');
    expect(button?.textContent).toBe('Nuevo tablero');
    button?.click();
    expect(onNewBoard).toHaveBeenCalledOnce();
  });

  it('escapes board names and card titles', () => {
    const { store } = createTestStore([{ title: '<img src=x onerror=alert(1)>', dueDate: '2026-03-12' }]);
    store.renameBoard(store.getActiveBoardId(), '<b>Mal</b>');
    const page = HomePage({ store, onOpenBoard: vi.fn(), onOpenCard: vi.fn(), onNewBoard: vi.fn() });
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.textContent).toContain('<b>Mal</b>');
  });
});
