import { HOME_HASH, VIEW_ROUTES, viewHash } from '../../app/router.ts';
import type { ResolvedRoute } from '../../app/router.ts';
import { html, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';

export interface Crumb {
  readonly label: string;
  /** Absent on the current page (the last crumb). */
  readonly href?: string;
}

export interface BreadcrumbHandle {
  readonly element: HTMLElement;
  sync(trail: readonly Crumb[]): void;
}

/** Inicio > board > view (or just Inicio on the dashboard) for a route. */
export function breadcrumbTrail(route: ResolvedRoute, boardName: string): readonly Crumb[] {
  if (route.kind === 'home') return [{ label: 'Inicio' }];
  if (route.kind === 'not-found') {
    return [{ label: 'Inicio', href: HOME_HASH }, { label: 'Página no encontrada' }];
  }
  return [
    { label: 'Inicio', href: HOME_HASH },
    { label: boardName, href: viewHash('board') },
    { label: VIEW_ROUTES[route.view].title },
  ];
}

function crumbTemplate(crumb: Crumb, isLast: boolean): Template {
  if (isLast) return html`<li class="breadcrumb-item" aria-current="page">${crumb.label}</li>`;
  return crumb.href === undefined
    ? html`<li class="breadcrumb-item">${crumb.label}</li>`
    : html`<li class="breadcrumb-item"><a href="${crumb.href}">${crumb.label}</a></li>`;
}

export function Breadcrumb(): BreadcrumbHandle {
  const nav = render(html`
    <nav class="breadcrumb" aria-label="Ruta"><ol class="breadcrumb-list"></ol></nav>
  `);
  const list = requireElement<HTMLElement>(nav, 'ol');
  return {
    element: nav,
    sync(trail) {
      list.replaceChildren(
        renderFragment(html`${trail.map((crumb, index) => crumbTemplate(crumb, index === trail.length - 1))}`),
      );
    },
  };
}
