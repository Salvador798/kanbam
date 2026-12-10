import { describe, expect, it } from 'vitest';
import { createAuthStore } from '../../../src/stores/auth-store.ts';
import { NEWCOMER, RETURNING, createFakeAuth } from '../../support/fake-auth.ts';

describe('auth store', () => {
  it('starts loading and resolves to signed-out without a session', async () => {
    const store = createAuthStore(createFakeAuth());
    expect(store.getState().status).toBe('loading');
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'signed-out', user: null, error: null });
  });

  it('resolves to signed-in with an existing session', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: RETURNING };
    const store = createAuthStore(auth);
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: RETURNING });
  });

  it('keeps the message when the session cannot be read', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: false, error: { message: 'sin conexión' } };
    const store = createAuthStore(auth);
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'signed-out', error: 'sin conexión' });
  });

  it('signInAnonymously signs in the new visitor and is pending meanwhile', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    const seen: boolean[] = [];
    store.subscribe((s) => seen.push(s.pending));
    await store.signInAnonymously();
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: NEWCOMER, pending: false, error: null });
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('signInAnonymously failure stays signed-out with the message', async () => {
    const auth = createFakeAuth();
    auth.next.anonymous = { ok: false, error: { message: 'desactivado' } };
    const store = createAuthStore(auth);
    await store.start();
    await store.signInAnonymously();
    expect(store.getState()).toMatchObject({ status: 'signed-out', user: null, error: 'desactivado', pending: false });
    auth.next.anonymous = { ok: true, value: NEWCOMER };
    await store.signInAnonymously();
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: NEWCOMER, error: null });
  });

  it('signOut returns to signed-out, and external session changes are followed', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: RETURNING };
    const store = createAuthStore(auth);
    await store.start();
    await store.signOut();
    expect(store.getState().status).toBe('signed-out');
    auth.emit(RETURNING);
    expect(store.getState().status).toBe('signed-in');
    auth.emit(null);
    expect(store.getState().status).toBe('signed-out');
  });

  it('a failed signOut keeps the session and reports the message', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: RETURNING };
    auth.next.signOut = { ok: false, error: { message: 'no se pudo' } };
    const store = createAuthStore(auth);
    await store.start();
    await store.signOut();
    expect(store.getState()).toMatchObject({ status: 'signed-in', error: 'no se pudo', pending: false });
  });

  it('stops following auth changes after dispose', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    store.dispose();
    auth.emit(RETURNING);
    expect(store.getState().status).toBe('signed-out');
  });
});
