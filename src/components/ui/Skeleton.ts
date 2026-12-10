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

/** App frame around the board skeleton, shaped like the real one so nothing jumps when the board arrives. */
export function FrameSkeleton(content: HTMLElement): HTMLElement {
  const frame = render(html`
    <div class="app-frame">
      <div class="app-shell"></div>
    </div>
  `);
  frame.querySelector('.app-shell')?.append(content);
  return frame;
}
