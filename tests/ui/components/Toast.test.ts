import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToast } from '../../../src/components/ui/Toast.ts';

describe('createToast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks a toast shown while another is visible with data-swap', () => {
    const toast = createToast();
    toast.show('first');
    expect(toast.element.querySelector('.toast')?.hasAttribute('data-swap')).toBe(false);
    toast.show('second');
    const items = toast.element.querySelectorAll('.toast');
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain('second');
    expect(items[0]?.hasAttribute('data-swap')).toBe(true);
  });

  it('fades out on dismiss and removes the toast after 200ms', () => {
    const toast = createToast();
    toast.show('bye');
    toast.dismiss();
    const item = toast.element.querySelector('.toast');
    expect(item?.classList.contains('toast-leaving')).toBe(true);
    vi.advanceTimersByTime(199);
    expect(toast.element.querySelector('.toast')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(toast.element.querySelector('.toast')).toBeNull();
  });

  it('does not remove a newer toast when the leaving one is replaced', () => {
    const toast = createToast();
    toast.show('old');
    toast.dismiss();
    toast.show('new');
    vi.advanceTimersByTime(300);
    const item = toast.element.querySelector('.toast');
    expect(item?.textContent).toContain('new');
  });

  it('auto-dismisses after the default duration', () => {
    const toast = createToast();
    toast.show('timed');
    vi.advanceTimersByTime(3200 + 200);
    expect(toast.element.querySelector('.toast')).toBeNull();
  });
});
