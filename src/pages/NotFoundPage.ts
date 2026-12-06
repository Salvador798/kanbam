import { html, render } from '../lib/html.ts';
import { requireElement } from '../lib/utils/dom.ts';

export interface NotFoundPageProps {
  readonly homeHash: string;
}

/** Shown for any hash that is not a known route; links back to the default view. */
export function NotFoundPage({ homeHash }: NotFoundPageProps): HTMLElement {
  const page = render(html`
    <section class="not-found" aria-labelledby="not-found-title">
      <h2 id="not-found-title">Página no encontrada</h2>
      <p>La dirección que abriste no existe en Kanbam.</p>
      <a class="btn btn-primary" data-role="back-home">Volver al tablero</a>
    </section>
  `);
  requireElement<HTMLAnchorElement>(page, '[data-role="back-home"]').setAttribute('href', homeHash);
  return page;
}
