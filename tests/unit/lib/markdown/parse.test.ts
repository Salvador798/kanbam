import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../../../src/lib/markdown/parse.ts';
import type { MdBlock, MdInline } from '../../../../src/lib/markdown/parse.ts';

const text = (value: string): MdInline => ({ type: 'text', value });
const para = (...children: MdInline[]): MdBlock => ({ type: 'paragraph', children });

describe('parseMarkdown blocks', () => {
  it('returns no blocks for empty or blank input', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('  \n\n \n')).toEqual([]);
  });

  it('splits paragraphs on blank lines', () => {
    expect(parseMarkdown('uno\n\ndos')).toEqual([para(text('uno')), para(text('dos'))]);
  });

  it('turns single newlines and trailing backslash into hard breaks', () => {
    expect(parseMarkdown('a  \nb\nc\\\nd')).toEqual([
      para(text('a'), { type: 'br' }, text('b'), { type: 'br' }, text('c'), { type: 'br' }, text('d')),
    ]);
  });

  it('parses fenced code with optional language kept as text', () => {
    expect(parseMarkdown('```ts\nconst a = **1**;\n```')).toEqual([
      { type: 'code', lang: 'ts', value: 'const a = **1**;' },
    ]);
    expect(parseMarkdown('```\nx\n```')).toEqual([{ type: 'code', lang: null, value: 'x' }]);
  });

  it('treats an unclosed fence as code until the end', () => {
    expect(parseMarkdown('```\nabc\ndef')).toEqual([{ type: 'code', lang: null, value: 'abc\ndef' }]);
  });

  it('parses blockquotes recursively', () => {
    expect(parseMarkdown('> hola\n> **x**')).toEqual([
      {
        type: 'quote',
        children: [para(text('hola'), { type: 'br' }, { type: 'strong', children: [text('x')] })],
      },
    ]);
  });

  it('parses unordered and ordered lists', () => {
    expect(parseMarkdown('- a\n* b')).toEqual([
      { type: 'list', ordered: false, items: [[para(text('a'))], [para(text('b'))]] },
    ]);
    expect(parseMarkdown('1. a\n2. b')).toEqual([
      { type: 'list', ordered: true, items: [[para(text('a'))], [para(text('b'))]] },
    ]);
  });

  it('supports one nesting level in lists', () => {
    expect(parseMarkdown('- a\n  - b\n  - c\n- d')).toEqual([
      {
        type: 'list',
        ordered: false,
        items: [
          [
            para(text('a')),
            { type: 'list', ordered: false, items: [[para(text('b'))], [para(text('c'))]] },
          ],
          [para(text('d'))],
        ],
      },
    ]);
  });

  it('keeps a hyphen without following space as a paragraph', () => {
    expect(parseMarkdown('-no')).toEqual([para(text('-no'))]);
  });

  it('a list interrupts a paragraph', () => {
    const blocks = parseMarkdown('intro\n- a');
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'list']);
  });
});

