import { htmlToElement, requireElement } from '../lib/utils/dom.ts';
import type { AuthStore } from '../stores/auth-store.ts';

export interface LoginPageHandle {
  readonly element: HTMLElement;
  dispose(): void;
}

type Mode = 'sign-in' | 'sign-up';

const COPY: Record<Mode, { title: string; submit: string; toggle: string; toggleHint: string; autocomplete: string }> = {
  'sign-in': {
    title: 'Iniciar sesión',
    submit: 'Iniciar sesión',
    toggle: 'Crear cuenta',
    toggleHint: '¿No tienes cuenta?',
    autocomplete: 'current-password',
  },
  'sign-up': {
    title: 'Crear cuenta',
    submit: 'Crear cuenta',
    toggle: 'Iniciar sesión',
    toggleHint: '¿Ya tienes cuenta?',
    autocomplete: 'new-password',
  },
};

/** Email + password form that signs in or creates an account through the auth store. */
export function LoginPage(auth: AuthStore): LoginPageHandle {
  const page = htmlToElement(`
    <section class="login-page" aria-labelledby="login-title">
      <h1 class="login-brand">Kanbam</h1>
      <h2 id="login-title" class="login-title" data-role="title"></h2>
      <form class="login-form" novalidate>
        <div class="field">
          <label for="login-email">Correo electrónico</label>
          <input id="login-email" class="input" name="email" type="email" autocomplete="email" required />
        </div>
        <div class="field">
          <label for="login-password">Contraseña</label>
          <input id="login-password" class="input" name="password" type="password" minlength="6" required />
        </div>
        <p class="form-error" id="login-error" role="alert" hidden></p>
        <p class="form-notice" id="login-notice" role="status" hidden></p>
        <button class="btn btn-primary" type="submit" data-role="submit"></button>
      </form>
      <p class="login-switch"><span data-role="hint"></span> <button class="btn btn-ghost" type="button" data-role="toggle"></button></p>
    </section>
  `);
  const form = requireElement<HTMLFormElement>(page, 'form');
  const email = requireElement<HTMLInputElement>(page, '#login-email');
  const password = requireElement<HTMLInputElement>(page, '#login-password');
  const errorBox = requireElement<HTMLElement>(page, '#login-error');
  const noticeBox = requireElement<HTMLElement>(page, '#login-notice');
  const submit = requireElement<HTMLButtonElement>(page, '[data-role="submit"]');
  const toggle = requireElement<HTMLButtonElement>(page, '[data-role="toggle"]');
  const title = requireElement<HTMLElement>(page, '[data-role="title"]');
  const hint = requireElement<HTMLElement>(page, '[data-role="hint"]');
  let mode: Mode = 'sign-in';

  const renderMode = (): void => {
    const copy = COPY[mode];
    title.textContent = copy.title;
    submit.textContent = copy.submit;
    toggle.textContent = copy.toggle;
    hint.textContent = copy.toggleHint;
    password.setAttribute('autocomplete', copy.autocomplete);
  };

  const renderState = (): void => {
    const { pending, error, notice } = auth.getState();
    submit.disabled = pending;
    toggle.disabled = pending;
    email.readOnly = pending;
    password.readOnly = pending;
    submit.setAttribute('aria-busy', String(pending));
    errorBox.textContent = error ?? '';
    errorBox.hidden = error === null;
    noticeBox.textContent = notice ?? '';
    noticeBox.hidden = notice === null;
    if (error === null) {
      email.removeAttribute('aria-invalid');
      password.removeAttribute('aria-invalid');
    } else {
      email.setAttribute('aria-describedby', errorBox.id);
      password.setAttribute('aria-describedby', errorBox.id);
    }
  };

  const showFieldError = (control: HTMLInputElement, message: string): void => {
    errorBox.textContent = message;
    errorBox.hidden = false;
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', errorBox.id);
    control.focus();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (auth.getState().pending) return;
    email.removeAttribute('aria-invalid');
    password.removeAttribute('aria-invalid');
    const emailValue = email.value.trim();
    if (emailValue === '' || !email.checkValidity()) {
      showFieldError(email, 'Escribe un correo electrónico válido.');
      return;
    }
    if (password.value === '') {
      showFieldError(password, 'Escribe tu contraseña.');
      return;
    }
    if (mode === 'sign-up' && password.value.length < 6) {
      showFieldError(password, 'La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    void (mode === 'sign-in'
      ? auth.signIn(emailValue, password.value)
      : auth.signUp(emailValue, password.value));
  });

  toggle.addEventListener('click', () => {
    mode = mode === 'sign-in' ? 'sign-up' : 'sign-in';
    auth.clearMessages();
    renderMode();
    renderState();
  });

  renderMode();
  renderState();
  const unsubscribe = auth.subscribe(renderState);
  return { element: page, dispose: unsubscribe };
}

