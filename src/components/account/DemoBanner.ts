import { html, on, render } from '../../lib/html.ts';

export interface DemoBannerOptions {
  readonly onSignIn: () => Promise<void> | void;
  readonly onRestart: () => Promise<void> | void;
}

export interface DemoBannerHandle {
  readonly element: HTMLElement;
}

const DISMISSED_KEY = 'kanbam.demoBannerDismissed';

/** Dismissal lasts the browser session; storage may be unavailable (private mode), then it only lasts the page. */
function isDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberDismissed(): void {
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // best effort: the banner is already hidden for this page
  }
}

/** Slim notice shown to anonymous demo visitors, with the way out (sign in) and a fresh start. */
export function DemoBanner({ onSignIn, onRestart }: DemoBannerOptions): DemoBannerHandle {
  const banner = render(html`
    <div class="demo-banner" role="region" aria-label="Aviso de demo">
      <p class="demo-banner-text">Estás viendo una demo. Tus cambios son privados y solo se ven desde este navegador.</p>
      <div class="demo-banner-actions">
        <button class="btn btn-ghost" type="button" data-action="demo-sign-in">Iniciar sesión</button>
        <button class="btn btn-ghost" type="button" data-action="demo-restart">Reiniciar demo</button>
        <button class="btn btn-ghost" type="button" data-action="demo-dismiss" aria-label="Cerrar aviso">×</button>
      </div>
    </div>
  `);
  banner.hidden = isDismissed();

  on(banner, {
    'demo-sign-in': () => void onSignIn(),
    'demo-restart': () => void onRestart(),
    'demo-dismiss': () => {
      banner.hidden = true;
      rememberDismissed();
    },
  });
  return { element: banner };
}
