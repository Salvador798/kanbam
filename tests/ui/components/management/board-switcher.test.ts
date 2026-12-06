import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardManager } from '../../../../src/components/management/BoardManager.ts';
import { BoardSwitcher } from '../../../../src/components/management/BoardSwitcher.ts';
import { createFakeConfirm, installDialogPolyfill } from '../../../support/dialog.ts';
import { createTestStore } from '../../../support/store.ts';

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());

function mountSwitcher() {
  const { store } = createTestStore();
  const onManage = vi.fn();
  const onNotify = vi.fn();
  const switcher = BoardSwitcher({ store, onManage, onNotify });
  document.body.append(switcher.element);
  store.subscribe(() => switcher.sync());
  return { store, switcher, onManage, onNotify, root: switcher.element };
}

const q = <T extends Element>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};

describe('BoardSwitcher', () => {
  it('shows the active board name and lists non-archived boards', () => {
    const { store, root } = mountSwitcher();
    store.createBoard('Segundo');
    store.archiveBoard(store.getBoards().find((b) => b.name === 'Segundo')?.id ?? '');

    expect(q(root, '[data-role="board-trigger"]').textContent).toContain('Test board');
    const names = Array.from(root.querySelectorAll('[data-board-id]')).map((n) => n.textContent);
    expect(names).toEqual(['Test board']);
  });

  it('switches boards from the list and reflects the new name', () => {
    const { store, root } = mountSwitcher();
    store.createBoard('Segundo');
    const second = store.getBoards().find((b) => b.name === 'Segundo');
    store.switchBoard(store.getBoards()[0]?.id ?? '');

    q<HTMLButtonElement>(root, `[data-board-id="${second?.id}"]`).click();

    expect(store.getActiveBoardId()).toBe(second?.id);
    expect(q(root, '[data-role="board-trigger"]').textContent).toContain('Segundo');
    expect(q(root, `[data-board-id="${second?.id}"]`).getAttribute('aria-current')).toBe('true');
  });

  it('creates a board from the inline form', () => {
    const { store, root, onNotify } = mountSwitcher();
    q<HTMLInputElement>(root, '[data-role="new-board-name"]').value = 'Proyecto X';
    q<HTMLFormElement>(root, 'form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(store.getBoards().map((b) => b.name)).toContain('Proyecto X');
    expect(onNotify).toHaveBeenCalledWith(expect.any(String), 'success');
    expect(q<HTMLInputElement>(root, '[data-role="new-board-name"]').value).toBe('');
  });

  it('shows the validation error inline and keeps the input', () => {
    const { store, root } = mountSwitcher();
    const input = q<HTMLInputElement>(root, '[data-role="new-board-name"]');
    input.value = '   ';
    q<HTMLFormElement>(root, 'form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    const error = q<HTMLElement>(root, '[data-role="new-board-error"]');
    expect(error.hidden).toBe(false);
    expect(error.textContent?.length).toBeGreaterThan(0);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(store.getBoards()).toHaveLength(1);
  });

  it('opens the manager', () => {
    const { root, onManage } = mountSwitcher();
    q<HTMLButtonElement>(root, '[data-action="manage-boards"]').click();
    expect(onManage).toHaveBeenCalledTimes(1);
  });
});

function mountManager() {
  const { store } = createTestStore();
  const { confirm, requests } = createFakeConfirm();
  const onNotify = vi.fn();
  const manager = BoardManager({ store, confirm, onNotify });
  document.body.append(manager.element);
  manager.open();
  return { store, manager, requests, onNotify, root: manager.element };
}

describe('BoardManager', () => {
  it('lists boards with their actions and marks the active one', () => {
    const { store, root } = mountManager();
    store.createBoard('Segundo');
    const rows = Array.from(root.querySelectorAll('li[data-board-id]'));
    expect(rows).toHaveLength(2);
    expect(root.querySelectorAll('[data-active="true"]')).toHaveLength(1);
  });

  it('renames a board inline', () => {
    const { store, root } = mountManager();
    q<HTMLButtonElement>(root, '[data-action="rename"]').click();
    const input = q<HTMLInputElement>(root, '[data-role="rename-input"]');
    input.value = 'Renombrado';
    q<HTMLFormElement>(root, 'form[data-role="rename-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(store.getBoards()[0]?.name).toBe('Renombrado');
    expect(root.querySelector('[data-role="rename-input"]')).toBeNull();
  });

  it('shows rename validation errors inline', () => {
    const { store, root } = mountManager();
    q<HTMLButtonElement>(root, '[data-action="rename"]').click();
    q<HTMLInputElement>(root, '[data-role="rename-input"]').value = '';
    q<HTMLFormElement>(root, 'form[data-role="rename-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(q<HTMLElement>(root, '[data-role="rename-error"]').hidden).toBe(false);
    expect(store.getBoards()[0]?.name).toBe('Test board');
  });

  it('duplicates, archives and restores boards', () => {
    const { store, root } = mountManager();
    q<HTMLButtonElement>(root, '[data-action="duplicate"]').click();
    expect(store.getBoards()).toHaveLength(2);

    const other = store.getBoards().find((b) => b.id !== store.getActiveBoardId());
    q<HTMLButtonElement>(root, `[data-board-id="${other?.id}"] [data-action="archive"]`).click();
    expect(store.getArchivedBoards()).toHaveLength(1);

    q<HTMLButtonElement>(root, `[data-board-id="${other?.id}"] [data-action="restore"]`).click();
    expect(store.getArchivedBoards()).toHaveLength(0);
    expect(store.getBoards()).toHaveLength(2);
  });

  it('asks for confirmation before deleting and states that cards and history go', () => {
    const { store, root, requests } = mountManager();
    store.createBoard('Segundo');
    const target = store.getBoards().find((b) => b.name === 'Segundo');
    q<HTMLButtonElement>(root, `[data-board-id="${target?.id}"] [data-action="delete"]`).click();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.message).toMatch(/tarjetas/);
    expect(requests[0]?.message).toMatch(/historial/);
    expect(store.getBoards()).toHaveLength(2);

    requests[0]?.onConfirm();
    expect(store.getBoards()).toHaveLength(1);
  });

  it('shows the store error when deleting the last board', () => {
    const { store, root, requests } = mountManager();
    q<HTMLButtonElement>(root, '[data-action="delete"]').click();
    requests[0]?.onConfirm();

    expect(store.getBoards()).toHaveLength(1);
    const error = q<HTMLElement>(root, '[data-role="manager-error"]');
    expect(error.hidden).toBe(false);
    expect(error.textContent?.length).toBeGreaterThan(0);
  });
});
