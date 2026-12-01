import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createArchiveDialog } from '../../../../src/components/management/ArchiveDialog.ts';
import { createTestStore } from '../../../support/store.ts';

function mount() {
  const created = createTestStore([{ title: 'Alpha' }, { title: 'Beta' }]);
  const show = vi.fn();
  const dialog = createArchiveDialog({ store: created.store, toast: { show } });
  document.body.replaceChildren(dialog.element);
  return { ...created, dialog, show };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('ArchiveDialog', () => {
  it('shows an empty state', () => {
    const { dialog } = mount();
    dialog.open();
    expect(dialog.element.open).toBe(true);
    expect(dialog.element.textContent).toContain('No hay tarjetas archivadas.');
  });

  it('lists archived tasks with their column and restores them', () => {
    const { dialog, store } = mount();
    const alpha = store.getColumnTasks('todo')[0];
    if (!alpha) throw new Error('missing');
    store.archiveTask(alpha.id);
    dialog.open();
    const rows = dialog.element.querySelectorAll('[data-role="archived-item"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('Alpha');
    expect(rows[0]?.textContent).toContain('Por hacer');
    expect(rows[0]?.textContent).toContain('Archivada el');

    dialog.element.querySelector<HTMLElement>('[data-action="restore"]')?.click();
    expect(store.getArchivedTasks()).toHaveLength(0);
    expect(store.getColumnTasks('todo').map((task) => task.title)).toContain('Alpha');
    expect(dialog.element.textContent).toContain('No hay tarjetas archivadas.');
  });

  it('marks tasks whose column was deleted', () => {
    const { dialog, store } = mount();
    const alpha = store.getColumnTasks('todo')[0];
    if (!alpha) throw new Error('missing');
    store.archiveTask(alpha.id);
    store.removeColumn('todo', 'in_progress');
    dialog.open();
    expect(dialog.element.textContent).toContain('columna eliminada');
  });

  it('deletes permanently only after confirming', () => {
    const { dialog, store } = mount();
    const alpha = store.getColumnTasks('todo')[0];
    if (!alpha) throw new Error('missing');
    store.archiveTask(alpha.id);
    dialog.open();
    dialog.element.querySelector<HTMLElement>('[data-action="delete"]')?.click();
    expect(store.getArchivedTasks()).toHaveLength(1);
    dialog.element.querySelector<HTMLElement>('[data-action="confirm"]')?.click();
    expect(store.getArchivedTasks()).toHaveLength(0);
  });
});
