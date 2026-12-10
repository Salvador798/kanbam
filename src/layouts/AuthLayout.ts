import { html, render } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';

export interface AuthLayoutHandle {
  readonly element: HTMLElement;
  /** Where the centered card content is mounted. */
  readonly outlet: HTMLElement;
}

/** Centered shell for the screens shown instead of the board: configuration and session errors. */
export function AuthLayout(): AuthLayoutHandle {
  const shell = render(html`
    <div class="auth-shell">
      <main class="auth-card" data-slot="auth" tabindex="-1"></main>
    </div>
  `);
  return { element: shell, outlet: requireElement<HTMLElement>(shell, '[data-slot="auth"]') };
}
