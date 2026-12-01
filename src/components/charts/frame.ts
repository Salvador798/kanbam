/* Shared chart chrome: figure, caption, legend, tooltip, keyboard/pointer explorer, table twin, empty state. */
import { htmlEl, svgEl } from './svg.ts';

export const EMPTY_TEXT = 'Aún no hay datos en este rango';
export const DEFAULT_WIDTH = 720;
export const MIN_WIDTH = 320;

export type KeyShape = 'swatch' | 'line' | 'circle' | 'diamond';

export interface LegendItem {
  readonly label: string;
  /** CSS colour value, normally `var(--chart-...)`. */
  readonly color: string;
  readonly shape: KeyShape;
}

export interface TooltipRow {
  readonly label: string;
  readonly value: string;
  readonly key?: LegendItem;
}

export interface TooltipContent {
  readonly heading: string;
  readonly rows: readonly TooltipRow[];
}

/** One navigable position (an x on a line chart, a bar, a dot). Pointer and keyboard share it. */
export interface Explorer {
  readonly count: number;
  /** Pixel position in plot coordinates -> index, or -1. */
  locate(x: number, y: number): number;
  /** Anchor of the tooltip for an index, in plot coordinates. */
  anchor(index: number): { readonly x: number; readonly y: number };
  content(index: number): TooltipContent;
  setActive(index: number | null): void;
}

export interface FrameView {
  readonly svg: SVGSVGElement;
  readonly summary: string;
  readonly legend: readonly LegendItem[];
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly explorer: Explorer | null;
  readonly hint: string;
}

export interface Frame {
  readonly element: HTMLElement;
  /** Width available to the svg, or 0 when not laid out yet. */
  availableWidth(): number;
  render(view: FrameView | null): void;
}

let uid = 0;

function keyEl(item: LegendItem, className: string): HTMLElement {
  const key = htmlEl('i', `${className} ${className}--${item.shape}`);
  key.style.setProperty('--key', item.color);
  key.setAttribute('aria-hidden', 'true');
  return key;
}

function buildTooltip(content: TooltipContent): HTMLElement[] {
  const head = htmlEl('div', 'chart-tooltip__head', content.heading);
  const rows = content.rows.map((row) => {
    const el = htmlEl('div', 'chart-tooltip__row');
    if (row.key !== undefined) el.append(keyEl(row.key, 'chart-key'));
    el.append(htmlEl('strong', 'chart-tooltip__value', row.value), htmlEl('span', 'chart-tooltip__label', row.label));
    return el;
  });
  return [head, ...rows];
}

