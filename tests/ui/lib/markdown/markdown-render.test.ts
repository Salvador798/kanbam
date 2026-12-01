import { describe, expect, it } from 'vitest';
import { parseMarkdown, renderMarkdown } from '../../../../src/lib/markdown/index.ts';

function render(source: string): HTMLElement {
  const host = document.createElement('div');
  host.append(renderMarkdown(parseMarkdown(source), document));
  return host;
}

describe('renderMarkdown', () => {
  it('renders the supported syntax as semantic elements', () => {
    const host = render(
      '**b** *i* `c`\n\n> q\n\n- a\n- b\n\n1. x\n\n```js\nlet a;\n```\n\n[l](https://example.com)',
    );
    expect(host.querySelector('strong')?.textContent).toBe('b');
    expect(host.querySelector('em')?.textContent).toBe('i');
    expect(host.querySelector('p code')?.textContent).toBe('c');
    expect(host.querySelector('blockquote')?.textContent).toBe('q');
    expect(host.querySelectorAll('ul > li')).toHaveLength(2);
    expect(host.querySelectorAll('ol > li')).toHaveLength(1);
    expect(host.querySelector('pre > code')?.textContent).toBe('let a;');
  });

  it('adds hardened attributes to links', () => {
    const anchor = render('[l](https://example.com)').querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });

  it('keeps <b> and other raw HTML as literal text', () => {
    const host = render('<b>bold</b>');
    expect(host.querySelector('b')).toBeNull();
    expect(host.textContent).toBe('<b>bold</b>');
  });

  const attacks = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<iframe src="https://evil.test"></iframe>',
    '[x](javascript:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '[<img src=x onerror=alert(1)>](https://ok.test)',
    '**<script>alert(1)</script>**',
    '`<img src=x>`',
    '```\n<script>alert(1)</script>\n```',
    '> <iframe src=x></iframe>',
    '- <img src=x onerror=1>',
    'https://ok.test/"onmouseover="alert(1)',
    '![img](https://evil.test/x.png)',
  ];

  it.each(attacks)('never produces active elements or handlers: %s', (source) => {
    const host = render(source);
    expect(host.querySelector('script, img, iframe, object, embed, style, form, svg')).toBeNull();
    for (const el of Array.from(host.querySelectorAll('*'))) {
      for (const name of el.getAttributeNames()) {
        expect(name.startsWith('on')).toBe(false);
      }
    }
    for (const anchor of Array.from(host.querySelectorAll('a'))) {
      expect(anchor.getAttribute('href') ?? '').toMatch(/^(https?:|mailto:)/);
    }
  });

  it('degrades unsafe links to their text', () => {
    const host = render('[clic](javascript:alert(1))');
    expect(host.querySelector('a')).toBeNull();
    expect(host.textContent).toContain('clic');
  });
});
