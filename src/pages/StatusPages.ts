import { el } from '../lib/utils/dom.ts';

/** Shown when the Supabase environment variables are missing or invalid (there is no guest mode). */
export function ConfigErrorPage(): HTMLElement {
  return el(
    'section',
    { className: 'status-page', attrs: { role: 'alert' } },
    el('h1', { className: 'login-brand', text: 'Kanbam' }),
    el('h2', { className: 'login-title', text: 'Falta la configuración de Supabase' }),
    el('p', {
      text: 'Define VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY (clave publicable) en tu archivo .env y vuelve a iniciar la aplicación. Consulta .env.example.',
    }),
  );
}

export function LoadingPage(message = 'Cargando…'): HTMLElement {
  return el(
    'section',
    { className: 'status-page', attrs: { role: 'status', 'aria-live': 'polite' } },
    el('h1', { className: 'login-brand', text: 'Kanbam' }),
    el('p', { text: message }),
  );
}

export interface LoadFailedOptions {
  readonly message: string;
  readonly onRetry: () => void;
  readonly onSignOut: () => void;
}

/** Shown when the user's boards could not be loaded after signing in. */
export function LoadFailedPage({ message, onRetry, onSignOut }: LoadFailedOptions): HTMLElement {
  const retry = el('button', { className: 'btn btn-primary', text: 'Reintentar', attrs: { type: 'button' } });
  const signOut = el('button', { className: 'btn btn-ghost', text: 'Cerrar sesión', attrs: { type: 'button' } });
  retry.addEventListener('click', onRetry);
  signOut.addEventListener('click', onSignOut);
  return el(
    'section',
    { className: 'status-page', attrs: { role: 'alert' } },
    el('h1', { className: 'login-brand', text: 'Kanbam' }),
    el('h2', { className: 'login-title', text: 'No se pudieron cargar tus tableros' }),
    el('p', { text: message }),
    el('div', { className: 'status-actions' }, retry, signOut),
  );
}
