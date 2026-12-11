import { createSvg, drawXLabels, drawYAxis } from './axes.ts';
import type { Margins } from './axes.ts';
import { makeChart } from './chart.ts';
import type { Explorer, FrameView, LegendItem } from './frame.ts';
import {
  foldRanges,
  formatDay,
  formatDayYear,
  formatNumber,
  linearScale,
  nearestIndex,
  niceTicks,
  parseIsoDay,
  rampSteps,
  stackSeries,
  timeTicks,
} from './scales.ts';
import { svgEl, svgText, truncate } from './svg.ts';
import type { CfdData, Chart } from './types.ts';
import { CHART_META } from './chart-meta.ts';

/** Ordered stages take a one-hue ordinal ramp; past this many bands neighbours blur, so columns are folded. */
const CFD_MAX_BANDS = 6;
const HEIGHT = CHART_META.cfd.plotHeight;
const DIRECT_LABEL_MAX = 4;

interface Band {
  readonly name: string;
  readonly step: number;
  readonly values: readonly number[];
}

function buildBands(data: CfdData): readonly Band[] {
  const groups = foldRanges(data.columns.length, CFD_MAX_BANDS);
  const steps = rampSteps(groups.length, CFD_MAX_BANDS);
  return groups.map((range, g) => {
    const cols = data.columns.slice(range.start, range.end + 1);
    const first = cols[0]?.name ?? '';
    const last = cols[cols.length - 1]?.name ?? '';
    return {
      name: cols.length > 1 ? `${first} – ${last}` : first,
      step: (steps[g] ?? 0) + 1,
      values: data.points.map((p) => cols.reduce((sum, c) => sum + (p.counts[c.id] ?? 0), 0)),
    };
  });
}

const legendOf = (band: Band): LegendItem => ({ label: band.name, color: `var(--chart-stage-${band.step})`, shape: 'swatch' });

function build(data: CfdData, width: number): FrameView | null {
  if (data.columns.length === 0 || data.points.length === 0) return null;
  const days = data.points.map((p) => parseIsoDay(p.date)).filter((d) => !Number.isNaN(d));
  if (days.length === 0 || days.length !== data.points.length) return null;

  const bands = buildBands(data);
  const direct = bands.length <= DIRECT_LABEL_MAX;
  const m: Margins = { top: 12, right: direct ? 104 : 16, bottom: 28, left: 40 };
  const plotW = width - m.left - m.right;
  const baseY = HEIGHT - m.bottom;

  const totals = days.map((_, i) => bands.reduce((s, b) => s + (b.values[i] ?? 0), 0));
  const yTicks = niceTicks(0, Math.max(...totals), 4, true);
  const yScale = linearScale([yTicks.min, yTicks.max], [baseY, m.top]);
  const single = days.length === 1;
  const d0 = Math.min(...days) - (single ? 1 : 0);
  const d1 = Math.max(...days) + (single ? 1 : 0);
  const xScale = linearScale([d0, d1], [m.left, m.left + plotW]);
  const xs = days.map((d) => xScale.scale(d));

  const svg = createSvg(width, HEIGHT);
  drawYAxis(svg, yTicks.ticks, yScale, m, width, formatNumber, 'tarjetas');

  // stack bottom-up with the last column at the base (done), so the entry column ends up on top
  const reversed = [...bands].reverse();
  const stacked = stackSeries(reversed.map((b) => b.values));
  const areas = svgEl('g', { class: 'chart-areas' });
  const labels = svgEl('g', { class: 'chart-direct-labels' });
  reversed.forEach((band, r) => {
    const pts = stacked[r] ?? [];
    const half = single ? 8 : 0;
    const top = pts.map((p, i) => `${(xs[i] ?? 0) + (i === 0 ? -half : 0)},${yScale.scale(p.y1)}`);
    if (single) top.push(`${(xs[0] ?? 0) + half},${yScale.scale(pts[0]?.y1 ?? 0)}`);
    const bottom = [...pts]
      .map((p, i) => `${(xs[i] ?? 0) + (i === 0 ? -half : 0)},${yScale.scale(p.y0)}`)
      .reverse();
    if (single) bottom.unshift(`${(xs[0] ?? 0) + half},${yScale.scale(pts[0]?.y0 ?? 0)}`);
    areas.append(svgEl('polygon', { class: `chart-area chart-stage-${band.step}`, points: [...top, ...bottom].join(' ') }));
    const lastPoint = pts[pts.length - 1];
    if (direct && lastPoint !== undefined && lastPoint.y1 - lastPoint.y0 > 0) {
      const mid = yScale.scale((lastPoint.y0 + lastPoint.y1) / 2);
      if (baseY - mid >= 0) {
        labels.append(
          svgText(truncate(band.name, 16), { class: 'chart-label', x: (xs[xs.length - 1] ?? 0) + 8 + half, y: mid, dy: '0.32em' }),
        );
      }
    }
  });
  svg.append(areas);

  const tickDays = timeTicks(d0, d1, Math.max(2, Math.floor(plotW / 72)));
  drawXLabels(svg, tickDays.map((d) => ({ x: xScale.scale(d), label: formatDay(d) })), baseY + 18);
  svg.append(labels);
  const crosshair = svgEl('line', { class: 'chart-crosshair', y1: m.top, y2: baseY, visibility: 'hidden' });
  svg.append(crosshair);

  const explorer: Explorer = {
    count: days.length,
    locate: (x, y) => (x < m.left - 6 || x > m.left + plotW + 6 || y < 0 || y > HEIGHT ? -1 : nearestIndex(xs, x)),
    anchor: (i) => ({ x: xs[i] ?? 0, y: m.top + 8 }),
    content: (i) => ({
      heading: formatDayYear(days[i] ?? 0),
      rows: [
        ...bands.map((b) => ({ label: b.name, value: formatNumber(b.values[i] ?? 0), key: legendOf(b) })),
        { label: 'Total', value: formatNumber(totals[i] ?? 0) },
      ],
    }),
    setActive: (i) => {
      if (i === null) crosshair.setAttribute('visibility', 'hidden');
      else {
        crosshair.setAttribute('x1', String(xs[i] ?? 0));
        crosshair.setAttribute('x2', String(xs[i] ?? 0));
        crosshair.setAttribute('visibility', 'visible');
      }
    },
  };

  const last = days.length - 1;
  const summary =
    `Flujo acumulado del ${formatDay(d0 + (single ? 1 : 0))} al ${formatDay(d1 - (single ? 1 : 0))}: ${formatNumber(totals[last] ?? 0)} tarjetas al final. ` +
    bands.map((b) => `${b.name}: ${formatNumber(b.values[last] ?? 0)}`).join('; ') +
    (data.columns.length > bands.length ? `. Las ${data.columns.length} columnas se agrupan en ${bands.length} bandas.` : '.');

  return {
    svg,
    summary,
    legend: bands.map(legendOf),
    headers: ['Fecha', ...data.columns.map((c) => c.name)],
    rows: data.points.map((p, i) => [formatDayYear(days[i] ?? 0), ...data.columns.map((c) => formatNumber(p.counts[c.id] ?? 0))]),
    explorer,
    hint: 'Usa las flechas izquierda y derecha para recorrer los días.',
  };
}

export function createCfdChart(initial?: CfdData): Chart<CfdData> {
  const chart = makeChart<CfdData>(
    {
      title: CHART_META.cfd.title,
      caption: CHART_META.cfd.caption,
      modifier: 'cfd',
    },
    build,
  );
  if (initial !== undefined) chart.update(initial);
  return chart;
}
