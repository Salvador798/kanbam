import { sanitizeUrl } from './sanitize-url.ts';

export type MdInline =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'strong'; readonly children: readonly MdInline[] }
  | { readonly type: 'em'; readonly children: readonly MdInline[] }
  | { readonly type: 'code'; readonly value: string }
  | { readonly type: 'link'; readonly href: string; readonly children: readonly MdInline[] }
  | { readonly type: 'br' };

export type MdBlock =
  | { readonly type: 'paragraph'; readonly children: readonly MdInline[] }
  | { readonly type: 'code'; readonly lang: string | null; readonly value: string }
  | { readonly type: 'quote'; readonly children: readonly MdBlock[] }
  | { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly (readonly MdBlock[])[] };

export const MAX_MARKDOWN_LENGTH = 20_000;
const MAX_BLOCK_DEPTH = 3;
const MAX_INLINE_DEPTH = 4;
const MAX_TOKEN_SCAN = 2048;
const ESCAPABLE = '\\`*_[]()<>#+-.!{}|~"\'&:/=?@$%^;,';
const TRAILING_URL_PUNCTUATION = '.,;:!?\'")]*_';
const ALNUM = /[\p{L}\p{N}]/u;

const FENCE_OPEN = /^ {0,3}```+[ \t]*([^\s`]*)[ \t]*$/;
const FENCE_CLOSE = /^ {0,3}```+[ \t]*$/;
const LANG = /^[\w+#.-]{1,30}$/;
const QUOTE_LINE = /^ {0,3}>/;
const LIST_LINE = /^( *)([-*]|\d{1,9}\.)[ \t]+(\S.*)$/;

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function isWhitespace(ch: string): boolean {
  return ch === '' || ch.trim() === '';
}

function isAlnum(ch: string): boolean {
  return ch !== '' && ALNUM.test(ch);
}

interface InlineState {
  readonly src: string;
  readonly depth: number;
  readonly allowLinks: boolean;
}

/** Position from which a closer search for a marker is known to fail (keeps parsing linear). */
type FailMemo = Map<string, number>;

function findCloser(src: string, marker: string, start: number): number {
  const ch = marker.charAt(0);
  let pos = start;
  for (;;) {
    let k = src.indexOf(marker, pos);
    if (k === -1) {
      return -1;
    }
    pos = k + 1;
    if (k <= start || isWhitespace(src.charAt(k - 1))) {
      continue;
    }
    if (marker.length === 1) {
      if (src.charAt(k + 1) === ch || src.charAt(k - 1) === ch) {
        continue;
      }
    } else {
      while (src.charAt(k + 2) === ch) {
        k += 1;
      }
    }
    if (ch === '_' && isAlnum(src.charAt(k + marker.length))) {
      continue;
    }
    return k;
  }
}

function trimUrlEnd(url: string): string {
  let end = url.length;
  while (end > 0 && TRAILING_URL_PUNCTUATION.includes(url.charAt(end - 1))) {
    end -= 1;
  }
  return url.slice(0, end);
}

function scanAutolink(src: string, i: number): string | null {
  if (!src.startsWith('https://', i) && !src.startsWith('http://', i)) {
    return null;
  }
  if (isAlnum(src.charAt(i - 1))) {
    return null;
  }
  const limit = Math.min(src.length, i + MAX_TOKEN_SCAN + 1);
  let end = i;
  while (end < limit && !isWhitespace(src.charAt(end)) && src.charAt(end) !== '<') {
    end += 1;
  }
  return trimUrlEnd(src.slice(i, end));
}

/** Returns the index of the `)` closing a link target opened before `from`, or -1. */
function findLinkEnd(src: string, from: number): number {
  const limit = Math.min(src.length, from + MAX_TOKEN_SCAN);
  let depth = 1;
  for (let p = from; p < limit; p += 1) {
    const ch = src.charAt(p);
    if (isWhitespace(ch)) {
      return -1;
    }
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return p;
      }
    }
  }
  return -1;
}

function parseInlineNodes(state: InlineState): MdInline[] {
  const { src, depth, allowLinks } = state;
  const out: MdInline[] = [];
  const failed: FailMemo = new Map();
  let buf = '';
  let closeBracket = -2;
  let i = 0;

  const flush = (): void => {
    if (buf !== '') {
      out.push({ type: 'text', value: buf });
      buf = '';
    }
  };
  const nested = (text: string, links: boolean): MdInline[] =>
    depth >= MAX_INLINE_DEPTH
      ? [{ type: 'text', value: text }]
      : parseInlineNodes({ src: text, depth: depth + 1, allowLinks: links });

  while (i < src.length) {
    const ch = src.charAt(i);

    if (ch === '\\') {
      const next = src.charAt(i + 1);
      if (next === '\n') {
        flush();
        out.push({ type: 'br' });
        i += 2;
      } else if (next !== '' && ESCAPABLE.includes(next)) {
        buf += next;
        i += 2;
      } else {
        buf += ch;
        i += 1;
      }
    } else if (ch === '\n') {
      buf = buf.trimEnd();
      flush();
      out.push({ type: 'br' });
      i += 1;
    } else if (ch === '`') {
      const close = (failed.get('`') ?? Infinity) <= i ? -1 : src.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        out.push({ type: 'code', value: src.slice(i + 1, close) });
        i = close + 1;
      } else {
        if (close === -1) {
          failed.set('`', i);
        }
        buf += ch;
        i += 1;
      }
    } else if (ch === '*' || ch === '_') {
      const marker = src.charAt(i + 1) === ch ? ch + ch : ch;
      const start = i + marker.length;
      const openerOk =
        !isWhitespace(src.charAt(start)) && !(ch === '_' && isAlnum(src.charAt(i - 1)));
      const known = failed.get(marker);
      const close = openerOk && (known === undefined || start < known) ? findCloser(src, marker, start) : -1;
      if (close === -1) {
        if (openerOk) {
          failed.set(marker, Math.min(failed.get(marker) ?? start, start));
        }
        buf += marker;
        i = start;
      } else {
        flush();
        const children = nested(src.slice(start, close), allowLinks);
        out.push({ type: marker.length === 2 ? 'strong' : 'em', children });
        i = close + marker.length;
      }
    } else if (ch === '[' && allowLinks) {
      if (closeBracket !== -1 && closeBracket < i) {
        closeBracket = src.indexOf(']', i + 1);
      }
      const label = closeBracket;
      const linkEnd = label > i && src.charAt(label + 1) === '(' ? findLinkEnd(src, label + 2) : -1;
      if (linkEnd === -1) {
        buf += ch;
        i += 1;
      } else {
        flush();
        const href = sanitizeUrl(src.slice(label + 2, linkEnd));
        const children = nested(src.slice(i + 1, label), false);
        if (href === null) {
          out.push(...children);
        } else {
          out.push({ type: 'link', href, children });
        }
        i = linkEnd + 1;
      }
    } else if (ch === 'h' && allowLinks) {
      const token = scanAutolink(src, i);
      const href = token === null ? null : sanitizeUrl(token);
      if (token === null || href === null) {
        buf += ch;
        i += 1;
      } else {
        flush();
        out.push({ type: 'link', href, children: [{ type: 'text', value: token }] });
        i += token.length;
      }
    } else {
      buf += ch;
      i += 1;
    }
  }
  flush();
  return out;
}

