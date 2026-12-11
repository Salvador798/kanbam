import { html, render } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';

/**
 * Loading placeholders, usable anywhere. A placeholder stands in for content that is NOT known yet:
 * render what is known for real, skeleton the rest, and size every placeholder after the text or
 * control it replaces (em / lh / ch) so it takes the same box and about the same ink.
 *
 * ```ts
 * loadingRegion(html`<h2>${title}</h2>${skeletonText(2, ['100%', '60%'])}`, { label: 'Cargando notas…' });
 * ```
 */

export type SkeletonShape = 'text' | 'pill' | 'circle' | 'block';

export interface SkeletonOptions {
  /** `text` (default): one line of text; `pill`: chip or badge; `circle`: avatar, dot; `block`: panel, tile. */
  readonly shape?: SkeletonShape;
  /** A CSS length (`60%`, `6em`, `120px`); default: the full width. */
  readonly width?: string;
  /** A CSS length; default: the shape's own (text and pill follow the line height, block is 4rem). */
  readonly height?: string;
  readonly className?: string;
}

/** Only plain lengths reach the style attribute: a size can never smuggle in other CSS. */
const LENGTH = /^\d*\.?\d+(?:%|px|em|rem|ch|lh)$/;

function sizeVar(name: '--sk-w' | '--sk-h', value: string | undefined): string {
  if (value === undefined) return '';
  if (!LENGTH.test(value)) throw new RangeError(`skeleton: "${value}" is not a CSS length (e.g. 60%, 6em).`);
  return `${name}: ${value};`;
}

/** One shimmering placeholder; purely decorative, so it is hidden from assistive tech. */
export function skeleton({ shape = 'text', width, height, className = '' }: SkeletonOptions = {}): Template {
  const size = sizeVar('--sk-w', width) + sizeVar('--sk-h', height);
  return html`<span class="skeleton skeleton--${shape} ${className}" style="${size}" aria-hidden="true"></span>`;
}

/**
 * `lines` text lines stacked in a block, each as tall as a line of the surrounding text.
 * `widths[i]` sizes line `i` (the last one repeats); by default every line is full and the last is shorter.
 */
export function skeletonText(lines: number, widths: readonly string[] = []): Template {
  const width = (index: number): string =>
    widths[index] ?? widths[widths.length - 1] ?? (lines > 1 && index === lines - 1 ? '60%' : '100%');
  return html`${Array.from({ length: lines }, (_, index) => skeleton({ width: width(index) }))}`;
}

export interface LoadingRegionOptions {
  /** Announced to screen readers; sighted users only see the placeholders. */
  readonly label?: string;
  readonly className?: string;
}

/**
 * Busy wrapper: `aria-busy`, a hidden "Cargando…" status, and the content `inert` so nothing in it
 * can be focused or clicked while it is only a preview. The wrappers take no box of their own
 * (`display: contents`), so the content lays out exactly where the loaded content will.
 */
export function loadingRegion(content: Template, { label = 'Cargando…', className = '' }: LoadingRegionOptions = {}): HTMLElement {
  return render(html`
    <div class="skeleton-region ${className}" aria-busy="true">
      <span class="visually-hidden" role="status">${label}</span>
      <div class="skeleton-content" inert>${content}</div>
    </div>
  `);
}
