import { html, on, render } from '../../lib/html.ts';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastOptions {
  /** Optional action button, e.g. "Deshacer". */
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  /** Milliseconds before auto-dismiss. */
  readonly duration?: number;
}

export interface ToastHandle {
  element: HTMLElement;
  show: (message: string, type?: ToastType, options?: ToastOptions) => void;
  dismiss: () => void;
}

const DEFAULT_DURATION_MS = 3200;
const ACTION_DURATION_MS = 7000;
const LEAVE_MS = 200;

/** The live region is always in the DOM so assistive tech announces each new message. */
export function createToast(): ToastHandle {
  const region = render(html`
    <div class="toast-region" role="status" aria-live="polite" aria-atomic="true"></div>
  `);
  let currentAction: (() => void) | undefined;

  let timeoutId: number | undefined;
  let remaining = 0;
  let startedAt = 0;

  const clearTimer = () => {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
      timeoutId = undefined;
    }
  };

  const dismiss = () => {
    clearTimer();
    const leaving = region.firstElementChild;
    if (!leaving) return;
    leaving.classList.add('toast-leaving');
    window.setTimeout(() => {
      // a newer toast may have replaced this one in the meantime
      if (region.firstElementChild === leaving) region.replaceChildren();
    }, LEAVE_MS);
  };

  const startTimer = (duration: number) => {
    clearTimer();
    remaining = duration;
    startedAt = Date.now();
    timeoutId = window.setTimeout(dismiss, duration);
  };

  // keep the toast while the pointer or keyboard focus is on it
  const pause = () => {
    if (timeoutId === undefined) return;
    remaining = Math.max(1000, remaining - (Date.now() - startedAt));
    clearTimer();
  };
  const resume = () => {
    if (timeoutId === undefined && region.firstElementChild) startTimer(remaining);
  };
  region.addEventListener('mouseenter', pause);
  region.addEventListener('focusin', pause);
  region.addEventListener('mouseleave', resume);
  region.addEventListener('focusout', resume);

  on(region, {
    'toast-action': () => {
      const action = currentAction;
      dismiss();
      action?.();
    },
  });

  const show = (message: string, type: ToastType = 'info', options: ToastOptions = {}) => {
    const { actionLabel, onAction } = options;
    const hasAction = actionLabel !== undefined && onAction !== undefined;
    currentAction = hasAction ? onAction : undefined;
    const item = render(html`
      <div class="toast toast-${type}">
        <span>${message}</span>
        ${hasAction
          ? html`<button type="button" class="toast-action" data-action="toast-action">${actionLabel}</button>`
          : null}
      </div>
    `);

    // swapping an existing toast must not replay the entrance
    if (region.querySelector('.toast')) item.setAttribute('data-swap', '');
    region.replaceChildren(item);
    startTimer(
      options.duration ?? (actionLabel !== undefined ? ACTION_DURATION_MS : DEFAULT_DURATION_MS),
    );
  };

  return { element: region, show, dismiss };
}
