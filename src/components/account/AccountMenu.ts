import { requireElement, htmlToElement } from '../../lib/utils/dom.ts';

export interface AccountMenuOptions {
  readonly email: string;
  readonly onSignOut: () => Promise<void> | void;
}

export interface AccountMenuHandle {
  readonly element: HTMLElement;
  /** Updates the shown address (e.g. after the user changed it). */
  setEmail(email: string): void;
}

/** Signed-in account summary with the sign-out action (shown in the app header). */
export function AccountMenu({ email, onSignOut }: AccountMenuOptions): AccountMenuHandle {
  const menu = htmlToElement(`
    <div class="account-menu" role="group" aria-label="Cuenta">
      <span class="account-email" data-role="email"></span>
      <button class="btn btn-ghost" type="button" data-action="sign-out">Cerrar sesión</button>
    </div>
  `);
  const emailElement = requireElement<HTMLElement>(menu, '[data-role="email"]');
  emailElement.textContent = email;
  const button = requireElement<HTMLButtonElement>(menu, '[data-action="sign-out"]');
  button.addEventListener('click', () => {
    button.disabled = true;
    void Promise.resolve(onSignOut()).finally(() => {
      button.disabled = false;
    });
  });
  return {
    element: menu,
    setEmail: (next) => {
      emailElement.textContent = next;
    },
  };
}
