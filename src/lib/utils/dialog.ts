/**
 * Animated close for modal `<dialog>`s. CSS styles `[data-closing]` as the exit state (opacity,
 * transform, backdrop); this helper keeps the dialog open until that transition finishes, then
 * calls `close()`. It works in every browser because it never relies on animating `display` or
 * `overlay`.
 */

export interface CloseDialogOptions {
  /** Defaults to the `prefers-reduced-motion` media query. */
  readonly reducedMotion?: boolean;
}

/** Slack added to the measured duration before the timeout fallback gives up waiting. */
const TIMEOUT_SLACK_MS = 50;
/** Used when the browser cannot report how long the running animation lasts. */
const UNKNOWN_DURATION_MS = 250;

const pending = new WeakMap<HTMLDialogElement, () => void>();

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Longest end time (ms) among the dialog's running animations, or null when none is running. */
function runningDuration(dialog: HTMLDialogElement): number | null {
  if (typeof dialog.getAnimations !== 'function') return null;
  const animations = dialog.getAnimations();
  if (animations.length === 0) return null;
  const ends = animations.map((animation) => {
    const end = animation.effect?.getComputedTiming().endTime;
    return typeof end === 'number' && Number.isFinite(end) ? end : UNKNOWN_DURATION_MS;
  });
  return Math.max(...ends);
}

export function isClosing(dialog: HTMLDialogElement): boolean {
  return pending.has(dialog);
}

/** Aborts a pending animated close (the dialog is being reopened). Returns true if one was pending. */
export function cancelClosing(dialog: HTMLDialogElement): boolean {
  const abort = pending.get(dialog);
  if (abort === undefined) return false;
  abort();
  return true;
}

/** Idempotent. Closes at once without motion; otherwise waits for the exit transition. */
export function closeDialog(dialog: HTMLDialogElement, options: CloseDialogOptions = {}): void {
  if (!dialog.open || pending.has(dialog)) return;

  const reduced = options.reducedMotion ?? prefersReducedMotion();
  dialog.setAttribute('data-closing', '');
  // reading the animations flushes style, so the exit transition has started by now
  const duration = reduced ? null : runningDuration(dialog);
  if (duration === null) {
    dialog.close();
    dialog.removeAttribute('data-closing');
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (): void => {
    clearTimeout(timer);
    dialog.removeEventListener('transitionend', onEnd);
    dialog.removeEventListener('animationend', onEnd);
    pending.delete(dialog);
  };
  const onEnd = (event: Event): void => {
    if (event.target !== dialog) return;
    finish();
  };
  const finish = (): void => {
    settle();
    // close first, then drop the marker, so the dialog never flashes back to its open look
    if (dialog.open) dialog.close();
    dialog.removeAttribute('data-closing');
  };

  pending.set(dialog, () => {
    settle();
    dialog.removeAttribute('data-closing');
  });
  dialog.addEventListener('transitionend', onEnd);
  dialog.addEventListener('animationend', onEnd);
  timer = setTimeout(finish, duration + TIMEOUT_SLACK_MS);
}

/** Opens the dialog unless it is already open (e.g. a close that was just cancelled). */
export function showDialog(dialog: HTMLDialogElement): void {
  if (!dialog.open) dialog.showModal();
}

/** Escape fires `cancel`; swallow the native instant close and run the animated one instead. */
export function closeOnEscape(dialog: HTMLDialogElement): void {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog(dialog);
  });
}
