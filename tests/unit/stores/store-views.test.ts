import { describe, expect, it } from 'vitest';
import { createLocalStoragePreferences } from '../../../src/services/index.ts';
import { createTestStore } from '../../support/store.ts';

function setup() {
  const preferences = createLocalStoragePreferences(null);
  const test = createTestStore(
    [
      { title: 'A', priority: 'high', tags: ['ui'] },
      { title: 'B', priority: 'low' },
    ],
    { preferences },
  );
  return { ...test, preferences };
}

describe('active view and sort', () => {
  it('defaults to the board view sorted by column, and persists the last view', () => {
    const { store, preferences } = setup();
    const boardId = store.getActiveBoardId();
    expect(store.getActiveView()).toBe('board');
    expect(store.getSort()).toEqual({ key: 'column', direction: 'asc' });
    store.setActiveView('list');
    store.setSort({ key: 'title', direction: 'desc' });
    expect(store.getActiveView()).toBe('list');
    expect(store.getSort()).toEqual({ key: 'title', direction: 'desc' });
    expect(preferences.loadLastView(boardId)).toBe('list');
    expect(store.canUndo()).toBe(false);
  });

  it('notifies subscribers with the new view in the state snapshot', () => {
    const { store } = setup();
    const seen: string[] = [];
    store.subscribe((state) => seen.push(state.activeView));
    store.setActiveView('calendar');
    expect(seen).toEqual(['calendar']);
  });

  it('restores the last view at startup and on board switch', () => {
    const preferences = createLocalStoragePreferences(null);
    const first = createTestStore([{ title: 'A' }], { preferences });
    const firstId = first.store.getActiveBoardId();
    preferences.saveLastView(firstId, 'calendar');
    const again = createTestStore([], { workspace: first.store.getWorkspace(), preferences });
    expect(again.store.getActiveView()).toBe('calendar');

    again.store.createBoard('Otro');
    expect(again.store.getActiveView()).toBe('board');
    again.store.setActiveView('list');
    again.store.switchBoard(firstId);
    expect(again.store.getActiveView()).toBe('calendar');
  });
});

describe('saved views', () => {
  it('saves the current filters, view and sort under a validated unique name', () => {
    const { store, preferences } = setup();
    store.setFilters({ priority: 'high' });
    store.setActiveView('list');
    store.setSort({ key: 'priority', direction: 'desc' });
    expect(store.saveCurrentView('  Urgentes ').ok).toBe(true);
    const [saved] = store.getSavedViews();
    expect(saved?.name).toBe('Urgentes');
    expect(saved?.view).toBe('list');
    expect(saved?.filters.priority).toBe('high');
    expect(saved?.sort).toEqual({ key: 'priority', direction: 'desc' });
    expect(preferences.loadViews(store.getActiveBoardId())).toEqual(store.getSavedViews());
    expect(store.canUndo()).toBe(false);

    expect(store.saveCurrentView('urgentes').ok).toBe(false);
    expect(store.saveCurrentView('   ').ok).toBe(false);
    expect(store.saveCurrentView('x'.repeat(41)).ok).toBe(false);
    expect(store.saveCurrentView('x'.repeat(40)).ok).toBe(true);
    expect(store.getSavedViews()).toHaveLength(2);
  });

  it('applies, renames and deletes a saved view', () => {
    const { store } = setup();
    store.setFilters({ priority: 'high' });
    store.setActiveView('calendar');
    store.saveCurrentView('Altas');
    store.setFilters({ priority: 'all', search: 'q' });
    store.setActiveView('board');
    const id = store.getSavedViews()[0]?.id ?? '';

    expect(store.applySavedView(id).ok).toBe(true);
    expect(store.getFilters().priority).toBe('high');
    expect(store.getFilters().search).toBe('');
    expect(store.getActiveView()).toBe('calendar');
    expect(store.applySavedView('missing').ok).toBe(false);

    store.saveCurrentView('Otra');
    expect(store.renameSavedView(id, 'otra').ok).toBe(false);
    expect(store.renameSavedView(id, '').ok).toBe(false);
    expect(store.renameSavedView(id, 'ALTAS').ok).toBe(true);
    expect(store.getSavedViews()[0]?.name).toBe('ALTAS');
    expect(store.renameSavedView('missing', 'z').ok).toBe(false);

    expect(store.deleteSavedView(id).ok).toBe(true);
    expect(store.getSavedViews().map((v) => v.name)).toEqual(['Otra']);
    expect(store.deleteSavedView(id).ok).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  it('keeps views per board and reloads them on switch', () => {
    const { store } = setup();
    const firstId = store.getActiveBoardId();
    store.saveCurrentView('Mía');
    store.createBoard('Otro');
    expect(store.getSavedViews()).toEqual([]);
    store.saveCurrentView('Mía');
    store.switchBoard(firstId);
    expect(store.getSavedViews()).toHaveLength(1);
  });

  it('tolerates saved views whose label no longer exists', () => {
    const { store } = setup();
    const label = store.getLabels()[0];
    if (!label) throw new Error('missing label');
    store.setFilters({ labelId: label.id });
    expect(store.getVisibleColumnTasks('todo').map((t) => t.title)).toEqual(['A']);
    store.saveCurrentView('Etiqueta');
    store.removeLabel(label.id);
    expect(store.getVisibleColumnTasks('todo').map((t) => t.title)).toEqual(['A', 'B']);
    const id = store.getSavedViews()[0]?.id ?? '';
    expect(store.applySavedView(id).ok).toBe(true);
    expect(store.getVisibleColumnTasks('todo')).toHaveLength(2);
  });

  it('works without a preferences port (in memory only)', () => {
    const { store } = createTestStore([{ title: 'A' }]);
    expect(store.saveCurrentView('Solo memoria').ok).toBe(true);
    expect(store.getSavedViews()).toHaveLength(1);
  });
});
