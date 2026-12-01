import { beforeEach, describe, expect, it } from 'vitest';
import { SavedViews } from '../../../../src/components/board/SavedViews.ts';
import { createTestStore } from '../../../support/store.ts';

function mount() {
  const created = createTestStore([{ title: 'A' }]);
  const notes: string[] = [];
  const views = SavedViews({ store: created.store, onNotify: (message) => void notes.push(message) });
  document.body.replaceChildren(views.element);
  const input = () => views.element.querySelector<HTMLInputElement>('input[data-role="view-name"]');
  const save = (name: string) => {
    const field = input();
    if (field) field.value = name;
    views.element.querySelector<HTMLButtonElement>('[data-action="save-view"]')?.click();
    views.sync();
  };
  const names = () =>
    Array.from(views.element.querySelectorAll('[data-action="apply-view"]')).map((node) => node.textContent);
  return { ...created, views, input, save, names, notes };
}

beforeEach(() => document.body.replaceChildren());

describe('SavedViews', () => {
  it('saves the current view and lists it', () => {
    const { store, save, names, input } = mount();
    store.setFilters({ priority: 'high' });
    save('Urgentes');
    expect(store.getSavedViews().map((view) => view.name)).toEqual(['Urgentes']);
    expect(names()).toEqual(['Urgentes']);
    expect(input()?.value).toBe('');
  });

  it('shows validation errors for an empty or duplicate name', () => {
    const { views, save, input } = mount();
    save('   ');
    const error = views.element.querySelector<HTMLElement>('[role="alert"]');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).not.toBe('');
    expect(input()?.getAttribute('aria-invalid')).toBe('true');

    save('Uno');
    save('uno');
    expect(views.element.querySelector<HTMLElement>('[role="alert"]')?.hidden).toBe(false);
  });

  it('applies a saved view', () => {
    const { store, save, views } = mount();
    store.setFilters({ priority: 'high' });
    store.setActiveView('list');
    save('Urgentes en lista');
    store.clearFilters();
    store.setActiveView('board');

    views.element.querySelector<HTMLButtonElement>('[data-action="apply-view"]')?.click();
    expect(store.getFilters().priority).toBe('high');
    expect(store.getActiveView()).toBe('list');
  });

  it('renames a saved view', () => {
    const { store, save, views } = mount();
    save('Viejo');
    views.element.querySelector<HTMLButtonElement>('[data-action="rename-view"]')?.click();
    const field = views.element.querySelector<HTMLInputElement>('input[data-role="rename-input"]');
    if (field) field.value = 'Nuevo';
    views.element.querySelector<HTMLButtonElement>('[data-action="confirm-rename"]')?.click();
    expect(store.getSavedViews().map((view) => view.name)).toEqual(['Nuevo']);
  });

  it('deletes a saved view after confirmation', () => {
    const { store, save, views } = mount();
    save('Borrar');
    views.element.querySelector<HTMLButtonElement>('[data-action="delete-view"]')?.click();
    expect(store.getSavedViews()).toHaveLength(1);
    views.element.querySelector<HTMLButtonElement>('[data-action="confirm"]')?.click();
    expect(store.getSavedViews()).toHaveLength(0);
  });
});
