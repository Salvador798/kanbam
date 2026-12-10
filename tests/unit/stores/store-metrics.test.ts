import { describe, expect, it } from 'vitest';
import { createTestStore, NOW } from '../../support/store.ts';

describe('store.loadMetrics', () => {
  it('computes metrics for the active board from persisted events and the injected clock', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    const added = store.addTask({ title: 'B' });
    expect(added.ok).toBe(true);
    const task = store.getColumnTasks('todo').find((t) => t.title === 'B');
    if (!task) throw new Error('missing task');
    store.moveTask(task.id, 'in_progress');
    await store.flush();

    const result = await store.loadMetrics({ from: '2026-03-01T00:00:00.000Z', to: NOW });
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.generatedAt).toBe(NOW);
    expect(result.value.range.to).toBe(NOW);
    expect(result.value.cfd).toHaveLength(10);
    expect(result.value.summary.wip).toBe(1);
    expect(result.value.wipAging[0]?.columnId).toBe('in_progress');
  });

  it('sees queued, not yet persisted events', async () => {
    const { store } = createTestStore([{ title: 'A' }]);
    const task = store.getColumnTasks('todo')[0];
    if (!task) throw new Error('missing task');
    store.moveTask(task.id, 'done');
    const result = await store.loadMetrics({ from: '2026-03-01T00:00:00.000Z', to: NOW });
    expect(result.ok && result.value.summary.completed).toBe(1);
  });

  it('propagates event loading failures', async () => {
    const { store } = createTestStore([{ title: 'A' }], {
      wrap: (repo) => ({
        loadBoards: () => repo.loadBoards(),
        seedWorkspace: (bundle) => repo.seedWorkspace(bundle),
        commit: (change) => repo.commit(change),
        replaceAll: (w, e) => repo.replaceAll(w, e),
        loadEvents: () =>
          Promise.resolve({ ok: false, error: { code: 'UNAVAILABLE', message: 'boom' } }),
      }),
    });
    const result = await store.loadMetrics({ from: '2026-03-01T00:00:00.000Z', to: NOW });
    expect(result.ok).toBe(false);
  });
});
