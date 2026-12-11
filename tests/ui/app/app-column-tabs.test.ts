import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../src/app/App.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';
import { createTestStore } from '../../support/store.ts';

function mount() {
  window.location.hash = '#/tablero';
  const created = createTestStore([{ title: 'Alfa' }, { title: 'Beta', columnId: 'done' }]);
  const app = App(created.store);
  document.body.replaceChildren(app);
  return { ...created, app };
}

const counts = (app: HTMLElement) =>
  Array.from(app.querySelectorAll('.column-tab-count')).map((node) => node.textContent);

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App column tabs', () => {
  it('renders one tab per column above the board and keeps counts in step with the store', () => {
    const { app, store } = mount();
    expect(app.querySelectorAll('nav[aria-label="Columnas"] a')).toHaveLength(4);
    expect(counts(app)).toEqual(['1', '0', '0', '1']);
    const alfa = store.getColumnTasks('todo')[0];
    if (alfa === undefined) throw new Error('missing task');
    expect(store.moveTask(alfa.id, 'in_progress').ok).toBe(true);
    expect(counts(app)).toEqual(['0', '1', '0', '1']);
    expect(app.querySelectorAll('nav[aria-label="Columnas"]')).toHaveLength(1);
  });

  it('keeps the board scroll position across re-renders', () => {
    const { app, store } = mount();
    const board = app.querySelector<HTMLElement>('.board');
    if (board === null) throw new Error('missing board');
    board.scrollLeft = 120;
    store.setFilters({ search: 'Alfa' });
    expect(app.querySelector<HTMLElement>('.board')?.scrollLeft).toBe(120);
  });
});
