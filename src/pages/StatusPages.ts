import { html, on, render } from '../lib/html.ts';

export interface LoadFailedOptions {
  readonly message: string;
  readonly onRetry: () => void;
  readonly onRestart: () => void;
}

export interface SessionFailedOptions {
  readonly onRetry: () => void;
}

/** Shown when the Supabase environment variables are missing or invalid. */
export function ConfigErrorPage(): HTMLElement {
  return render(html`
    <section class="status-page" role="alert">
      <h1 class="status-brand">Kanbam</h1>
      <h2 class="status-title">Falta la configuración de Supabase</h2>
      <p>
        Define VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY (clave publicable) en tu archivo .env y vuelve
        a iniciar la aplicación. Consulta .env.example. Nunca uses una clave secreta o service_role en el
        navegador.
      </p>
    </section>
  `);
}

/** Shown when the visitor's anonymous session could not be opened; retrying is always the visitor's choice. */
export function SessionFailedPage({ onRetry }: SessionFailedOptions): HTMLElement {
  const page = render(html`
    <section class="status-page" role="alert" aria-labelledby="session-failed-title">
      <h1 id="session-failed-title" class="status-title">No se pudo abrir el tablero</h1>
      <p>No hay conexión con el servidor o el acceso de invitados está desactivado.</p>
      <div class="status-actions">
        <button class="btn btn-primary" type="button" data-action="retry">Reintentar</button>
      </div>
    </section>
  `);
  on(page, { retry: () => onRetry() });
  return page;
}

/** Shown when the visitor's board could not be loaded; offers a fresh start with a new workspace. */
export function LoadFailedPage({ message, onRetry, onRestart }: LoadFailedOptions): HTMLElement {
  const page = render(html`
    <section class="status-page" role="alert">
      <h1 class="status-brand">Kanbam</h1>
      <h2 class="status-title">No se pudo cargar tu tablero</h2>
      <p>${message}</p>
      <div class="status-actions">
        <button class="btn btn-primary" type="button" data-action="retry">Reintentar</button>
        <button class="btn btn-ghost" type="button" data-action="restart">Empezar de nuevo</button>
      </div>
    </section>
  `);
  on(page, { retry: () => onRetry(), restart: () => onRestart() });
  return page;
}
