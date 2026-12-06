import { describe, expect, it, vi } from 'vitest';
import { html, on, render, renderFragment, unsafeHTML } from '../../../../src/lib/html.ts';

describe('html', () => {
  it('keeps markup in text as text', () => {
    const el = render(html`<p>${'<img src=x onerror=alert(1)>'}</p>`);
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('cannot break out of a quoted attribute', () => {
    const el = render(html`<div title="${'" onmouseover="alert(1)'}">x</div>`);
    expect(el.hasAttribute('onmouseover')).toBe(false);
    expect(el.getAttribute('title')).toBe('" onmouseover="alert(1)');
    const single = render(html`<div title='${"' onclick='x"}'>x</div>`);
    expect(single.hasAttribute('onclick')).toBe(false);
  });

  it('does not double-escape nested templates and renders arrays', () => {
    const el = render(html`<ul>${['a & b', 'c'].map((t) => html`<li>${t}</li>`)}</ul>`);
    expect(el.querySelectorAll('li')).toHaveLength(2);
    expect(el.children[0]?.textContent).toBe('a & b');
    expect(el.innerHTML).toBe('<li>a &amp; b</li><li>c</li>');
  });

  it('renders null, undefined and booleans as nothing; numbers as text', () => {
    const el = render(html`<p>${null}${undefined}${false}${true}${0}</p>`);
    expect(el.textContent).toBe('0');
  });

  it('inserts unsafeHTML without escaping', () => {
    const el = render(html`<div>${unsafeHTML('<b>ok</b>')}</div>`);
    expect(el.querySelector('b')?.textContent).toBe('ok');
  });

  it('throws on objects', () => {
    expect(() => html`<p>${{} as unknown as string}</p>`).toThrow(TypeError);
  });

  it('render requires exactly one root; renderFragment accepts several', () => {
    expect(() => render(html``)).toThrow();
    expect(() => render(html`<a></a><b></b>`)).toThrow();
    expect(renderFragment(html`<a></a><b></b>`).childElementCount).toBe(2);
  });
});

describe('on', () => {
  it('dispatches the matching handler with element and event', () => {
    const root = render(html`<div><button data-action="go"><span id="in">x</span></button></div>`);
    const go = vi.fn();
    on(root, { go });
    root.querySelector<HTMLElement>('#in')?.click();
    expect(go).toHaveBeenCalledTimes(1);
    expect(go.mock.calls[0]?.[0]).toBe(root.querySelector('button'));
    expect(go.mock.calls[0]?.[1]).toBeInstanceOf(Event);
  });

  it('ignores actions of a nested component with its own on()', () => {
    const outer = render(html`<div><div id="inner"><button data-action="go">x</button></div></div>`);
    const inner = outer.querySelector<HTMLElement>('#inner');
    const outerGo = vi.fn();
    const innerGo = vi.fn();
    on(outer, { go: outerGo });
    if (inner) on(inner, { go: innerGo });
    outer.querySelector('button')?.click();
    expect(innerGo).toHaveBeenCalledTimes(1);
    expect(outerGo).not.toHaveBeenCalled();
  });

  it('ignores disabled buttons', () => {
    const root = render(html`<div><button data-action="go" disabled>x</button></div>`);
    const go = vi.fn();
    on(root, { go });
    root.querySelector('button')?.click();
    expect(go).not.toHaveBeenCalled();
  });

  it('supports several event types on one root and off() removes only its listener', () => {
    const root = render(html`<div><input data-action="edit" /><button data-action="go">x</button></div>`);
    const go = vi.fn();
    const edit = vi.fn();
    const off = on(root, { go });
    on(root, { edit }, 'input');
    off();
    root.querySelector('button')?.click();
    root.querySelector('input')?.dispatchEvent(new Event('input', { bubbles: true }));
    expect(go).not.toHaveBeenCalled();
    expect(edit).toHaveBeenCalledTimes(1);
  });
});
