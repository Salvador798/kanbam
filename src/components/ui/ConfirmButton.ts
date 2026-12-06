import { html, on, render, renderFragment } from '../../lib/html.ts';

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
  const wrapper = render(html`<span class="confirm-inline"></span>`);

  const renderInitial = (refocus: boolean): void => {
    const fragment = renderFragment(html`
      <button
        type="button"
        class="${options.className ?? 'btn btn-ghost btn-sm'}"
        aria-label="${options.ariaLabel}"
        data-action="${options.action}"
      >${options.label}</button>
    `);
    wrapper.replaceChildren(fragment);
    if (refocus) wrapper.querySelector('button')?.focus();
  };

  const renderConfirm = (): void => {
    wrapper.replaceChildren(
      renderFragment(html`
        <span class="confirm-text" role="alert">¿Seguro?</span>
        <button type="button" class="btn btn-danger btn-sm" data-action="confirm">${options.confirmLabel}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-confirm">Cancelar</button>
      `),
    );
    wrapper.querySelector<HTMLElement>('[data-action="cancel-confirm"]')?.focus();
  };

  on(wrapper, {
    [options.action]: renderConfirm,
    confirm: () => options.onConfirm(),
    'cancel-confirm': () => renderInitial(true),
  });

  renderInitial(false);
  return wrapper;
}
