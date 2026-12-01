import type { ConfirmModalHandle } from '../../src/components/task/TaskModal.ts';

/** happy-dom may not implement modal dialogs: emulate open/close with the `open` attribute. */
export function installDialogPolyfill(): void {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

export type ConfirmRequest = Parameters<ConfirmModalHandle['open']>[0];

/** Test double for the shared confirmation dialog: records requests, confirms on demand. */
export function createFakeConfirm(): {
  confirm: ConfirmModalHandle['open'];
  requests: ConfirmRequest[];
} {
  const requests: ConfirmRequest[] = [];
  return { confirm: (request) => void requests.push(request), requests };
}
