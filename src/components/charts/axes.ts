import type { LinearScale } from './scales.ts';
import { svgEl, svgText } from './svg.ts';

export interface Margins {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export function createSvg(width: number, height: number): SVGSVGElement {
  return svgEl('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', preserveAspectRatio: 'xMinYMin meet' });
}

/** Hairline horizontal gridlines with right-aligned tick labels; the first tick is the baseline. */
export function drawYAxis(
  parent: SVGElement,
  ticks: readonly number[],
  scale: LinearScale,
  margins: Margins,
  width: number,
  format: (value: number) => string,
  unit?: string,
): void {
  const group = svgEl('g', { class: 'chart-yaxis' });
  ticks.forEach((tick, i) => {
    const y = scale.scale(tick);
    group.append(
      svgEl('line', {
        class: i === 0 ? 'chart-baseline' : 'chart-grid',
        x1: margins.left,
        x2: width - margins.right,
        y1: y,
        y2: y,
      }),
      svgText(format(tick), { class: 'chart-tick', x: margins.left - 8, y, dy: '0.32em', 'text-anchor': 'end' }),
    );
  });
  if (unit !== undefined) {
    group.append(svgText(unit, { class: 'chart-tick chart-unit', x: margins.left - 8, y: margins.top - 10, 'text-anchor': 'end' }));
  }
  parent.append(group);
}

export function drawXLabels(
  parent: SVGElement,
  items: readonly { readonly x: number; readonly label: string }[],
  y: number,
): void {
  const group = svgEl('g', { class: 'chart-xaxis' });
  for (const item of items) {
    group.append(svgText(item.label, { class: 'chart-tick', x: item.x, y, 'text-anchor': 'middle' }));
  }
  parent.append(group);
}
