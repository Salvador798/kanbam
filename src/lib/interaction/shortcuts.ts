export type ShortcutAction =
  | 'new-task'
  | 'focus-search'
  | 'undo'
  | 'redo'
  | 'close'
  | 'command-palette'
  | 'select-all'
  | 'clear-selection';

/** Elements marked with this attribute are the board/list region where Ctrl+A selects cards. */
export const COLLECTION_SELECTOR = '[data-shortcut-collection]';

export interface ShortcutEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly targetTagName: string;
  readonly targetIsContentEditable: boolean;
  /** True while a modal dialog is open: every shortcut except Escape is ignored. */
  readonly isModalOpen?: boolean;
  /** True when the focused element is inside the board/list region (enables `select-all`). */
  readonly targetInCollection?: boolean;
  /** True when at least one card is selected (Escape then clears the selection). */
  readonly hasSelection?: boolean;
}

const TEXT_ENTRY_TAGS: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isTextEntry(event: ShortcutEventLike): boolean {
  return event.targetIsContentEditable || TEXT_ENTRY_TAGS.has(event.targetTagName.toUpperCase());
}

function resolveCommand(event: ShortcutEventLike): ShortcutAction | null {
  if (event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) {
    return null;
  }
  const key = event.key.toLowerCase();
  if (key === 'k') {
    return 'command-palette';
  }
  return key === 'a' && event.targetInCollection === true ? 'select-all' : null;
}

function resolveHistory(event: ShortcutEventLike): ShortcutAction | null {
  if (event.altKey) {
    return null;
  }
  const key = event.key.toLowerCase();
  if (key === 'z' && (event.ctrlKey || event.metaKey)) {
    return event.shiftKey ? 'redo' : 'undo';
  }
  if (key === 'y' && event.ctrlKey && !event.shiftKey) {
    return 'redo';
  }
  return null;
}

function resolvePlain(event: ShortcutEventLike): ShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (event.key.toLowerCase() === 'n') {
    return 'new-task';
  }
  return event.key === '/' ? 'focus-search' : null;
}

export function resolveShortcut(event: ShortcutEventLike): ShortcutAction | null {
  const blocked = event.isModalOpen === true || isTextEntry(event);
  if (event.key === 'Escape') {
    return event.hasSelection === true && !blocked ? 'clear-selection' : 'close';
  }
  if (blocked) {
    return null;
  }
  return resolveCommand(event) ?? resolveHistory(event) ?? resolvePlain(event);
}

export type ShortcutHandlers = Partial<Record<ShortcutAction, () => void>>;

export interface KeydownTarget {
  addEventListener(type: 'keydown', listener: (event: KeyboardEvent) => void): void;
  removeEventListener(type: 'keydown', listener: (event: KeyboardEvent) => void): void;
}

export interface BindShortcutsOptions {
  /** Whether a card selection exists right now. */
  readonly hasSelection?: () => boolean;
  /** Selector of the board/list region; defaults to `COLLECTION_SELECTOR`. */
  readonly collectionSelector?: string;
}

function toEventLike(
  event: KeyboardEvent,
  isModalOpen: boolean,
  options: BindShortcutsOptions,
): ShortcutEventLike {
  const target = event.target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  } | null;
  const region = target?.closest?.(options.collectionSelector ?? COLLECTION_SELECTOR);
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    targetTagName: target?.tagName ?? '',
    targetIsContentEditable: target?.isContentEditable === true,
    isModalOpen,
    targetInCollection: region !== null && region !== undefined,
    hasSelection: options.hasSelection?.() === true,
  };
}

export function bindShortcuts(
  target: KeydownTarget,
  handlers: ShortcutHandlers,
  isModalOpen: () => boolean = () => false,
  options: BindShortcutsOptions = {},
): () => void {
  const listener = (event: KeyboardEvent): void => {
    const modal = isModalOpen();
    const action = resolveShortcut(toEventLike(event, modal, options));
    const handler = action === null ? undefined : handlers[action];
    if (handler) {
      // a <dialog> closes itself on Escape and must not be preventDefault-ed
      if (!(modal && event.key === 'Escape')) event.preventDefault();
      handler();
    }
  };
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}
