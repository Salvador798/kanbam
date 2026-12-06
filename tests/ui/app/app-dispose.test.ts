import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app/App.ts';
import type { BoardStore } from '../../../src/stores/index.ts';
import { createTestStore } from '../../support/store.ts';

/** Wraps `store.subscribe` so the number of live listeners can be observed. */
function trackListeners(store: BoardStore): { readonly active: () => number } {
  let active = 0;
  const subscribe = store.subscribe.bind(store);
  store.subscribe = (listener) => {
    active += 1;
    const unsubscribe = subscribe(listener);
    let released = false;
    return () => {
      if (!released) {
        released = true;
        active -= 1;
      }
      unsubscribe();
    };
  };
  return { active: () => active };
}

beforeEach(() => document.body.replaceChildren());
afterEach(() => {
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('App dispose', () => {
  it('leaves no store listeners behind, including the dialogs and the bulk bar', () => {
    window.location.hash = '#/tablero';
    const { store } = createTestStore([{ title: 'Alfa' }]);
    const listeners = trackListeners(store);
    const app = createApp(store);
    document.body.replaceChildren(app.element);
    expect(listeners.active()).toBeGreaterThan(0);

    app.dispose();

    expect(listeners.active()).toBe(0);
  });
});
