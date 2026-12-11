import { describe, expect, it } from 'vitest';
import { loadingRegion, skeleton, skeletonText } from '../../../../src/components/ui/Skeleton.ts';
import { html, render } from '../../../../src/lib/html.ts';

const make = (template: ReturnType<typeof skeleton>): HTMLElement => render(template);

describe('skeleton', () => {
  it('is a decorative text placeholder by default', () => {
    const element = make(skeleton());
    expect(element.classList.contains('skeleton')).toBe(true);
    expect(element.classList.contains('skeleton--text')).toBe(true);
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });

  it.each(['text', 'pill', 'circle', 'block'] as const)('applies the %s shape modifier', (shape) => {
    expect(make(skeleton({ shape })).classList.contains(`skeleton--${shape}`)).toBe(true);
  });

  it('sizes through custom properties, and sets none without a size', () => {
    const sized = make(skeleton({ width: '60%', height: '1.5em' }));
    expect(sized.style.getPropertyValue('--sk-w')).toBe('60%');
    expect(sized.style.getPropertyValue('--sk-h')).toBe('1.5em');
    const bare = make(skeleton());
    expect(bare.style.getPropertyValue('--sk-w')).toBe('');
    expect(bare.style.getPropertyValue('--sk-h')).toBe('');
  });

  it('adds extra classes', () => {
    expect(make(skeleton({ className: 'extra' })).classList.contains('extra')).toBe(true);
  });

  it.each(['60', 'auto', '10px; color: red', 'calc(1px + 2px)', ''])('rejects "%s" as a size', (width) => {
    expect(() => skeleton({ width })).toThrow(RangeError);
  });
});

describe('skeletonText', () => {
  const lines = (template: ReturnType<typeof skeletonText>): HTMLElement[] => {
    const host = document.createElement('div');
    host.append(render(html`<div>${template}</div>`));
    return Array.from(host.querySelectorAll<HTMLElement>('.skeleton--text'));
  };
  const widths = (template: ReturnType<typeof skeletonText>): string[] =>
    lines(template).map((line) => line.style.getPropertyValue('--sk-w'));

  it('renders one line per count, the last one shorter by default', () => {
    expect(widths(skeletonText(3))).toEqual(['100%', '100%', '60%']);
    expect(widths(skeletonText(1))).toEqual(['100%']);
  });

  it('takes explicit widths per line and repeats the last one', () => {
    expect(widths(skeletonText(3, ['90%', '50%']))).toEqual(['90%', '50%', '50%']);
  });
});

describe('loadingRegion', () => {
  it('is a busy region with a screen-reader-only status', () => {
    const region = loadingRegion(html`<p>hola</p>`);
    expect(region.getAttribute('aria-busy')).toBe('true');
    const status = region.querySelector('.visually-hidden[role="status"]');
    expect(status?.textContent).toBe('Cargando…');
  });

  it('announces a custom label and keeps the class', () => {
    const region = loadingRegion(html`<p>hola</p>`, { label: 'Cargando notas…', className: 'mine' });
    expect(region.querySelector('[role="status"]')?.textContent).toBe('Cargando notas…');
    expect(region.classList.contains('mine')).toBe(true);
  });

  it('makes the content inert but keeps the status reachable by assistive tech', () => {
    const region = loadingRegion(html`<button type="button">x</button>`);
    const content = region.querySelector('.skeleton-content');
    expect(content?.hasAttribute('inert')).toBe(true);
    expect(content?.querySelector('button')).not.toBeNull();
    expect(content?.contains(region.querySelector('[role="status"]'))).toBe(false);
  });
});
