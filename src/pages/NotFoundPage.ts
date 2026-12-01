import { htmlToElement } from '../lib/utils/dom.ts';

/** Shown for any hash that is not a known route; links back to the default view. */
export function NotFoundPage({ homeHash }: { readonly homeHash: string }): HTMLElement {
  const section = htmlToElement(`
    <section class="not-found" aria-labelledby="not-found-title">
      <h2 id="not-found-title">Página no encontrada</h2>
      <p>La dirección que abriste no existe en Kanbam.</p>
      <a class="btn btn-primary" data-role="back-home">Volver al tablero</a>
    </section>
  `);
  section.querySelector<HTMLAnchorElement>('[data-role="back-home"]')?.setAttribute('href', homeHash);
  return section;
}
