export function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`No se encontró el elemento ${selector}`);
  }
  return element;
}

/** Shows or clears an inline field error, keeping `aria-invalid` / `aria-describedby` in sync. */
export function setFieldError(
  control: HTMLElement,
  errorElement: HTMLElement,
  message: string | null,
): void {
  if (message === null) {
    errorElement.textContent = '';
    errorElement.hidden = true;
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
    return;
  }
  errorElement.textContent = message;
  errorElement.hidden = false;
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', errorElement.id);
}