export function createFrame(options: { title: string; caption: string; modifier: string }): Frame {
  const id = `chart-${++uid}`;
  const figure = htmlEl('figure', `chart chart--${options.modifier}`);

  const caption = htmlEl('figcaption', 'chart__caption');
  caption.append(htmlEl('strong', 'chart__title', options.title), htmlEl('span', 'chart__sub', options.caption));

  const plot = htmlEl('div', 'chart__plot');
  const overlay = htmlEl('div', 'chart__overlay');
  overlay.tabIndex = 0;
  overlay.setAttribute('role', 'group');
  const tooltip = htmlEl('div', 'chart-tooltip');
  tooltip.id = `${id}-tip`;
  tooltip.setAttribute('role', 'status');
  tooltip.hidden = true;
  plot.append(overlay, tooltip);

  const legend = htmlEl('ul', 'chart-legend');
  const empty = htmlEl('p', 'chart-empty', EMPTY_TEXT);
  empty.hidden = true;

  const foot = htmlEl('div', 'chart__foot');
  const toggle = htmlEl('button', 'chart-toggle', 'Ver datos');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', `${id}-table`);
  const tableWrap = htmlEl('div', 'chart__table');
  tableWrap.id = `${id}-table`;
  tableWrap.hidden = true;
  foot.append(toggle);

  toggle.addEventListener('click', () => {
    tableWrap.hidden = !tableWrap.hidden;
    toggle.setAttribute('aria-expanded', String(!tableWrap.hidden));
    toggle.textContent = tableWrap.hidden ? 'Ver datos' : 'Ocultar datos';
  });

  figure.append(caption, plot, legend, empty, foot, tableWrap);

  let explorer: Explorer | null = null;
  let svg: SVGSVGElement | null = null;
  let active: number | null = null;

  const scaleX = (): number => {
    const box = svg?.getBoundingClientRect().width ?? 0;
    const vb = svg?.viewBox.baseVal.width ?? 0;
    return box > 0 && vb > 0 ? box / vb : 1;
  };

  const hide = (): void => {
    active = null;
    explorer?.setActive(null);
    tooltip.hidden = true;
  };

  const show = (index: number): void => {
    if (explorer === null || index < 0 || index >= explorer.count) return hide();
    active = index;
    explorer.setActive(index);
    tooltip.replaceChildren(...buildTooltip(explorer.content(index)));
    tooltip.hidden = false;
    const { x, y } = explorer.anchor(index);
    const k = scaleX();
    const px = x * k;
    tooltip.classList.toggle('is-left', px > plot.clientWidth * 0.6);
    tooltip.style.left = `${Math.round(px)}px`;
    tooltip.style.top = `${Math.round(Math.max(0, y * k))}px`;
  };

  overlay.addEventListener('pointermove', (event) => {
    if (explorer === null) return;
    const rect = overlay.getBoundingClientRect();
    const k = scaleX();
    const index = explorer.locate((event.clientX - rect.left) / k, (event.clientY - rect.top) / k);
    if (index === -1) hide();
    else if (index !== active) show(index);
  });
  overlay.addEventListener('pointerleave', hide);
  overlay.addEventListener('focus', () => {
    if (active === null && explorer !== null && explorer.count > 0) show(0);
  });
  overlay.addEventListener('blur', hide);
  overlay.addEventListener('keydown', (event) => {
    if (explorer === null || explorer.count === 0) return;
    const last = explorer.count - 1;
    const from = active ?? 0;
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(last, from + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, from - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else if (event.key === 'Escape') {
      hide();
      return;
    }
    if (next === null) return;
    event.preventDefault();
    show(next);
  });

  function renderTable(headers: readonly string[], rows: readonly (readonly string[])[]): void {
    const table = htmlEl('table', 'chart-table');
    table.append(htmlEl('caption', 'chart-sr', `Datos: ${options.title}`));
    const headRow = htmlEl('tr');
    headers.forEach((h) => {
      const th = htmlEl('th', undefined, h);
      th.scope = 'col';
      headRow.append(th);
    });
    const thead = htmlEl('thead');
    thead.append(headRow);
    const tbody = htmlEl('tbody');
    for (const row of rows) {
      const tr = htmlEl('tr');
      row.forEach((cell, i) => {
        const td = htmlEl(i === 0 ? 'th' : 'td', undefined, cell);
        if (td instanceof HTMLTableCellElement && i === 0) td.scope = 'row';
        tr.append(td);
      });
      tbody.append(tr);
    }
    table.append(thead, tbody);
    tableWrap.replaceChildren(table);
  }

  function render(view: FrameView | null): void {
    hide();
    svg?.remove();
    svg = null;
    explorer = null;
    const hasData = view !== null;
    empty.hidden = hasData;
    plot.hidden = !hasData;
    foot.hidden = !hasData;
    if (!hasData) {
      legend.replaceChildren();
      legend.hidden = true;
      tableWrap.replaceChildren();
      tableWrap.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = 'Ver datos';
      return;
    }

    const titleEl = svgEl('title', { id: `${id}-title` });
    titleEl.textContent = options.title;
    const descEl = svgEl('desc', { id: `${id}-desc` });
    descEl.textContent = view.summary;
    view.svg.prepend(titleEl, descEl);
    view.svg.setAttribute('role', 'img');
    view.svg.setAttribute('aria-labelledby', `${id}-title ${id}-desc`);
    view.svg.classList.add('chart__svg');
    plot.prepend(view.svg);
    svg = view.svg;
    explorer = view.explorer;

    overlay.hidden = view.explorer === null;
    overlay.setAttribute('aria-label', `${options.title}. ${view.hint}`);
    overlay.setAttribute('aria-describedby', tooltip.id);

    legend.replaceChildren(
      ...view.legend.map((item) => {
        const li = htmlEl('li', 'chart-legend__item');
        li.append(keyEl(item, 'chart-key'), htmlEl('span', undefined, item.label));
        return li;
      }),
    );
    legend.hidden = view.legend.length < 2;
    renderTable(view.headers, view.rows);
  }

  return {
    element: figure,
    availableWidth: () => plot.clientWidth || figure.clientWidth || 0,
    render,
  };
}

/** Width to draw at: the measured width, a sane default before layout, never below MIN_WIDTH. */
export function drawWidth(frame: Frame): number {
  const w = frame.availableWidth();
  return w > 0 ? Math.max(MIN_WIDTH, w) : DEFAULT_WIDTH;
}
