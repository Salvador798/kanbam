import { describe, expect, it } from 'vitest';
import { LABEL_COLORS } from '../../../../src/domain/model.ts';
import {
  fnv1a,
  labelColorForName,
  migratePayloadToV3,
  migrateV2ToV3,
} from '../../../../src/services/persistence/migrate-v3.ts';
import { isWorkspace } from '../../../../src/services/persistence/guards-v3.ts';
import { createSeedBoard } from '../../../../src/services/persistence/v2/seed.ts';
import type { PersistedBoardEnvelope } from '../../../../src/services/persistence/v2/schema.ts';
import { ctx } from '../../../support/v3.ts';
import tagged from '../../../fixtures/v2/persisted-tagged.json';
import legacyMvp from '../../../fixtures/v2/legacy-mvp.json';
import v0Payload from '../../../fixtures/v2/v0-payload.json';
import v1Envelope from '../../../fixtures/v2/v1-envelope.json';
import persistedSeed from '../../../fixtures/v2/persisted-seed.json';

const NOW = '2026-06-01T08:00:00.000Z';

function envelope(value: unknown): PersistedBoardEnvelope {
  return value as PersistedBoardEnvelope;
}

describe('migrateV2ToV3 mapping', () => {
  const { workspace, events } = migrateV2ToV3(envelope(tagged), ctx(NOW, 'ev'));
  const board = workspace.boards[0];

  it('creates one default board and makes it active', () => {
    expect(workspace.boards).toHaveLength(1);
    expect(board?.id).toBe('board-default');
    expect(board?.name).toBe('Mi tablero');
    expect(board?.rev).toBe(0);
    expect(board?.archivedAt).toBeNull();
    expect(board?.templates).toEqual([]);
    expect(workspace.activeBoardId).toBe('board-default');
  });

  it('keeps column ids/titles/WIP and marks only done as isDone', () => {
    expect(board?.columns).toEqual([
      { id: 'todo', title: 'Por hacer', wipLimit: null, isDone: false },
      { id: 'in_progress', title: 'En progreso', wipLimit: 3, isDone: false },
      { id: 'in_review', title: 'En revisión', wipLimit: 2, isDone: false },
      { id: 'done', title: 'Completado', wipLimit: null, isDone: true },
    ]);
  });

  it('sorts columns by their v2 order field', () => {
    const shuffled = envelope({
      ...tagged,
      board: { ...tagged.board, columns: [...tagged.board.columns].reverse() },
    });
    const result = migrateV2ToV3(shuffled, ctx(NOW)).workspace.boards[0];
    expect(result?.columns.map((column) => column.id)).toEqual([
      'todo',
      'in_progress',
      'in_review',
      'done',
    ]);
  });

  it('de-duplicates tags case-insensitively keeping first-seen casing and scan-order ids', () => {
    // scan order: todo(order 0: Bug, ui; order 1: bug, Docs), in_progress(UI)
    expect(board?.labels.map((label) => [label.id, label.name])).toEqual([
      ['label-1', 'Bug'],
      ['label-2', 'ui'],
      ['label-3', 'Docs'],
    ]);
  });

  it('assigns deterministic colors from fnv1a(lowercase name) % 8', () => {
    for (const label of board?.labels ?? []) {
      expect(label.color).toBe(LABEL_COLORS[fnv1a(label.name.toLowerCase()) % 8]);
    }
    expect(labelColorForName('BUG')).toBe(labelColorForName('bug'));
    expect(LABEL_COLORS).toContain(labelColorForName('anything'));
  });

  it('maps tags to labelIds and fills v3 task defaults', () => {
    const byId = new Map(board?.tasks.map((task) => [task.id, task]));
    expect(byId.get('t-a')?.labelIds).toEqual(['label-1', 'label-2']);
    expect(byId.get('t-b')?.labelIds).toEqual(['label-1', 'label-3']);
    expect(byId.get('t-c')?.labelIds).toEqual(['label-2']);
    expect(byId.get('t-d')?.labelIds).toEqual([]);
    const task = byId.get('t-a');
    expect(task).toMatchObject({
      startDate: null,
      estimate: null,
      blocked: null,
      archivedAt: null,
      comments: [],
      columnId: 'todo',
      order: 0,
    });
    expect(task).not.toHaveProperty('tags');
  });

  it('uses the earliest task createdAt as board createdAt', () => {
    expect(board?.createdAt).toBe('2026-01-02T00:00:00.000Z');
    expect(board?.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('falls back to the envelope updatedAt when there are no tasks', () => {
    const empty = migrateV2ToV3(
      envelope({ schemaVersion: 2, updatedAt: '2026-02-01T00:00:00.000Z', board: { columns: tagged.board.columns, tasks: [] } }),
      ctx(NOW),
    );
    expect(empty.workspace.boards[0]?.createdAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('emits board.created plus one task.created per task with origin migration', () => {
    expect(events).toHaveLength(1 + 4);
    expect(events.every((event) => event.origin === 'migration')).toBe(true);
    expect(events.every((event) => event.boardId === 'board-default')).toBe(true);
    expect(events[0]).toMatchObject({ type: 'board.created', at: '2026-01-02T00:00:00.000Z' });
    const created = events.filter((event) => event.type === 'task.created');
    expect(created).toHaveLength(4);
    const alpha = created.find((event) => 'taskId' in event && event.taskId === 't-a');
    expect(alpha).toMatchObject({ columnId: 'todo', title: 'Alpha', at: '2026-01-03T00:00:00.000Z' });
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
  });

  it('replaces the 1970 sentinel with the migration time in events and board stamps', () => {
    const sentinel = '1970-01-01T00:00:00.000Z';
    const result = migrateV2ToV3(
      envelope({
        schemaVersion: 2,
        updatedAt: sentinel,
        board: {
          columns: tagged.board.columns,
          tasks: [{ ...tagged.board.tasks[0], createdAt: sentinel, updatedAt: sentinel }],
        },
      }),
      ctx(NOW),
    );
    expect(result.events.every((event) => event.at === NOW)).toBe(true);
    expect(result.workspace.boards[0]?.createdAt).toBe(NOW);
    expect(result.workspace.boards[0]?.updatedAt).toBe(NOW);
  });

  it('produces a workspace that satisfies the v3 guards', () => {
    expect(isWorkspace(workspace)).toBe(true);
    const seed = migrateV2ToV3(envelope(persistedSeed), ctx(NOW));
    expect(isWorkspace(seed.workspace)).toBe(true);
    const seedBoard = createSeedBoard(new Date('2026-03-10T12:00:00.000Z'));
    expect(seed.workspace.boards[0]?.tasks).toHaveLength(seedBoard.tasks.length);
  });
});

describe('migratePayloadToV3 chain', () => {
  it.each([
    ['legacy MVP', legacyMvp, 2],
    ['v0 (no schemaVersion)', v0Payload, 4],
    ['v1 envelope', v1Envelope, 4],
    ['v2 envelope', persistedSeed, undefined],
  ])('reaches v3 from %s', (_name, payload, taskCount) => {
    const result = migratePayloadToV3(payload, ctx(NOW));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isWorkspace(result.value.workspace)).toBe(true);
    if (taskCount !== undefined) {
      expect(result.value.workspace.boards[0]?.tasks).toHaveLength(taskCount);
    }
    expect(result.value.events[0]?.type).toBe('board.created');
  });

  it('reports skipped legacy tasks', () => {
    const result = migratePayloadToV3(legacyMvp, ctx(NOW));
    expect(result.ok && result.value.skipped).toBe(1);
  });

  it('maps legacy labels in (column, order) scan order, first-seen casing', () => {
    const result = migratePayloadToV3(legacyMvp, ctx(NOW));
    expect(result.ok && result.value.workspace.boards[0]?.labels.map((l) => l.name)).toEqual(['bug']);
  });

  it.each([null, 'x', 42, [], {}, { schemaVersion: 99 }])('rejects unrecognized payload %j', (payload) => {
    expect(migratePayloadToV3(payload, ctx(NOW)).ok).toBe(false);
  });
});
