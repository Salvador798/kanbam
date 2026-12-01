import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '../../../../src/domain/events.ts';
import { isWorkspace } from '../../../../src/services/persistence/guards-v3.ts';
import { createSeedWorkspace } from '../../../../src/services/persistence/seed.ts';
import {
  exportWorkspaceToJson,
  importWorkspaceFromJson,
} from '../../../../src/services/persistence/serialization.ts';
import { ctx } from '../../../support/v3.ts';
import exportSeed from '../../../fixtures/v2/export-seed.json';
import legacyMvp from '../../../fixtures/v2/legacy-mvp.json';
import persistedTagged from '../../../fixtures/v2/persisted-tagged.json';

const NOW = '2026-03-10T12:00:00.000Z';
const seed = createSeedWorkspace(ctx(NOW), new Date(NOW));

describe('exportWorkspaceToJson', () => {
  it('writes the v3 envelope with workspace and events', () => {
    const parsed: unknown = JSON.parse(exportWorkspaceToJson(seed.workspace, seed.events, NOW));
    expect(parsed).toEqual({
      app: 'kanbam',
      schemaVersion: 3,
      exportedAt: NOW,
      workspace: seed.workspace,
      events: seed.events,
    });
  });
});

describe('importWorkspaceFromJson', () => {
  it('round-trips a v3 export exactly, events included', () => {
    const raw = exportWorkspaceToJson(seed.workspace, seed.events, NOW);
    const result = importWorkspaceFromJson(raw, ctx(NOW, 'imp'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.workspace).toEqual(seed.workspace);
    expect(result.value.events).toEqual(seed.events);
    expect(result.value.skipped).toBe(0);
  });

  it('strips unknown properties from v3 files', () => {
    const dirty = {
      app: 'kanbam',
      schemaVersion: 3,
      exportedAt: NOW,
      workspace: {
        ...seed.workspace,
        junk: 1,
        boards: seed.workspace.boards.map((board) => ({ ...board, junk: true })),
      },
      events: seed.events.map((event) => ({ ...event, junk: 'x' })),
    };
    const result = importWorkspaceFromJson(JSON.stringify(dirty), ctx(NOW));
    expect(result.ok && result.value.workspace).toEqual(seed.workspace);
    expect(result.ok && result.value.events).toEqual(seed.events);
  });

  it('drops events that belong to unknown boards', () => {
    const orphan: BoardEvent = { id: 'o', boardId: 'ghost', at: NOW, origin: 'user', type: 'board.created' };
    const raw = exportWorkspaceToJson(seed.workspace, [...seed.events, orphan], NOW);
    const result = importWorkspaceFromJson(raw, ctx(NOW));
    expect(result.ok && result.value.events).toEqual(seed.events);
  });

  it('rejects a v3 file whose workspace breaks an invariant', () => {
    const broken = { ...seed.workspace, activeBoardId: 'missing' };
    const raw = JSON.stringify({ app: 'kanbam', schemaVersion: 3, exportedAt: NOW, workspace: broken, events: [] });
    const result = importWorkspaceFromJson(raw, ctx(NOW));
    expect(!result.ok && result.error.code).toBe('INVALID_SCHEMA');
  });

  it('rejects a v3 file with an invalid event', () => {
    const raw = JSON.stringify({
      app: 'kanbam',
      schemaVersion: 3,
      exportedAt: NOW,
      workspace: seed.workspace,
      events: [{ id: 'e', type: 'nope' }],
    });
    expect(importWorkspaceFromJson(raw, ctx(NOW)).ok).toBe(false);
  });

  it('imports a v2 export through the migration chain', () => {
    const result = importWorkspaceFromJson(JSON.stringify(exportSeed), ctx(NOW));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isWorkspace(result.value.workspace)).toBe(true);
    expect(result.value.workspace.boards[0]?.tasks).toHaveLength(7);
    expect(result.value.events.every((e) => e.origin === 'migration')).toBe(true);
  });

  it('imports v1 exports and the MVP raw export', () => {
    const v1 = { app: 'kanbam', schemaVersion: 1, exportedAt: NOW, board: persistedTagged.board };
    const fromV1 = importWorkspaceFromJson(JSON.stringify(v1), ctx(NOW));
    expect(fromV1.ok && fromV1.value.workspace.boards[0]?.tasks).toHaveLength(4);
    const fromLegacy = importWorkspaceFromJson(JSON.stringify(legacyMvp), ctx(NOW));
    expect(fromLegacy.ok && fromLegacy.value.workspace.boards[0]?.tasks).toHaveLength(2);
    expect(fromLegacy.ok && fromLegacy.value.skipped).toBe(1);
  });

  it.each([
    ['not json', '{oops', 'INVALID_JSON'],
    ['unrelated json', '{"foo":1}', 'INVALID_SCHEMA'],
    ['wrong app marker', '{"app":"other","schemaVersion":3}', 'INVALID_SCHEMA'],
    ['future version', '{"app":"kanbam","schemaVersion":4}', 'UNSUPPORTED_SCHEMA_VERSION'],
    ['array', '[]', 'INVALID_SCHEMA'],
    ['legacy-like with bad tasks', '{"tasks":"x"}', 'INVALID_SCHEMA'],
  ])('rejects %s', (_name, raw, code) => {
    const result = importWorkspaceFromJson(raw, ctx(NOW));
    expect(!result.ok && result.error.code).toBe(code);
  });
});
