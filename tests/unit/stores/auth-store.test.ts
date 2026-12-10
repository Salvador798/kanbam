import { describe, expect, it } from 'vitest';
import { CONFIRM_EMAIL_NOTICE, DEMO_UNAVAILABLE_NOTICE, createAuthStore } from '../../../src/stores/auth-store.ts';
import { ALICE, GUEST, createFakeAuth } from '../../support/fake-auth.ts';

describe('auth store', () => {
  it('starts loading and resolves to signed-out without a session', async () => {
    const store = createAuthStore(createFakeAuth());
    expect(store.getState().status).toBe('loading');
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'signed-out', user: null });
  });

  it('resolves to signed-in with an existing session', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    const store = createAuthStore(auth);
    await store.start();
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: ALICE });
  });

  it('signIn success signs in; failure keeps signed-out with the message', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    auth.next.signIn = { ok: false, error: { message: 'Correo o contraseña incorrectos.' } };
    await store.signIn('alice@example.com', 'x');
    expect(store.getState()).toMatchObject({ status: 'signed-out', error: 'Correo o contraseña incorrectos.', pending: false });
    auth.next.signIn = { ok: true, value: ALICE };
    await store.signIn('alice@example.com', 'right');
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: ALICE, error: null });
  });

  it('is pending while a request runs', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    const seen: boolean[] = [];
    store.subscribe((s) => seen.push(s.pending));
    await store.signIn('a', 'b');
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('signUp without session sets the confirmation notice', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    await store.signUp('alice@example.com', 'secret1');
    expect(store.getState()).toMatchObject({ status: 'signed-out', notice: CONFIRM_EMAIL_NOTICE, error: null });
  });

  it('signOut returns to signed-out, and external session changes are followed', async () => {
    const auth = createFakeAuth();
    auth.next.session = { ok: true, value: ALICE };
    const store = createAuthStore(auth);
    await store.start();
    await store.signOut();
    expect(store.getState().status).toBe('signed-out');
    auth.emit(ALICE);
    expect(store.getState().status).toBe('signed-in');
    auth.emit(null);
    expect(store.getState().status).toBe('signed-out');
  });

  it('stops following auth changes after dispose', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    store.dispose();
    auth.emit(ALICE);
    expect(store.getState().status).toBe('signed-out');
  });

  it('signInAnonymously signs in a demo user flagged as anonymous', async () => {
    const auth = createFakeAuth();
    auth.next.anonymous = { ok: true, value: GUEST };
    const store = createAuthStore(auth);
    await store.start();
    await store.signInAnonymously();
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: GUEST, pending: false, notice: null });
    expect(store.getState().user?.isAnonymous).toBe(true);
  });

  it('signInAnonymously failure stays signed-out with the demo-unavailable notice', async () => {
    const auth = createFakeAuth();
    const store = createAuthStore(auth);
    await store.start();
    await store.signInAnonymously();
    expect(store.getState()).toMatchObject({
      status: 'signed-out',
      user: null,
      error: null,
      notice: DEMO_UNAVAILABLE_NOTICE,
      pending: false,
    });
  });
});
