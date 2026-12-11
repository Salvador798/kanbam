import type { FlowMetrics, MetricsRange, MetricsSummary } from '../../stores/index.ts';
import type { Board } from '../../domain/index.ts';
import type {
  CfdData,
  CycleTimeData,
  ThroughputData,
  WipAgingData,
} from './index.ts';

export type RangeOption = '14' | '30' | '90' | 'all';

export const RANGE_OPTIONS: readonly { readonly value: RangeOption; readonly label: string }[] = [
  { value: '14', label: 'Últimos 14 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
  { value: 'all', label: 'Todo el historial' },
];

export const DEFAULT_RANGE: RangeOption = '30';

/** What each chart card says under the chart, in display order (also drawn by the loading state). */
export const CHART_HELPS = {
  cfd: 'Muestra cuántas tarjetas hay en cada columna cada día; si una banda se ensancha, ahí se acumula trabajo.',
  throughput: 'Cuenta las tarjetas terminadas por semana; barras parejas indican un ritmo constante.',
  cycle:
    'Cada punto es una tarjeta terminada y los días que tardó desde que se empezó; las líneas marcan cuánto tardó la mayoría.',
  aging: 'Muestra cuántos días llevan en curso las tarjetas de cada columna; las más altas son las que más llevan esperando.',
} as const;

export const METRICS_NOTE = 'Las tarjetas migradas desde versiones anteriores no cuentan en los tiempos.';

const DAY_MS = 86_400_000;
const MAX_HISTORY_DAYS = 730;
const MISSING = '—';
const DELETED_TITLE = 'Tarjeta eliminada';

export const KPI_IDS = ['completed', 'cycle', 'throughput', 'wip', 'blocked'] as const;

export interface Kpi {
  readonly id: (typeof KPI_IDS)[number];
  readonly label: string;
  readonly value: string;
}

/** Spanish decimal comma, at most one decimal, no trailing ",0". */
function decimal(value: number): string {
  return (Math.round(value * 10) / 10).toString().replace('.', ',');
}

export function formatDays(days: number | null): string {
  if (days === null) return MISSING;
  if (days > 0 && days < 1) return '< 1 día';
  const rounded = Math.round(days * 10) / 10;
  return `${decimal(days)} ${rounded === 1 ? 'día' : 'días'}`;
}

/** What follows the number of the throughput tile, whatever the number is. */
export const PER_WEEK_UNIT = 'por semana';

export function formatPerWeek(perWeek: number): string {
  return `${decimal(perWeek)} ${PER_WEEK_UNIT}`;
}

export function rangeFor(option: RangeOption, now: Date, boardCreatedAt: string): MetricsRange {
  const to = now.toISOString();
  const earliest = now.getTime() - MAX_HISTORY_DAYS * DAY_MS;
  const fromMs =
    option === 'all'
      ? Math.max(earliest, Date.parse(boardCreatedAt) || earliest)
      : now.getTime() - Number(option) * DAY_MS;
  return { from: new Date(fromMs).toISOString(), to };
}

export function toCfdData(metrics: FlowMetrics): CfdData {
  return {
    columns: metrics.columns.map((column) => ({ id: column.id, name: column.title })),
    points: metrics.cfd.map((day) => ({ date: day.date, counts: day.counts })),
  };
}

export function toThroughputData(metrics: FlowMetrics): ThroughputData {
  return { weeks: metrics.throughput.map((week) => ({ weekStart: week.weekStart, count: week.count })) };
}

function percentile(metrics: FlowMetrics, p: number): number | null {
  return metrics.cyclePercentiles.find((entry) => entry.percentile === p)?.value ?? null;
}

export function toCycleTimeData(metrics: FlowMetrics, board: Board): CycleTimeData {
  const titles = new Map(board.tasks.map((task) => [task.id, task.title]));
  const cards = metrics.cycleTimes.map((sample) => ({
    id: sample.taskId,
    title: titles.get(sample.taskId) ?? DELETED_TITLE,
    completedAt: sample.completedAt,
    days: sample.days,
  }));
  const p50 = percentile(metrics, 50);
  const p85 = percentile(metrics, 85);
  const p95 = percentile(metrics, 95);
  if (p50 === null || p85 === null || p95 === null) return { cards };
  return { cards, percentiles: { p50, p85, p95 } };
}

export function toWipAgingData(metrics: FlowMetrics, board: Board): WipAgingData {
  const tasks = new Map(board.tasks.map((task) => [task.id, task]));
  const cards = metrics.wipAging.flatMap((group) =>
    group.tasks.map((item) => {
      const task = tasks.get(item.taskId);
      return {
        id: item.taskId,
        title: task?.title ?? DELETED_TITLE,
        columnId: group.columnId,
        ageDays: item.ageDays,
        blocked: task !== undefined && task.blocked !== null,
      };
    }),
  );
  const columns = metrics.columns
    .filter((column) => !column.isDone)
    .map((column) => ({ id: column.id, name: column.title }));
  const p85 = percentile(metrics, 85);
  return p85 === null ? { columns, cards } : { columns, cards, p85 };
}

/** Tile labels, in display order: static text, so the loading state can draw them before any value exists. */
export const KPI_LABELS: Readonly<Record<Kpi['id'], string>> = {
  completed: 'Terminadas',
  cycle: 'Tiempo de ciclo mediano',
  throughput: 'Terminadas por semana (últimas 4)',
  wip: 'Trabajo en curso',
  blocked: 'Bloqueadas',
};

export function toKpis(summary: MetricsSummary): readonly Kpi[] {
  const values: Readonly<Record<Kpi['id'], string>> = {
    completed: String(summary.completed),
    cycle: formatDays(summary.medianCycleDays),
    throughput: formatPerWeek(summary.throughputLast4Weeks / 4),
    wip: String(summary.wip),
    blocked: String(summary.blocked),
  };
  return KPI_IDS.map((id) => ({ id, label: KPI_LABELS[id], value: values[id] }));
}
