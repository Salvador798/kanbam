import { el } from '../../lib/utils/dom.ts';

export interface ConfirmButtonOptions {
  readonly label: string;
  readonly ariaLabel: string;
  /** `data-action` of the initial button. */
  readonly action: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly className?: string;
}

/**
 * Two-step destructive control rendered inline: the first click swaps the button for
 * "confirm / cancel" (confirm is `data-action="confirm"`), keeping focus inside the row.
 */
export function createConfirmButton(options: ConfirmButtonOptions): HTMLElement {
  const wrapper = el('span', { className: 'confirm-inline' });

  const renderInitial = (refocus: boolean): void => {
    const trigger = el('button', {
      className: options.className ?? 'btn btn-ghost btn-sm',
      text: options.label,
      attrs: { type: 'button', 'aria-label': options.ariaLabel },
    });
    trigger.dataset.action = options.action;
    trigger.addEventListener('click', renderConfirm);
    wrapper.replaceChildren(trigger);
    if (refocus) trigger.focus();
  };

  function renderConfirm(): void {
    const confirm = el('button', {
      className: 'btn btn-danger btn-sm',
      text: options.confirmLabel,
      attrs: { type: 'button' },
    });
    confirm.dataset.action = 'confirm';
    const cancel = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Cancelar',
      attrs: { type: 'button' },
    });
    cancel.dataset.action = 'cancel-confirm';
    confirm.addEventListener('click', options.onConfirm);
    cancel.addEventListener('click', () => renderInitial(true));
    wrapper.replaceChildren(
      el('span', { className: 'confirm-text', text: '¿Seguro?', attrs: { role: 'alert' } }),
      confirm,
      cancel,
    );
    cancel.focus();
  }

  renderInitial(false);
  return wrapper;
}
