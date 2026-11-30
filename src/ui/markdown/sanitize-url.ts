const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:']);
const MAX_URL_LENGTH = 2048;
// Control characters, whitespace and DEL anywhere in the url (defeats `java\tscript:` tricks).
const FORBIDDEN_CHARS = /[\u0000-\u0020\u007f-\u009f\u2028\u2029]/;
const HTTP_PREFIX = /^https?:\/\/[^/?#]/i;
const MAILTO_PREFIX = /^mailto:[^?#]/i;

/**
 * Returns a normalized, safe href or `null`. Only http(s) and mailto are allowed.
 * Anything else (javascript:, data:, relative, obfuscated, with credentials) yields `null`.
 */
export function sanitizeUrl(raw: string): string | null {
  const candidate = raw.trim();
  if (candidate === '' || candidate.length > MAX_URL_LENGTH || FORBIDDEN_CHARS.test(candidate)) {
    return null;
  }
  if (!HTTP_PREFIX.test(candidate) && !MAILTO_PREFIX.test(candidate)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  return parsed.href;
}
