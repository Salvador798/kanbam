import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../../../src/pages/HomePage.ts';
import { createTestStore } from '../../support/store.ts';

// reference date of the test store is 2026-03-10
const SEED = [
  { title: 'Atrasada', dueDate: '2026-03-01' },
  { title: 'Pronto', dueDate: '2026-03-12' },
  { title: 'Hecha', columnId: 'done' as const, dueDate: '2026-03-11' },
  { title: 'Lejos', dueDate: '2026-06-01' },
];

function mount(inputs = SEED) {
  const { store } = createTestStore(inputs);
  const onOpenBoard = vi.fn();
  const onNewBoard = vi.fn();
  const page = HomePage({ store, onOpenBoard, onNewBoard });
  document.body.replaceChildren(page);
  return { store, page, onOpenBoard, onNewBoard };
}

afterEach(() => document.body.replaceChildren());

describe('HomePage', () => {
  it('is titled "Inicio"', () => {
    const { page } = mount();
    const heading = page.querySelector('h2');
    expect(heading?.textContent).toBe('Inicio');
    expect(page.getAttribute('aria-labelledby')).toBe(heading?.id);
  });

  it('shows one card per board with total, overdue and done counts', () => {
    const { page, store } = mount();
    store.createBoard('Segundo');
    const fresh = HomePage({ store, onOpenBoard: vi.fn(), onNewBoard: vi.fn() });
    document.body.replaceChildren(fresh);
    const cards = Array.from(fresh.querySelectorAll('.board-card'));
    expect(cards.map((card) => card.querySelector('.board-card-name')?.textContent)).toEqual(['Test board', 'Segundo']);
    const stats = (card: Element) =>
      Array.from(card.querySelectorAll('.board-card-stats > div')).map(
        (item) => `${item.querySelector('dt')?.textContent}:${item.querySelector('dd')?.textContent}`,
      );
    expect(stats(cards[0] as Element)).toEqual(['Tarjetas:4', 'Vencidas:1', 'Completadas:1']);
    expect(stats(cards[1] as Element)).toEqual(['Tarjetas:0', 'Vencidas:0', 'Completadas:0']);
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

  it('lists the cards due soon, soonest first, with board and date', () => {
    const { page } = mount();
    const items = Array.from(page.querySelectorAll('.due-item'));
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain('Pronto');
    expect(items[0]?.textContent).toContain('Test board');
    expect(items[0]?.querySelector('time')?.getAttribute('datetime')).toBe('2026-03-12');
  });

  it('shows an empty state when nothing is due', () => {
    const { page } = mount([{ title: 'Lejos', dueDate: '2026-06-01' }]);
    expect(page.querySelector('.due-item')).toBeNull();
    expect(page.querySelector('.home-empty')?.textContent).toContain('Nada vence');
  });

  it('asks for a new board from the primary button', () => {
    const { page, onNewBoard } = mount();
    const button = Array.from(page.querySelectorAll('button')).find((b) => b.textContent === 'Nuevo tablero');
    button?.click();
    expect(onNewBoard).toHaveBeenCalledOnce();
  });

  it('escapes board names and card titles', () => {
    const { store } = createTestStore([{ title: '<img src=x onerror=alert(1)>', dueDate: '2026-03-12' }]);
    store.renameBoard(store.getActiveBoardId(), '<b>Mal</b>');
    const page = HomePage({ store, onOpenBoard: vi.fn(), onNewBoard: vi.fn() });
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.textContent).toContain('<b>Mal</b>');
  });
});
