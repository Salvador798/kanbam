import { createSvg, drawXLabels, drawYAxis } from './axes.ts';
import type { Margins } from './axes.ts';
import { makeChart } from './chart.ts';
import type { Explorer, FrameView, LegendItem } from './frame.ts';
import { bandScale, formatDays, formatNumber, labelStride, linearScale, niceTicks, spreadOffsets } from './scales.ts';
import { svgEl, svgText, truncate } from './svg.ts';
import type { Chart, WipAgingData } from './types.ts';

const HEIGHT = 300;
const HIT_RADIUS = 28;
const DOT_GAP = 13;
const ACTIVE: LegendItem = { label: 'Activa', color: 'var(--chart-series-1)', shape: 'circle' };
const BLOCKED: LegendItem = { label: 'Bloqueada', color: 'var(--chart-series-2)', shape: 'diamond' };
const DIRECT_BLOCKED_MAX = 3;

const diamond = (x: number, y: number, r: number): string => `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`;

function build(data: WipAgingData, width: number): FrameView | null {
  const columnIndex = new Map(data.columns.map((c, i) => [c.id, i] as const));
  const cards = data.cards
    .filter((c) => columnIndex.has(c.columnId) && Number.isFinite(c.ageDays))
    .map((card) => ({ card, col: columnIndex.get(card.columnId) ?? 0 }))
    .sort((a, b) => a.col - b.col || a.card.ageDays - b.card.ageDays);
  if (cards.length === 0 || data.columns.length === 0) return null;

  const hasP85 = data.p85 !== undefined && Number.isFinite(data.p85);
  const m: Margins = { top: 20, right: hasP85 ? 84 : 16, bottom: 28, left: 40 };
  const plotW = width - m.left - m.right;
  const baseY = HEIGHT - m.bottom;
  const yTicks = niceTicks(0, Math.max(...cards.map((c) => c.card.ageDays), data.p85 ?? 0), 5, false, 1);
  const yScale = linearScale([yTicks.min, yTicks.max], [baseY, m.top]);
  const band = bandScale(data.columns.length, [m.left, m.left + plotW], 0.2);

  const svg = createSvg(width, HEIGHT);
  drawYAxis(svg, yTicks.ticks, yScale, m, width, formatNumber, 'días');

  const stride = labelStride(data.columns.length, band.step, 80);
  const maxChars = Math.max(4, Math.floor((band.step * stride) / 7));
  drawXLabels(
    svg,
    data.columns.flatMap((c, i) => (i % stride === 0 ? [{ x: band.center(i), label: truncate(c.name, maxChars) }] : [])),
    baseY + 18,
  );

  if (hasP85 && data.p85 !== undefined) {
    const y = yScale.scale(data.p85);
    const right = m.left + plotW;
    svg.append(
      svgEl('line', { class: 'chart-ref', x1: m.left, x2: right, y1: y, y2: y }),
      svgText(`P85 · ${formatDays(data.p85, true)}`, { class: 'chart-label', x: right + 8, y, dy: '0.32em' }),
    );
  }

  // spread dots that share a column so none overlap
  const pts: { x: number; y: number }[] = new Array(cards.length);
  const limit = Math.max(0, band.bandwidth / 2 - 8);
  data.columns.forEach((_, col) => {
    const idx = cards.flatMap((c, i) => (c.col === col ? [i] : []));
    const offsets = spreadOffsets(
      idx.map((i) => yScale.scale(cards[i]?.card.ageDays ?? 0)),
      DOT_GAP,
    );
    idx.forEach((cardIndex, k) => {
      const off = Math.max(-limit, Math.min(limit, offsets[k] ?? 0));
      pts[cardIndex] = { x: band.center(col) + off, y: yScale.scale(cards[cardIndex]?.card.ageDays ?? 0) };
    });
  });

  const layer = svgEl('g', { class: 'chart-dots' });
  const marks = cards.map(({ card }, i) => {
    const p = pts[i] ?? { x: 0, y: 0 };
    const mark = card.blocked
      ? svgEl('path', { class: 'chart-dot chart-dot--blocked', d: diamond(p.x, p.y, 6.5) })
      : svgEl('circle', { class: 'chart-dot', cx: p.x, cy: p.y, r: 5 });
    layer.append(mark);
    return mark;
  });
  const blockedCount = cards.filter((c) => c.card.blocked).length;
  if (blockedCount > 0 && blockedCount <= DIRECT_BLOCKED_MAX) {
    cards.forEach(({ card }, i) => {
      const p = pts[i];
      if (card.blocked && p !== undefined) {
        layer.append(svgText('Bloqueada', { class: 'chart-label chart-label--blocked', x: p.x + 11, y: p.y, dy: '0.32em' }));
      }
    });
  }
  svg.append(layer);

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
      const column = data.columns[entry?.col ?? 0]?.name ?? '';
      return {
        heading: entry?.card.title ?? '',
        rows: [
          { label: 'Antigüedad', value: formatDays(entry?.card.ageDays ?? 0), key: entry?.card.blocked ? BLOCKED : ACTIVE },
          { label: 'Columna', value: column },
          ...(entry?.card.blocked ? [{ label: 'Estado', value: 'Bloqueada' }] : []),
        ],
      };
    },
    setActive: (i) => marks.forEach((mk, k) => mk.classList.toggle('is-active', k === i)),
  };

  const oldest = cards.reduce((a, b) => (b.card.ageDays > a.card.ageDays ? b : a));
  return {
    svg,
    summary:
      `${cards.length} tarjetas en curso repartidas en ${data.columns.length} columnas; ${blockedCount} bloqueadas. ` +
      `La más antigua: «${oldest.card.title}» con ${formatDays(oldest.card.ageDays)} en ${data.columns[oldest.col]?.name ?? ''}.` +
      (hasP85 && data.p85 !== undefined ? ` Percentil 85 del tiempo de ciclo: ${formatDays(data.p85)}.` : ''),
    legend: [ACTIVE, BLOCKED],
    headers: ['Tarjeta', 'Columna', 'Antigüedad (días)', 'Estado'],
    rows: cards.map(({ card, col }) => [
      card.title,
      data.columns[col]?.name ?? '',
      formatNumber(card.ageDays),
      card.blocked ? 'Bloqueada' : 'Activa',
    ]),
    explorer,
    hint: 'Usa las flechas izquierda y derecha para recorrer las tarjetas por columna.',
  };
}

export function createWipAgingChart(initial?: WipAgingData): Chart<WipAgingData> {
  const chart = makeChart<WipAgingData>(
    {
      title: 'Antigüedad del trabajo en curso',
      caption: 'Días que lleva cada tarjeta abierta, por columna. Las bloqueadas se marcan con un rombo.',
      modifier: 'wip-aging',
    },
    build,
  );
  if (initial !== undefined) chart.update(initial);
  return chart;
}
