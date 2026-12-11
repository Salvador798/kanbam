import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelClosing,
  closeDialog,
  closeOnEscape,
  isClosing,
  showDialog,
} from '../../../src/lib/utils/dialog.ts';
import { installDialogPolyfill } from '../../support/dialog.ts';

installDialogPolyfill();

/** Pretends a CSS transition of `duration` ms is running on the dialog once `data-closing` is set. */
function withRunningTransition(dialog: HTMLDialogElement, duration = 160): void {
  Object.defineProperty(dialog, 'getAnimations', {
    configurable: true,
    value: () => [{ effect: { getComputedTiming: () => ({ endTime: duration }) } }],
  });
}

function makeDialog(): HTMLDialogElement {
  const dialog = document.createElement('dialog');
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

describe('closeDialog', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('closes immediately when nothing is animating', () => {
    const dialog = makeDialog();
    closeDialog(dialog, { reducedMotion: false });
    expect(dialog.open).toBe(false);
    expect(dialog.hasAttribute('data-closing')).toBe(false);
  });

  it('closes immediately with reduced motion even if an animation is running', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog);
    closeDialog(dialog, { reducedMotion: true });
    expect(dialog.open).toBe(false);
  });

  it('marks the dialog as closing and closes after transitionend', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog);
    closeDialog(dialog, { reducedMotion: false });
    expect(dialog.open).toBe(true);
    expect(dialog.hasAttribute('data-closing')).toBe(true);
    expect(isClosing(dialog)).toBe(true);

    dialog.dispatchEvent(new Event('transitionend'));
    expect(dialog.open).toBe(false);
    expect(dialog.hasAttribute('data-closing')).toBe(false);
    expect(isClosing(dialog)).toBe(false);
  });

  it('ignores transitionend bubbling from descendants', () => {
    const dialog = makeDialog();
    const child = document.createElement('button');
    dialog.append(child);
    withRunningTransition(dialog);
    closeDialog(dialog, { reducedMotion: false });
    child.dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(dialog.open).toBe(true);
  });

  it('closes on animationend too', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog);
    closeDialog(dialog, { reducedMotion: false });
    dialog.dispatchEvent(new Event('animationend'));
    expect(dialog.open).toBe(false);
  });

  it('falls back to a timeout of duration + 50ms when no end event arrives', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog, 160);
    closeDialog(dialog, { reducedMotion: false });
    vi.advanceTimersByTime(209);
    expect(dialog.open).toBe(true);
    vi.advanceTimersByTime(1);
    expect(dialog.open).toBe(false);
  });

  it('is idempotent: a second call neither restarts the timer nor closes twice', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog, 160);
    const onClose = vi.fn();
    dialog.addEventListener('close', onClose);
    closeDialog(dialog, { reducedMotion: false });
    vi.advanceTimersByTime(100);
    closeDialog(dialog, { reducedMotion: false });
    vi.advanceTimersByTime(110);
    expect(dialog.open).toBe(false);
    closeDialog(dialog, { reducedMotion: false });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled by reopening while the exit animation runs', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog);
    closeDialog(dialog, { reducedMotion: false });
    expect(cancelClosing(dialog)).toBe(true);
    expect(dialog.hasAttribute('data-closing')).toBe(false);
    expect(isClosing(dialog)).toBe(false);

    dialog.dispatchEvent(new Event('transitionend'));
    vi.advanceTimersByTime(1000);
    expect(dialog.open).toBe(true);
  });

  it('cancelClosing reports false when nothing is closing', () => {
    expect(cancelClosing(makeDialog())).toBe(false);
  });

  it('does nothing for a dialog that is not open', () => {
    const dialog = document.createElement('dialog');
    expect(() => closeDialog(dialog, { reducedMotion: false })).not.toThrow();
    expect(isClosing(dialog)).toBe(false);
  });
});

describe('showDialog', () => {
  it('opens a closed dialog and is a no-op on an open one', () => {
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    const spy = vi.spyOn(dialog, 'showModal');
    showDialog(dialog);
    showDialog(dialog);
    expect(dialog.open).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('closeOnEscape', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('turns the native cancel into the animated close path', () => {
    const dialog = makeDialog();
    withRunningTransition(dialog);
    closeOnEscape(dialog);
    const event = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
    expect(isClosing(dialog)).toBe(true);
    dialog.dispatchEvent(new Event('transitionend'));
    expect(dialog.open).toBe(false);
  });
});