function parseInline(text: string): readonly MdInline[] {
  return parseInlineNodes({ src: text.trimEnd(), depth: 0, allowLinks: true });
}

function startsBlock(line: string, depth: number): boolean {
  return (
    FENCE_OPEN.test(line) ||
    LIST_LINE.test(line) ||
    (depth < MAX_BLOCK_DEPTH && QUOTE_LINE.test(line))
  );
}

interface ListItemDraft {
  text: string;
  nested: string[];
}

function parseList(
  lines: readonly string[],
  start: number,
  allowNested: boolean,
  depth: number,
): { readonly block: MdBlock; readonly next: number } {
  const firstMatch = LIST_LINE.exec(lines[start] ?? '');
  const ordered = /^\d/.test(firstMatch?.[2] ?? '');
  const drafts: ListItemDraft[] = [];
  let j = start;
  for (; j < lines.length; j += 1) {
    const line = lines[j] ?? '';
    if (isBlank(line)) {
      break;
    }
    const match = LIST_LINE.exec(line);
    const current = drafts[drafts.length - 1];
    const indent = match?.[1]?.length ?? line.length - line.trimStart().length;
    if (match !== null && indent < 2) {
      if (/^\d/.test(match[2] ?? '') !== ordered) {
        break;
      }
      drafts.push({ text: match[3] ?? '', nested: [] });
    } else if (current === undefined || indent < 2) {
      break;
    } else if (match !== null && allowNested) {
      current.nested.push(line.trimStart());
    } else if (current.nested.length > 0) {
      current.nested.push(line.trimStart());
    } else {
      current.text += `\n${line.trim()}`;
    }
  }
  const items = drafts.map((draft): readonly MdBlock[] => {
    const blocks: MdBlock[] = [{ type: 'paragraph', children: parseInline(draft.text) }];
    if (draft.nested.length > 0) {
      blocks.push(...parseBlocks(draft.nested, depth, false));
    }
    return blocks;
  });
  return { block: { type: 'list', ordered, items }, next: j };
}

function parseBlocks(lines: readonly string[], depth: number, allowNested = true): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const fence = FENCE_OPEN.exec(line);
    if (isBlank(line)) {
      i += 1;
    } else if (fence !== null) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE.test(lines[i] ?? '')) {
        body.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      const rawLang = fence[1] ?? '';
      blocks.push({
        type: 'code',
        lang: LANG.test(rawLang) ? rawLang : null,
        value: body.join('\n'),
      });
    } else if (depth < MAX_BLOCK_DEPTH && QUOTE_LINE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE_LINE.test(lines[i] ?? '')) {
        body.push((lines[i] ?? '').replace(/^ {0,3}> ?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', children: parseBlocks(body, depth + 1) });
    } else if (LIST_LINE.test(line)) {
      const { block, next } = parseList(lines, i, allowNested, depth);
      blocks.push(block);
      i = next;
    } else {
      const body = [line];
      i += 1;
      while (i < lines.length && !isBlank(lines[i] ?? '') && !startsBlock(lines[i] ?? '', depth)) {
        body.push(lines[i] ?? '');
        i += 1;
      }
      blocks.push({ type: 'paragraph', children: parseInline(body.join('\n')) });
    }
  }
  return blocks;
}

/** Parses a safe Markdown subset into a typed AST. Raw HTML is never interpreted. */
export function parseMarkdown(source: string): MdBlock[] {
  const normalized = source.slice(0, MAX_MARKDOWN_LENGTH).replace(/\r\n?/g, '\n');
  return parseBlocks(normalized.split('\n'), 0);
}
