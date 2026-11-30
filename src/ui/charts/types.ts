/* Plain data shapes consumed by the chart builders. Dates are ISO strings (YYYY-MM-DD). */

export interface ChartColumn {
  readonly id: string;
  readonly name: string;
}

export interface CfdPoint {
  readonly date: string;
  /** Cards sitting in each column on that day, keyed by column id. */
  readonly counts: Readonly<Record<string, number>>;
}

export interface CfdData {
  /** Columns in workflow order (first = entry, last = done). */
  readonly columns: readonly ChartColumn[];
  /** One point per day, ascending. */
  readonly points: readonly CfdPoint[];
}

export interface ThroughputWeek {
  /** ISO date of the Monday that starts the week. */
  readonly weekStart: string;
  readonly count: number;
}

export interface ThroughputData {
  readonly weeks: readonly ThroughputWeek[];
}

export interface CycleTimeCard {
  readonly id: string;
  readonly title: string;
  /** ISO date or timestamp of completion. */
  readonly completedAt: string;
  readonly days: number;
}

export interface CycleTimePercentiles {
  readonly p50: number;
  readonly p85: number;
  readonly p95: number;
}

export interface CycleTimeData {
  readonly cards: readonly CycleTimeCard[];
  /** Computed from the cards (nearest rank) when omitted. */
  readonly percentiles?: CycleTimePercentiles;
}

export interface AgingCard {
  readonly id: string;
  readonly title: string;
  readonly columnId: string;
  readonly ageDays: number;
  readonly blocked: boolean;
}

export interface WipAgingData {
  readonly columns: readonly ChartColumn[];
  readonly cards: readonly AgingCard[];
  /** 85th percentile cycle time, drawn as a reference line when provided. */
  readonly p85?: number;
}

export interface Chart<T> {
  readonly element: HTMLElement;
  update(data: T): void;
  /** Re-render with the container's current width. */
  resize(): void;
}
