import { describe, expect, it, vi } from 'vitest';
import type { Board, Workspace } from '../../../src/domain/index.ts';
import type { PortError, WorkspaceBundle, WorkspacePersistence } from '../../../src/stores/index.ts';
import { FIXED_NOW, emptyBoard } from '../../support/v3.ts';
import { buildWorkspace, createTestStore } from '../../support/store.ts';

const event = (boardId: string) => ({
  id: `e-${boardId}`,
  boardId,
  at: FIXED_NOW,
  origin: 'import' as const,
  type: 'board.created' as const,
});

describe('write rules applied by the store before persisting', () => {
  it('rejects an oversized board without calling persistence and reports QUOTA', async () => {
    const huge: Board = {
      ...emptyBoard({ id: 'big' }),
      labels: [{ id: 'l', name: 'y'.repeat(2_200_000), color: 'red' }],
    };
    const workspace: Workspace = { boards: [huge], activeBoardId: 'big' };
    const replaceAll = vi.fn<WorkspacePersistence['replaceAll']>();
    const { store } = createTestStoreWithImport({ workspace, events: [] }, replaceAll);
    const errors: PortError[] = [];
    store.onPersistError((error) => errors.push(error));
    expect(store.importJson('{}').ok).toBe(true);
    expect(await store.flush()).toBe(false);
    expect(replaceAll).not.toHaveBeenCalled();
    expect(errors.map((error) => error.code)).toEqual(['QUOTA']);
  });

  it('rejects invalid ids without calling persistence and reports WRITE_FAILED', async () => {
    const workspace: Workspace = { boards: [emptyBoard({ id: 'i'.repeat(101) })], activeBoardId: 'i'.repeat(101) };
    const replaceAll = vi.fn<WorkspacePersistence['replaceAll']>();
    const { store } = createTestStoreWithImport({ workspace, events: [] }, replaceAll);
    const errors: PortError[] = [];
    store.onPersistError((error) => errors.push(error));
    store.importJson('{}');
    await store.flush();
    expect(replaceAll).not.toHaveBeenCalled();
    expect(errors.map((error) => error.code)).toEqual(['WRITE_FAILED']);
  });

  it('replaces the workspace with only the events of boards it contains', async () => {
    const workspace: Workspace = { boards: [emptyBoard({ id: 'n' })], activeBoardId: 'n' };
    const replaceAll = vi.fn<WorkspacePersistence['replaceAll']>(() =>
      Promise.resolve({ ok: true, value: undefined }),
    );
    const { store } = createTestStoreWithImport({ workspace, events: [event('n'), event('orphan')] }, replaceAll);
    store.importJson('{}');
    expect(await store.flush()).toBe(true);
    expect(replaceAll).toHaveBeenCalledTimes(1);
    expect(replaceAll.mock.calls[0]?.[1].map((e) => e.id)).toEqual(['e-n']);
  });
});

function createTestStoreWithImport(bundle: WorkspaceBundle, replaceAll: WorkspacePersistence['replaceAll']) {
  const { store } = createTestStore([], {
    workspace: buildWorkspace(),
    wrap: (repository) => ({ ...repository, replaceAll }),
    serializer: { serialize: () => '', deserialize: () => ({ ok: true, value: bundle }) },
  });
  return { store };
}
