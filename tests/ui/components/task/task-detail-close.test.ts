import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTaskDetail } from '../../../../src/components/task/TaskDetail.ts';
import { createTestStore } from '../../../support/store.ts';

function mount() {
  const { store } = createTestStore([{ title: 'Alpha' }]);
  const detail = createTaskDetail({ store, toast: { show: vi.fn() }, announce: vi.fn() });
  document.body.replaceChildren(detail.element);
  const task = store.getColumnTasks('todo')[0];
  if (!task) throw new Error('missing task');
  // a running exit transition makes the close asynchronous, as in a real browser
  Object.defineProperty(detail.element, 'getAnimations', {
    configurable: true,
    value: () => [{ effect: { getComputedTiming: () => ({ endTime: 160 }) } }],
  });
  return { detail, taskId: task.id };
}

const closeButton = (root: ParentNode): HTMLElement => {
  const button = root.querySelector<HTMLElement>('[data-action="close"]');
  if (!button) throw new Error('missing close button');
  return button;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('TaskDetail animated close', () => {
  it('keeps the dialog open while the exit animation runs, then closes', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    closeButton(detail.element).click();
    expect(detail.element.open).toBe(true);
    expect(detail.element.hasAttribute('data-closing')).toBe(true);
    detail.element.dispatchEvent(new Event('transitionend'));
    expect(detail.element.open).toBe(false);
  });

  it('routes Escape through the animated path', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    const cancel = new Event('cancel', { cancelable: true });
    detail.element.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(detail.element.open).toBe(true);
    vi.advanceTimersByTime(210);
    expect(detail.element.open).toBe(false);
  });

  it('cancels a pending close when reopened and ignores the stale end event', () => {
    const { detail, taskId } = mount();
    detail.open(taskId);
    closeButton(detail.element).click();
    detail.open(taskId);
    expect(detail.element.hasAttribute('data-closing')).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(detail.element.open).toBe(true);
  });

  it('restores focus to the opener once the animated close completes', () => {
    const { detail, taskId } = mount();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    detail.open(taskId);
    closeButton(detail.element).click();
    detail.element.dispatchEvent(new Event('transitionend'));
    expect(document.activeElement).toBe(opener);
  });
});
