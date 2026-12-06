/**
 * Declarative HTML for vanilla components: write markup in an `html` tagged template (data is
 * escaped automatically), turn it into DOM with `render`, and wire events with `on` through
 * `data-action` attributes and ONE delegated listener per component.
 *
 * Component pattern:
 *
 * ```ts
 * export function TaskCard({ task, onEdit }: TaskCardProps): HTMLElement {
 *   const card = render(html`
 *     <article class="task-card" data-task-id="${task.id}" tabindex="0">
 *       <h3 class="task-card__title">${task.title}</h3>
 *       <button type="button" data-action="edit">Editar</button>
 *     </article>
 *   `);
 *   on(card, { edit: () => onEdit(task.id) });
 *   return card;
 * }
 * ```
 *
 * Rules:
 * - Props object in, `HTMLElement` out (or `{ element, dispose }` when the component subscribes
 *   to a store).
 * - Order: markup first, then refs via `requireElement` (only to patch an element later), then
 *   events via `on`.
 * - Interpolate only inside text or QUOTED attribute values (`class="${x}"`), never in tag names,
 *   attribute names or unquoted values.
 * - Keep `data-action`, `data-role`, ids, classes, roles and aria attributes stable: tests and
 *   CSS rely on them.
 */

const TEMPLATE_BRAND = Symbol('html.template');
const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Opaque, already-safe markup produced by `html` or `unsafeHTML`. */
export interface Template {
  readonly [TEMPLATE_BRAND]: true;
  readonly markup: string;
}

function createTemplate(markup: string): Template {
  return { [TEMPLATE_BRAND]: true, markup };
}

function isTemplate(value: unknown): value is Template {
  return typeof value === 'object' && value !== null && TEMPLATE_BRAND in value;
}

/** Escapes `& < > " '`: safe in text nodes and inside quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/**
 * Inserts `trustedHtml` WITHOUT escaping. Use ONLY for content that is already sanitized
 * (for example the markdown renderer output or a static SVG), never for user data.
 */
export function unsafeHTML(trustedHtml: string): Template {
  return createTemplate(trustedHtml);
}

function renderValue(value: unknown): string {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  if (typeof value === 'string') return escapeHtml(value);
  if (typeof value === 'number') return escapeHtml(String(value));
  if (isTemplate(value)) return value.markup;
  if (Array.isArray(value)) return value.map(renderValue).join('');
  throw new TypeError(`html: cannot interpolate a value of type ${typeof value}.`);
}

/**
 * Tagged template. Interpolations: string/number are escaped; nested `Template`s are inserted
 * as-is; arrays are rendered item by item and joined; `null`, `undefined`, `false` AND `true`
 * render nothing (so `${cond && html`...`}` works); `unsafeHTML` is inserted raw. Anything else
 * (objects, functions, symbols) throws instead of leaking `[object Object]` into markup.
 */
export function html(strings: TemplateStringsArray, ...values: readonly unknown[]): Template {
  let markup = strings[0] ?? '';
  values.forEach((value, index) => {
    markup += renderValue(value) + (strings[index + 1] ?? '');
  });
  return createTemplate(markup);
}

/** Parses a template into a fragment (use for several root nodes). */
export function renderFragment(template: Template): DocumentFragment {
  const element = document.createElement('template');
  element.innerHTML = template.markup.trim();
  return element.content;
}

/** Parses a template with exactly one root element and returns it. */
export function render<T extends Element = HTMLElement>(template: Template): T {
  const fragment = renderFragment(template);
  const root = fragment.firstElementChild;
  if (root === null || fragment.childElementCount !== 1) {
    throw new Error(
      `render: the template must have exactly one root element (found ${fragment.childElementCount}).`,
    );
  }
  return root as unknown as T;
}

export type ActionHandler = (actionElement: HTMLElement, event: Event) => void;

const ACTIONS_ROOT_ATTRIBUTE = 'data-actions-root';

/**
 * Wires `data-action` elements to `handlers` with ONE delegated listener on `root`.
 * Actions inside a nested component that called `on` on its own root are ignored here, and
 * disabled controls never fire. Call it several times on the same root for different event types
 * (`'click'` by default; also `'change'`, `'input'`, `'submit'`, `'keydown'`). Returns a disposer.
 */
export function on(
  root: HTMLElement,
  handlers: Readonly<Record<string, ActionHandler>>,
  eventType = 'click',
): () => void {
  root.setAttribute(ACTIONS_ROOT_ATTRIBUTE, '');
  const listener = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const actionElement = target.closest<HTMLElement>('[data-action]');
    if (actionElement === null || !root.contains(actionElement)) return;
    if (actionElement.closest(`[${ACTIONS_ROOT_ATTRIBUTE}]`) !== root) return;
    if ('disabled' in actionElement && actionElement.disabled === true) return;
    const name = actionElement.dataset.action;
    if (name === undefined || !Object.hasOwn(handlers, name)) return;
    handlers[name]?.(actionElement, event);
  };
  root.addEventListener(eventType, listener);
  return () => root.removeEventListener(eventType, listener);
}
