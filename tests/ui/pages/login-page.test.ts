import { afterEach, describe, expect, it } from 'vitest';
import { LoginPage } from '../../../src/pages/LoginPage.ts';
import { createAuthStore } from '../../../src/stores/auth-store.ts';
import { ALICE, createFakeAuth } from '../../support/fake-auth.ts';

async function mount() {
  const auth = createFakeAuth();
  const store = createAuthStore(auth);
  await store.start();
  const page = LoginPage(store);
  document.body.replaceChildren(page.element);
  const q = <T extends Element>(selector: string) => page.element.querySelector(selector) as T;
  const fill = (email: string, password: string) => {
    q<HTMLInputElement>('#login-email').value = email;
    q<HTMLInputElement>('#login-password').value = password;
  };
  const submit = () => q<HTMLFormElement>('form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { auth, store, page, q, fill, submit, tick };
}

afterEach(() => document.body.replaceChildren());

describe('LoginPage', () => {
  it('has labelled fields with autocomplete attributes', async () => {
    const { q } = await mount();
    expect(document.querySelector('label[for="login-email"]')?.textContent).toBe('Correo electrónico');
    expect(document.querySelector('label[for="login-password"]')?.textContent).toBe('Contraseña');
    expect(q<HTMLInputElement>('#login-email').getAttribute('autocomplete')).toBe('email');
    expect(q<HTMLInputElement>('#login-password').getAttribute('autocomplete')).toBe('current-password');
  });

  it('submit calls signIn with the trimmed email', async () => {
    const { auth, fill, submit, tick, store } = await mount();
    fill(' alice@example.com ', 'secret1');
    submit();
    await tick();
    expect(auth.calls).toEqual(['signIn:alice@example.com']);
    expect(store.getState().user).toEqual(ALICE);
  });

  it('shows the error from a failed sign-in', async () => {
    const { auth, fill, submit, tick, q } = await mount();
    auth.next.signIn = { ok: false, error: { message: 'Correo o contraseña incorrectos.' } };
    fill('alice@example.com', 'bad');
    submit();
    await tick();
    expect(q<HTMLElement>('#login-error').hidden).toBe(false);
    expect(q<HTMLElement>('#login-error').textContent).toBe('Correo o contraseña incorrectos.');
  });

  it('validates empty fields without calling the service', async () => {
    const { auth, submit, q } = await mount();
    submit();
    expect(auth.calls).toEqual([]);
    expect(q<HTMLElement>('#login-error').textContent).toMatch(/correo/);
    expect(q<HTMLInputElement>('#login-email').getAttribute('aria-invalid')).toBe('true');
  });

  it('disables the submit button while the request is pending', async () => {
    const { fill, submit, q } = await mount();
    fill('alice@example.com', 'secret1');
    submit();
    expect(q<HTMLButtonElement>('[data-role="submit"]').disabled).toBe(true);
  });

  it('toggles to sign-up, calls signUp and shows the confirmation message', async () => {
    const { auth, fill, submit, tick, q } = await mount();
    q<HTMLButtonElement>('[data-role="toggle"]').click();
    expect(q<HTMLElement>('[data-role="title"]').textContent).toBe('Crear cuenta');
    expect(q<HTMLInputElement>('#login-password').getAttribute('autocomplete')).toBe('new-password');
    fill('new@example.com', 'secret1');
    submit();
    await tick();
    expect(auth.calls).toEqual(['signUp:new@example.com']);
    expect(q<HTMLElement>('#login-notice').hidden).toBe(false);
    expect(q<HTMLElement>('#login-notice').textContent).toMatch(/Revisa tu correo/);
    expect(q<HTMLButtonElement>('[data-role="submit"]').disabled).toBe(false);
  });
});

describe('LoginPage demo action', () => {
  it('"Ver la demo" starts the anonymous flow', async () => {
    const { auth, q, tick } = await mount();
    const button = q<HTMLButtonElement>('[data-action="start-demo"]');
    expect(button.textContent).toBe('Ver la demo');
    button.click();
    await tick();
    expect(auth.calls).toEqual(['signInAnonymously']);
  });

  it('shows the demo-unavailable notice when it fails', async () => {
    const { q, tick } = await mount();
    q<HTMLButtonElement>('[data-action="start-demo"]').click();
    await tick();
    expect(q<HTMLElement>('#login-notice').hidden).toBe(false);
    expect(q<HTMLElement>('#login-notice').textContent).toContain('La demo no está disponible ahora');
  });
});