describe('parseMarkdown inline', () => {
  const inline = (source: string): readonly MdInline[] => {
    const [block] = parseMarkdown(source);
    if (block === undefined || block.type !== 'paragraph') {
      throw new Error('expected paragraph');
    }
    return block.children;
  };

  it('parses bold with ** and __', () => {
    expect(inline('**a** __b__')).toEqual([
      { type: 'strong', children: [text('a')] },
      text(' '),
      { type: 'strong', children: [text('b')] },
    ]);
  });

  it('parses italic with * and _', () => {
    expect(inline('*a* _b_')).toEqual([
      { type: 'em', children: [text('a')] },
      text(' '),
      { type: 'em', children: [text('b')] },
    ]);
  });

  it('nests emphasis', () => {
    expect(inline('**a *b***')).toEqual([
      { type: 'strong', children: [text('a '), { type: 'em', children: [text('b')] }] },
    ]);
  });

  it('does not italicize snake_case or spaced asterisks', () => {
    expect(inline('snake_case_name')).toEqual([text('snake_case_name')]);
    expect(inline('2 * 3 * 4')).toEqual([text('2 * 3 * 4')]);
  });

  it('parses inline code without interpreting its content', () => {
    expect(inline('usa `**x**` ya')).toEqual([text('usa '), { type: 'code', value: '**x**' }, text(' ya')]);
  });

  it('renders unclosed markers literally', () => {
    expect(inline('**abc')).toEqual([text('**abc')]);
    expect(inline('*abc')).toEqual([text('*abc')]);
    expect(inline('`abc')).toEqual([text('`abc')]);
    expect(inline('[abc](foo')).toEqual([text('[abc](foo')]);
  });

  it('handles backslash escapes', () => {
    expect(inline('\\*no\\* \\[x\\]')).toEqual([text('*no* [x]')]);
  });

  it('keeps raw HTML literal', () => {
    expect(inline('<b>hi</b> <script>alert(1)</script>')).toEqual([
      text('<b>hi</b> <script>alert(1)</script>'),
    ]);
    expect(inline('<img src=x onerror=alert(1)>')).toEqual([text('<img src=x onerror=alert(1)>')]);
  });

  it('parses safe links', () => {
    expect(inline('[web](https://example.com)')).toEqual([
      { type: 'link', href: 'https://example.com/', children: [text('web')] },
    ]);
    expect(inline('[m](mailto:a@b.co)')).toEqual([
      { type: 'link', href: 'mailto:a@b.co', children: [text('m')] },
    ]);
  });

  it('degrades links with unsafe urls to plain text', () => {
    expect(inline('[x](javascript:alert(1))')).toEqual([text('x')]);
    for (const url of ['javascript:alert(1)', 'data:text/html,x', '/rel']) {
      const nodes = inline(`[clic](${url})`);
      expect(nodes.some((n) => n.type === 'link')).toBe(false);
      expect(nodes[0]).toEqual(text('clic'));
    }
  });

  it('keeps a link with whitespace in the target literal (no link)', () => {
    const nodes = inline('[clic](java\tscript:x)');
    expect(nodes.some((n) => n.type === 'link')).toBe(false);
  });

  it('autolinks bare https urls and trims trailing punctuation', () => {
    expect(inline('ver https://example.com/a. fin')).toEqual([
      text('ver '),
      { type: 'link', href: 'https://example.com/a', children: [text('https://example.com/a')] },
      text('. fin'),
    ]);
  });

  it('does not autolink inside link text or inline code', () => {
    const nodes = inline('[https://a.com](https://b.com) `https://c.com`');
    expect(nodes.filter((n) => n.type === 'link')).toHaveLength(1);
  });
});

describe('parseMarkdown limits', () => {
  it('truncates input beyond the cap', () => {
    const blocks = parseMarkdown('a'.repeat(50_000));
    const [block] = blocks;
    expect(block?.type).toBe('paragraph');
    if (block?.type === 'paragraph') {
      const [node] = block.children;
      expect(node?.type === 'text' && node.value.length).toBe(20_000);
    }
  });

  it.each([
    ['stars', '*a '.repeat(3300)],
    ['double stars', '**a *b '.repeat(2800)],
    ['underscores', '_a '.repeat(3300)],
    ['brackets', '['.repeat(9000) + ']'],
    ['link openers', '[a](b '.repeat(3300)],
    ['backticks', '`a '.repeat(3300)],
    ['nested quotes', '> '.repeat(9000) + 'x'],
    ['nested emphasis', '*'.repeat(10_000)],
    ['deep list', Array.from({ length: 2000 }, (_, i) => ' '.repeat(i % 40) + '- x').join('\n')],
    ['autolinks', 'https://a.b/'.repeat(1600)],
  ])('stays fast on adversarial input: %s', (_name, source) => {
    const started = performance.now();
    parseMarkdown(source);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('caps nesting depth', () => {
    const depth = (blocks: readonly MdBlock[]): number =>
      blocks.reduce((max, b) => (b.type === 'quote' ? Math.max(max, 1 + depth(b.children)) : max), 0);
    expect(depth(parseMarkdown('> '.repeat(500) + 'x'))).toBeLessThanOrEqual(4);
  });
});
