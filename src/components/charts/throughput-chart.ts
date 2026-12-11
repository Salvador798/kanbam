import { createSvg, drawXLabels, drawYAxis } from './axes.ts';
import type { Margins } from './axes.ts';
import { makeChart } from './chart.ts';
import type { Explorer, FrameView, LegendItem } from './frame.ts';
import { bandScale, formatDay, formatDayYear, formatNumber, formatWeek, labelStride, linearScale, niceTicks, parseIsoDay } from './scales.ts';
import { roundedTopBar, svgEl, svgText } from './svg.ts';
import type { Chart, ThroughputData } from './types.ts';
import { CHART_META } from './chart-meta.ts';

const HEIGHT = CHART_META.throughput.plotHeight;
const BAR_MAX = 24;
const KEY: LegendItem = { label: 'Tarjetas completadas', color: 'var(--chart-series-1)', shape: 'swatch' };

function build(data: ThroughputData, width: number): FrameView | null {
  const days = data.weeks.map((w) => parseIsoDay(w.weekStart));
  if (data.weeks.length === 0 || days.some((d) => Number.isNaN(d))) return null;

  const m: Margins = { top: 20, right: 12, bottom: 28, left: 40 };
  const plotW = width - m.left - m.right;
  const baseY = HEIGHT - m.bottom;
  const counts = data.weeks.map((w) => w.count);
  const yTicks = niceTicks(0, Math.max(...counts), 4, true);
  const yScale = linearScale([yTicks.min, yTicks.max], [baseY, m.top]);
  const band = bandScale(data.weeks.length, [m.left, m.left + plotW], 0.3);
  const barW = Math.min(BAR_MAX, band.bandwidth);

  const svg = createSvg(width, HEIGHT);
  drawYAxis(svg, yTicks.ticks, yScale, m, width, formatNumber, 'tarjetas');

  const bars: SVGElement[] = [];
  const barLayer = svgEl('g', { class: 'chart-bars' });
  const max = Math.max(...counts);
  const lastIndex = counts.length - 1;
  counts.forEach((count, i) => {
    const h = baseY - yScale.scale(count);
    const x = band.center(i) - barW / 2;
    const y = yScale.scale(count);
    const bar = svgEl('path', { class: 'chart-bar', d: count > 0 ? roundedTopBar(x, y, barW, h, 4) : '' });
    bars.push(bar);
    barLayer.append(bar);
    if (count > 0 && (i === lastIndex || count === max)) {
      barLayer.append(svgText(formatNumber(count), { class: 'chart-value', x: band.center(i), y: y - 6, 'text-anchor': 'middle' }));
    }
  });
  svg.append(barLayer);

  const stride = labelStride(counts.length, band.step, 44);
  drawXLabels(
    svg,
    days.flatMap((d, i) => (i % stride === 0 ? [{ x: band.center(i), label: formatWeek(d) }] : [])),
    baseY + 18,
  );

  const explorer: Explorer = {
    count: counts.length,
    locate: (x, y) => (y < 0 || y > HEIGHT ? -1 : band.indexAt(x)),
    anchor: (i) => ({ x: band.center(i), y: Math.min(yScale.scale(counts[i] ?? 0), baseY - 24) }),
    content: (i) => {
      const start = days[i] ?? 0;
      return {
        heading: `${formatWeek(start)} · ${formatDay(start)} – ${formatDayYear(start + 6)}`,
        rows: [{ label: KEY.label, value: formatNumber(counts[i] ?? 0), key: KEY }],
      };
    },
    setActive: (i) => bars.forEach((b, k) => b.classList.toggle('is-active', k === i)),
  };

  const total = counts.reduce((s, c) => s + c, 0);
  const bestIndex = counts.indexOf(max);
  return {
    svg,
    summary:
      `Tarjetas completadas por semana, de ${formatWeek(days[0] ?? 0)} a ${formatWeek(days[lastIndex] ?? 0)}: ` +
      `${formatNumber(total)} en total, máximo ${formatNumber(max)} en ${formatWeek(days[bestIndex] ?? 0)}, ` +
      `última semana ${formatNumber(counts[lastIndex] ?? 0)}.`,
    legend: [KEY],
    headers: ['Semana', 'Inicio', 'Tarjetas completadas'],
    rows: data.weeks.map((w, i) => [formatWeek(days[i] ?? 0), formatDayYear(days[i] ?? 0), formatNumber(w.count)]),
    explorer,
    hint: 'Usa las flechas izquierda y derecha para recorrer las semanas.',
  };
}

export function createThroughputChart(initial?: ThroughputData): Chart<ThroughputData> {
  const chart = makeChart<ThroughputData>(
    {
      title: CHART_META.throughput.title,
      caption: CHART_META.throughput.caption,
      modifier: 'throughput',
    },
    build,
  );
  if (initial !== undefined) chart.update(initial);
  return chart;
}
