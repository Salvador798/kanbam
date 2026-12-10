import { html, render, type Template } from '../../lib/html.ts';

type Block = Template;

/** One shimmering placeholder block; purely decorative. */
export function skeletonBlock(className = ''): Block {
  return html`<span class="skeleton ${className}" aria-hidden="true"></span>`;
}

const repeat = (count: number, make: (index: number) => Block): Block[] =>
  Array.from({ length: count }, (_, index) => make(index));

/**
 * Wraps placeholder content in a busy region: screen readers get a hidden "Cargando…" status,
 * sighted users see only the blocks.
 */
function region(className: string, content: Block): HTMLElement {
  return render(html`
    <div class="skeleton-region ${className}" aria-busy="true">
      <span class="visually-hidden" role="status">Cargando…</span>
      ${content}
    </div>
  `);
}

/** Home dashboard shape: header with status line, board cards with a lane bar, and the due-date panels. */
export function DashboardSkeleton(): HTMLElement {
  return region(
    'skeleton-dashboard',
    html`
      <div class="skeleton-header">${skeletonBlock('skeleton-title')}${skeletonBlock('skeleton-button')}</div>
      ${skeletonBlock('skeleton-status')}
      <div class="skeleton-home-columns">
        <div class="skeleton-home-main">
          ${skeletonBlock('skeleton-heading')}
          <div class="skeleton-card-grid">
            ${repeat(
              4,
              () => html`
                <div class="skeleton-board-card" aria-hidden="true">
                  ${skeletonBlock('skeleton-line')}${skeletonBlock('skeleton-lane')}${skeletonBlock('skeleton-line skeleton-line-short')}
                </div>
              `,
            )}
          </div>
        </div>
        <div class="skeleton-home-aside">
          ${skeletonBlock('skeleton-heading')}
          <div class="skeleton-rows">${repeat(4, () => skeletonBlock('skeleton-row'))}</div>
        </div>
      </div>
    `,
  );
}

/** Board view shape: toolbar bar and four columns with card placeholders. */
export function BoardSkeleton(): HTMLElement {
  return region(
    'skeleton-board',
    html`
      ${skeletonBlock('skeleton-toolbar')}
      <div class="skeleton-columns">
        ${repeat(
          4,
          (index) => html`
            <div class="skeleton-column" aria-hidden="true">
              ${skeletonBlock('skeleton-column-title')}
              ${repeat(3 - (index % 2), () => skeletonBlock('skeleton-task'))}
            </div>
          `,
        )}
      </div>
    `,
  );
}

/** Metrics shape: KPI tiles and chart panels. */
export function MetricsSkeleton(): HTMLElement {
  return region(
    'skeleton-metrics',
    html`
      <div class="skeleton-kpis">${repeat(4, () => skeletonBlock('skeleton-kpi'))}</div>
      <div class="skeleton-charts">${repeat(4, () => skeletonBlock('skeleton-chart'))}</div>
    `,
  );
}

/** Sign-in card shape, for the session check. */
export function LoginSkeleton(): HTMLElement {
  return region(
    'skeleton-login',
    html`
      ${skeletonBlock('skeleton-title')}
      ${skeletonBlock('skeleton-field')}
      ${skeletonBlock('skeleton-field')}
      ${skeletonBlock('skeleton-button skeleton-button-wide')}
    `,
  );
}

/** App frame (sidebar column + main column) around a route-shaped skeleton. */
export function FrameSkeleton(content: HTMLElement, withSidebar: boolean): HTMLElement {
  const frame = render(html`
    <div class="app-frame ${withSidebar ? '' : 'app-frame-no-sidebar'}">
      ${withSidebar ? html`<div class="app-sidebar-slot skeleton-sidebar" aria-hidden="true">${skeletonBlock('skeleton-sidebar-block')}</div>` : ''}
      <div class="app-shell"></div>
    </div>
  `);
  frame.querySelector('.app-shell')?.append(content);
  return frame;
}
