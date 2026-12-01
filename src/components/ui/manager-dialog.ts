import { el, requireElement } from '../../lib/utils/dom.ts';
import { rememberFocus } from '../../lib/utils/focus.ts';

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
  const heading = el('h2', { text: title, attrs: { id: `${id}-title`, tabindex: '-1' } });
  const closeButton = el('button', {
    className: 'btn btn-ghost btn-sm',
    text: '×',
    attrs: { type: 'button', 'data-action': 'close', 'aria-label': 'Cerrar' },
  });
  const error = el('p', {
    className: 'form-error',
    attrs: { role: 'alert', 'data-role': errorRole, id: `${id}-error`, hidden: '' },
  });
  const body = el('div', { className: 'dialog-body manager-body' });
  const children: Node[] = [el('div', { className: 'dialog-header' }, heading, closeButton)];
  if (intro !== undefined) children.push(el('p', { className: 'field-hint', text: intro }));
  children.push(error, body);
  const dialog = el(
    'dialog',
    { className: 'dialog manager-dialog', attrs: { 'aria-labelledby': `${id}-title` } },
    el('div', { className: 'dialog-form' }, ...children),
  );

  let restoreFocus: (() => void) | null = null;
  const close = () => {
    if (dialog.open) dialog.close();
  };

  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', () => {
    const restore = restoreFocus;
    restoreFocus = null;
    restore?.();
  });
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
      if (dialog.open) return;
      restoreFocus = rememberFocus();
      error.hidden = true;
      render();
      dialog.showModal();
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
