import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewBoardDialog } from '../../../../src/components/management/NewBoardDialog.ts';
import { installDialogPolyfill } from '../../../support/dialog.ts';
import { createTestStore } from '../../../support/store.ts';

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());

function mount() {
  const { store } = createTestStore();
  const onCreated = vi.fn();
  const dialog = createNewBoardDialog({ store, onCreated });
  document.body.append(dialog.element);
  const input = () => dialog.element.querySelector<HTMLInputElement>('input[type="text"]');
  const form = () => dialog.element.querySelector<HTMLFormElement>('form');
  const error = () => dialog.element.querySelector<HTMLElement>('.field-error');
  const submit = (name: string) => {
    const field = input();
    if (field === null) throw new Error('no input');
    field.value = name;
    form()?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  };
  return { store, onCreated, dialog, input, error, submit };
}

describe('NewBoardDialog', () => {
  it('is a labelled dialog with a labelled name field, focused on open', () => {
    const { dialog, input } = mount();
    dialog.open();
    expect(dialog.element.open).toBe(true);
    const labelId = dialog.element.getAttribute('aria-labelledby') ?? '';
    expect(dialog.element.querySelector(`[id="${labelId}"]`)?.textContent).toBe('Nuevo tablero');
    const field = input();
    expect(field?.maxLength).toBe(60);
    expect(document.querySelector(`label[for="${field?.id}"]`)?.textContent).toBe('Nombre del tablero');
    expect(document.activeElement).toBe(field);
  });

  it('creates the board through the store, closes and reports its id', () => {
    const { dialog, store, onCreated, submit } = mount();
    dialog.open();
    submit('  Marketing  ');
    expect(store.getBoards().map((board) => board.name)).toContain('Marketing');
    expect(onCreated).toHaveBeenCalledWith(store.getActiveBoardId());
    expect(dialog.element.open).toBe(false);
  });

  it('shows the store validation message and stays open', () => {
    const { dialog, store, onCreated, submit, error, input } = mount();
    const before = store.getBoards().length;
    dialog.open();
    submit('   ');
    expect(error()?.hidden).toBe(false);
    expect(error()?.textContent).not.toBe('');
    expect(input()?.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.element.open).toBe(true);
    expect(onCreated).not.toHaveBeenCalled();
    expect(store.getBoards()).toHaveLength(before);
  });

  it('clears the previous input and error when reopened', () => {
    const { dialog, submit, error, input } = mount();
    dialog.open();
    submit('');
    dialog.close();
    dialog.open();
    expect(input()?.value).toBe('');
    expect(error()?.hidden).toBe(true);
  });

  it('returns focus to the opener when closed', () => {
    const { dialog } = mount();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    dialog.open();
    dialog.close();
    expect(document.activeElement).toBe(opener);
  });
});
