import { createSvg, drawXLabels, drawYAxis } from './axes.ts';
import type { Margins } from './axes.ts';
import { makeChart } from './chart.ts';
import type { Explorer, FrameView, LegendItem } from './frame.ts';
import {
  formatDay,
  formatDayYear,
  formatDays,
  formatNumber,
  linearScale,
  niceTicks,
  parseIsoDay,
  percentile,
  separateLabels,
  timeTicks,
} from './scales.ts';
import { svgEl, svgText } from './svg.ts';
import type { Chart, CycleTimeData, CycleTimePercentiles } from './types.ts';
import { CHART_META } from './chart-meta.ts';

const HEIGHT = CHART_META.cycle.plotHeight;
const HIT_RADIUS = 28;
const KEY: LegendItem = { label: 'Tarjeta completada', color: 'var(--chart-series-1)', shape: 'circle' };

function percentilesOf(data: CycleTimeData): CycleTimePercentiles {
  if (data.percentiles !== undefined) return data.percentiles;
  const values = data.cards.map((c) => c.days);
  return { p50: percentile(values, 50) ?? 0, p85: percentile(values, 85) ?? 0, p95: percentile(values, 95) ?? 0 };
}

function build(data: CycleTimeData, width: number): FrameView | null {
  const cards = data.cards
    .map((card) => ({ card, day: parseIsoDay(card.completedAt) }))
    .filter((c) => !Number.isNaN(c.day))
    .sort((a, b) => a.day - b.day || a.card.days - b.card.days);
  if (cards.length === 0) return null;

  const pcts = percentilesOf(data);
  const lines = [
    { name: 'P50', value: pcts.p50 },
    { name: 'P85', value: pcts.p85 },
    { name: 'P95', value: pcts.p95 },
  ];
  const m: Margins = { top: 20, right: 84, bottom: 28, left: 40 };
  const plotW = width - m.left - m.right;
  const baseY = HEIGHT - m.bottom;
  const yTicks = niceTicks(0, Math.max(...cards.map((c) => c.card.days), pcts.p95), 5, false, 1);
  const yScale = linearScale([yTicks.min, yTicks.max], [baseY, m.top]);
  const first = cards[0]?.day ?? 0;
  const lastDay = cards[cards.length - 1]?.day ?? 0;
  const pad = first === lastDay ? 3 : Math.max(1, (lastDay - first) * 0.03);
  const d0 = first - pad;
  const d1 = lastDay + pad;
  const xScale = linearScale([d0, d1], [m.left, m.left + plotW]);

  const svg = createSvg(width, HEIGHT);
  drawYAxis(svg, yTicks.ticks, yScale, m, width, formatNumber, 'días');
  drawXLabels(
    svg,
    timeTicks(Math.ceil(d0), Math.floor(d1), Math.max(2, Math.floor(plotW / 72))).map((d) => ({ x: xScale.scale(d), label: formatDay(d) })),
    baseY + 18,
  );

  const refLayer = svgEl('g', { class: 'chart-refs' });
  const lineYs = lines.map((l) => yScale.scale(l.value));
  const labelYs = separateLabels(lineYs, 13, [m.top + 4, baseY - 4]);
  lines.forEach((l, i) => {
    const y = lineYs[i] ?? 0;
    const labelY = labelYs[i] ?? y;
    const right = m.left + plotW;
    refLayer.append(
      svgEl('line', { class: 'chart-ref', x1: m.left, x2: right, y1: y, y2: y }),
      svgEl('line', { class: 'chart-ref', x1: right, x2: right + 6, y1: y, y2: labelY }),
      svgText(`${l.name} · ${formatDays(l.value, true)}`, { class: 'chart-label', x: right + 10, y: labelY, dy: '0.32em' }),
    );
  });
  svg.append(refLayer);

  const dotLayer = svgEl('g', { class: 'chart-dots' });
  const pts = cards.map(({ card, day }) => ({ x: xScale.scale(day), y: yScale.scale(card.days) }));
  const dots = pts.map((p) => {
    const dot = svgEl('circle', { class: 'chart-dot', cx: p.x, cy: p.y, r: 4 });
    dotLayer.append(dot);
    return dot;
  });
  svg.append(dotLayer);

  const explorer: Explorer = {
    count: cards.length,
    locate: (x, y) => {
      let best = -1;
      let bestD = HIT_RADIUS;
      pts.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    },
    anchor: (i) => pts[i] ?? { x: 0, y: 0 },
    content: (i) => {
      const entry = cards[i];
      return {
        heading: entry?.card.title ?? '',
        rows: [
          { label: 'Ciclo', value: formatDays(entry?.card.days ?? 0), key: KEY },
          { label: 'Completada', value: formatDayYear(entry?.day ?? 0) },
        ],
      };
    },
    setActive: (i) => dots.forEach((d, k) => d.classList.toggle('is-active', k === i)),
  };

  return {
    svg,
    summary:
      `${cards.length} tarjetas completadas entre el ${formatDay(first)} y el ${formatDay(lastDay)}. ` +
      `Tiempo de ciclo: mediana ${formatDays(pcts.p50)}, percentil 85 ${formatDays(pcts.p85)}, percentil 95 ${formatDays(pcts.p95)}.`,
    legend: [KEY],
    headers: ['Tarjeta', 'Completada', 'Días de ciclo'],
    rows: [
      ...cards.map(({ card, day }) => [card.title, formatDayYear(day), formatNumber(card.days)]),
      ...lines.map((l) => [`Percentil ${l.name.slice(1)}`, '', formatNumber(l.value)]),
    ],
    explorer,
    hint: 'Usa las flechas izquierda y derecha para recorrer las tarjetas por fecha de finalización.',
  };
}

export function createCycleTimeChart(initial?: CycleTimeData): Chart<CycleTimeData> {
  const chart = makeChart<CycleTimeData>(
    {
      title: CHART_META.cycle.title,
      caption: CHART_META.cycle.caption,
      modifier: 'cycle-time',
    },
    build,
  );
  if (initial !== undefined) chart.update(initial);
  return chart;
}
