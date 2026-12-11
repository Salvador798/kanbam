import { describe, expect, it } from 'vitest';
import { BoardSkeleton, FrameSkeleton } from '../../../../src/components/board/BoardSkeleton.ts';
import { shapeFromColumns } from '../../../../src/lib/board-shape.ts';
import type { CardShape } from '../../../../src/lib/board-shape.ts';

const card = (overrides: Partial<CardShape> = {}): CardShape => ({
  lines: 1,
  size: 'medium',
  labels: 0,
  due: false,
  subtasks: false,
  description: false,
  blocked: false,
  ...overrides,
});

const lanesOf = (region: HTMLElement): Element[] => Array.from(region.querySelectorAll('.board > .column'));
const cardsOf = (lane: Element | undefined): Element[] => Array.from(lane?.querySelectorAll('.task-card') ?? []);
const widthOf = (bar: Element | null | undefined): string | undefined => (bar as HTMLElement | null)?.style.getPropertyValue('--sk-w');

describe('BoardSkeleton', () => {
  it('is a busy board region with an inert preview and a screen-reader status', () => {
    const region = BoardSkeleton();
    expect(region.classList.contains('skeleton-board')).toBe(true);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.querySelector('[role="status"]')?.textContent).toBe('Cargando el tablero…');
    expect(region.querySelector('.skeleton-content')?.hasAttribute('inert')).toBe(true);
  });

  it('falls back to the seeded four lanes with two cards each without a saved shape', () => {
    const lanes = lanesOf(BoardSkeleton());
    expect(lanes.map((lane) => lane.querySelector('.column-title')?.textContent)).toEqual([
      'Por hacer',
      'En progreso',
      'En revisión',
      'Completado',
    ]);
    for (const lane of lanes) expect(cardsOf(lane)).toHaveLength(2);
  });

  it('draws the real toolbar chrome, not placeholders: wordmark, search, filters, views, actions', () => {
    const toolbar = BoardSkeleton().querySelector('.toolbar');
    expect(toolbar?.querySelector('h1')?.textContent).toBe('Kanbam');
    expect(toolbar?.querySelector('input[type="search"]')).not.toBeNull();
    expect(toolbar?.querySelector('.toolbar-filters')?.textContent).toContain('Filtros');
    expect(Array.from(toolbar?.querySelectorAll('.view-option') ?? []).map((option) => option.textContent?.trim())).toEqual([
      'Tablero',
      'Lista',
      'Calendario',
      'Métricas',
    ]);
    expect(toolbar?.querySelector('.toolbar-new')).not.toBeNull();
    expect(toolbar?.querySelector('[data-action="undo"]')).toHaveProperty('disabled', true);
  });

  it('skeletons only the board name, inside the real switcher trigger', () => {
    const toolbar = BoardSkeleton().querySelector('.toolbar');
    expect(toolbar?.querySelectorAll('.skeleton')).toHaveLength(1);
    expect(toolbar?.querySelector('.board-trigger .board-trigger-name .skeleton')).not.toBeNull();
    expect(toolbar?.querySelector('.board-panel')).toBeNull();
  });

  it('keeps the toolbar menus closed', () => {
    const toolbar = BoardSkeleton().querySelector('.toolbar');
    for (const panel of toolbar?.querySelectorAll('.disclosure-panel') ?? []) expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('shows the real column titles and a skeleton only for the count', () => {
    const shape = shapeFromColumns([{ title: 'Pendiente', cards: [card()] }]);
    const header = lanesOf(BoardSkeleton(shape))[0]?.querySelector('.column-header');
    expect(header?.querySelector('.column-title')?.textContent).toBe('Pendiente');
    expect(header?.querySelectorAll('.skeleton')).toHaveLength(1);
    expect(header?.querySelector('.column-count .skeleton')).not.toBeNull();
  });

  it('mirrors the saved shape: lane count, cards per lane', () => {
    const region = BoardSkeleton(
      shapeFromColumns([
        { title: 'A', cards: [card(), card(), card()] },
        { title: 'B', cards: [] },
        { title: 'C', cards: [card()] },
      ]),
    );
    expect(lanesOf(region).map((lane) => cardsOf(lane).length)).toEqual([3, 0, 1]);
  });

  it('draws the real empty-lane text for an empty lane, and no cards', () => {
    const region = BoardSkeleton(shapeFromColumns([{ title: 'A', cards: [] }]));
    expect(region.querySelector('.column .column-empty')?.textContent).toContain('Suelta una tarjeta aquí');
    expect(region.querySelectorAll('.task-card')).toHaveLength(0);
  });

  it('sizes the title bar by length class, and uses two lines for a wrapped title', () => {
    const region = BoardSkeleton(
      shapeFromColumns([
        {
          title: 'A',
          cards: [card({ size: 'short' }), card({ size: 'medium' }), card({ size: 'long' }), card({ lines: 2, size: 'long' })],
        },
      ]),
    );
    const titles = cardsOf(lanesOf(region)[0]).map((entry) => Array.from(entry.querySelectorAll('.task-title .skeleton')));
    expect(titles.map((bars) => bars.map(widthOf))).toEqual([['40%'], ['65%'], ['90%'], ['96%', '55%']]);
  });

  it('draws only the meta blocks the real card had', () => {
    const region = BoardSkeleton(
      shapeFromColumns([
        {
          title: 'A',
          cards: [
            card(),
            card({ labels: 2, due: true, subtasks: true, description: true, blocked: true }),
            card({ labels: 1 }),
          ],
        },
      ]),
    );
    const [bare, full, oneLabel] = cardsOf(lanesOf(region)[0]);
    const count = (entry: Element | undefined, selector: string): number => entry?.querySelectorAll(selector).length ?? -1;

    // priority is always there; nothing else on the bare card
    expect(count(bare, '.task-meta:not(.task-meta-detail) .skeleton')).toBe(1);
    expect(count(bare, '.task-meta-detail .skeleton')).toBe(0);
    // blocked bar + two label pills after the priority bar
    expect(count(full, '.task-meta:not(.task-meta-detail) .skeleton--pill')).toBe(2);
    expect(count(full, '.task-meta:not(.task-meta-detail) .skeleton')).toBe(4);
    // due + subtasks + description glyph
    expect(count(full, '.task-meta-detail .skeleton')).toBe(3);
    expect(count(full, '.task-meta-detail .task-has-desc .skeleton')).toBe(1);
    expect(count(oneLabel, '.skeleton--pill')).toBe(1);
  });

  it('keeps the card anatomy: title slot, two meta rows and the touch action row', () => {
    for (const entry of cardsOf(lanesOf(BoardSkeleton())[0])) {
      expect(entry.querySelectorAll(':scope > .task-title, :scope > .task-meta, :scope > .skeleton-actions')).toHaveLength(4);
    }
  });

  it('shows the phone tabs with the real titles and the pager with disabled arrows', () => {
    const nav = BoardSkeleton().querySelector('.board-nav');
    const tabs = Array.from(nav?.querySelectorAll('.column-tab') ?? []);
    expect(tabs.map((tab) => tab.firstChild?.textContent?.trim())).toEqual(['Por hacer', 'En progreso', 'En revisión', 'Completado']);
    expect(tabs.map((tab) => tab.getAttribute('aria-current'))).toEqual(['true', null, null, null]);
    expect(tabs.every((tab) => tab.querySelector('.column-tab-count .skeleton') !== null)).toBe(true);
    const arrows = Array.from(nav?.querySelectorAll('.board-pager-btn') ?? []);
    expect(arrows).toHaveLength(2);
    expect(arrows.every((arrow) => arrow.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(nav?.querySelector('.board-pager-status')?.textContent).toBe('1–2 de 4');
  });
});

describe('FrameSkeleton', () => {
  it('wraps content in the app frame and shell, and nothing else', () => {
    const frame = FrameSkeleton(BoardSkeleton());
    expect(frame.classList.contains('app-frame')).toBe(true);
    expect(frame.querySelector('.app-shell > .skeleton-region > .skeleton-content > .toolbar')).not.toBeNull();
    expect(frame.querySelector('.app-shell > .skeleton-region > .skeleton-content > .app-page .board-page > .board')).not.toBeNull();
    expect(frame.children).toHaveLength(1);
  });
});
