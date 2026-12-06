import { html, on, render } from '../lib/html.ts';

export interface LoadFailedOptions {
  readonly message: string;
  readonly onRetry: () => void;
  readonly onSignOut: () => void;
}

/** Shown when the Supabase environment variables are missing or invalid (there is no guest mode). */
export function ConfigErrorPage(): HTMLElement {
  return render(html`
    <section class="status-page" role="alert">
      <h1 class="login-brand">Kanbam</h1>
      <h2 class="login-title">Falta la configuración de Supabase</h2>
      <p>
        Define VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY (clave publicable) en tu archivo .env y vuelve
        a iniciar la aplicación. Consulta .env.example.
      </p>
    </section>
  `);
}

export function LoadingPage(message = 'Cargando…'): HTMLElement {
  return render(html`
    <section class="status-page" role="status" aria-live="polite">
      <h1 class="login-brand">Kanbam</h1>
      <p>${message}</p>
    </section>
  `);
}

/** Shown when the user's boards could not be loaded after signing in. */
export function LoadFailedPage({ message, onRetry, onSignOut }: LoadFailedOptions): HTMLElement {
  const page = render(html`
    <section class="status-page" role="alert">
      <h1 class="login-brand">Kanbam</h1>
      <h2 class="login-title">No se pudieron cargar tus tableros</h2>
      <p>${message}</p>
      <div class="status-actions">
        <button class="btn btn-primary" type="button" data-action="retry">Reintentar</button>
        <button class="btn btn-ghost" type="button" data-action="sign-out">Cerrar sesión</button>
      </div>
    </section>
  `);
  on(page, { retry: () => onRetry(), 'sign-out': () => onSignOut() });
  return page;
}
