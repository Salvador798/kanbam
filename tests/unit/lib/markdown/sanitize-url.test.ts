import { describe, expect, it } from 'vitest';
import { sanitizeUrl } from '../../../../src/lib/markdown/sanitize-url.ts';

describe('sanitizeUrl', () => {
  it.each([
    ['https://example.com', 'https://example.com/'],
    ['http://example.com/a?b=1#c', 'http://example.com/a?b=1#c'],
    ['  HTTPS://Example.com/x  ', 'https://example.com/x'],
    ['mailto:someone@example.com', 'mailto:someone@example.com'],
  ])('allows %s', (input, expected) => {
    expect(sanitizeUrl(input)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\u0000script:alert(1)',
    '\u0001javascript:alert(1)',
    'javascript&colon;alert(1)',
    'javascript&#58;alert(1)',
    '&#106;avascript:alert(1)',
    'jav&#x09;ascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://example.com',
    'blob:https://example.com/x',
    '//example.com',
    '/relative/path',
    'relative.html',
    '#anchor',
    'http:example.com',
    'http:///nohost',
    'https://',
    'https://user:pass@example.com',
    'https://exa mple.com',
    'https://example.com/\u0007',
    'mailto:',
    '',
    '   ',
    'https://example.com/' + 'a'.repeat(3000),
  ])('rejects %j', (input) => {
    expect(sanitizeUrl(input)).toBeNull();
  });
});
