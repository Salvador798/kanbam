import { html, on, render } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { cancelClosing, closeDialog, closeOnEscape, showDialog } from '../../lib/utils/dialog.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';
import { watchScrollEdges } from '../../lib/utils/scroll-edges.ts';

export interface ManagerDialog {
  readonly element: HTMLDialogElement;
  /** Container the owner re-renders into. */
  readonly body: HTMLElement;
  setError: (message: string | null) => void;
  isOpen: () => boolean;
  /** Opens the dialog (remembering focus) after `render` ran once. */
  open: (render: () => void) => void;
  close: () => void;
  /** Focus the control marked `data-focus-key` after a re-render; falls back to the heading. */
  captureFocus: () => () => void;
}

/**
 * Shared shell of the management dialogs: header with close button, one `role="alert"` error line,
 * backdrop click to close and focus return. Content is built by the owner with DOM APIs only.
 */
export function createManagerDialog(
  id: string,
  title: string,
  errorRole: string,
  intro?: string,
): ManagerDialog {
  const dialog = render<HTMLDialogElement>(html`
    <dialog class="dialog manager-dialog" aria-labelledby="${id}-title">
      <div class="dialog-form">
        <div class="dialog-header">
          <h2 id="${id}-title" tabindex="-1">${title}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close" aria-label="Cerrar">×</button>
        </div>
        ${intro === undefined ? null : html`<p class="field-hint">${intro}</p>`}
        <p class="form-error" role="alert" data-role="${errorRole}" id="${id}-error" hidden></p>
        <div class="dialog-body manager-body"></div>
      </div>
    </dialog>
  `);
  const heading = requireElement<HTMLElement>(dialog, `[id="${id}-title"]`);
  const closeButton = requireElement<HTMLElement>(dialog, ':scope .dialog-header [data-action="close"]');
  const error = requireElement<HTMLElement>(dialog, `[id="${id}-error"]`);
  const body = requireElement<HTMLElement>(dialog, '.dialog-body');

  watchScrollEdges(body);
  let restoreFocus: (() => void) | null = null;
  const close = () => closeDialog(dialog);

  // Only the header button closes the dialog; `data-action="close"` inside `body` belongs to the owner.
  on(dialog, { close: (actionElement) => (actionElement === closeButton ? close() : undefined) });
  dialog.addEventListener('close', () => {
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
  closeOnEscape(dialog);
  let pressedOnBackdrop = false;
  dialog.addEventListener('mousedown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOnBackdrop) close();
    pressedOnBackdrop = false;
  });

  return {
    element: dialog,
    body,
    setError: (message) => {
      error.textContent = message ?? '';
      error.hidden = message === null;
    },
    isOpen: () => dialog.open,
    open: (render) => {
      if (dialog.open && !cancelClosing(dialog)) return;
      restoreFocus ??= rememberFocus();
      error.hidden = true;
      render();
      showDialog(dialog);
      const first = body.querySelector<HTMLElement>('input, button:not(:disabled), select');
      (first ?? heading).focus();
    },
    close,
    captureFocus: () => {
      const active = document.activeElement;
      const key = active instanceof HTMLElement ? active.dataset.focusKey : undefined;
      return () => {
        const target =
          key === undefined
            ? null
            : Array.from(dialog.querySelectorAll<HTMLElement>('[data-focus-key]')).find(
                (candidate) => candidate.dataset.focusKey === key,
              );
        if (target) target.focus();
        else if (key !== undefined) requireElement<HTMLElement>(dialog, `#${id}-title`).focus();
      };
    },
  };
}

/** Shared helper: `n` + singular/plural noun. */
export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
