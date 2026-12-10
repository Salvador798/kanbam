import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '../../../src/domain/events.ts';
import { createSeedWorkspace } from '../../../src/domain/seed.ts';
import {
  exportWorkspaceToJson,
  importWorkspaceFromJson,
} from '../../../src/domain/serialization.ts';
import { ctx } from '../../support/v3.ts';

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
    const result = importWorkspaceFromJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.workspace).toEqual(seed.workspace);
    expect(result.value.events).toEqual(seed.events);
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
    const result = importWorkspaceFromJson(JSON.stringify(dirty));
    expect(result.ok && result.value.workspace).toEqual(seed.workspace);
    expect(result.ok && result.value.events).toEqual(seed.events);
  });

  it('accepts a legacy export with wipLimit on columns and strips the field', () => {
    const withLimits = (limit: number | null) => ({
      ...seed.workspace,
      boards: seed.workspace.boards.map((board) => ({
        ...board,
        columns: board.columns.map((column) => ({ ...column, wipLimit: limit })),
      })),
    });
    for (const limit of [null, 3]) {
      const legacy = { app: 'kanbam', schemaVersion: 3, exportedAt: NOW, workspace: withLimits(limit), events: seed.events };
      const result = importWorkspaceFromJson(JSON.stringify(legacy));
      expect(result.ok && result.value.workspace).toEqual(seed.workspace);
      expect(JSON.stringify(result.ok && result.value.workspace)).not.toContain('wipLimit');
    }
  });

  it('drops events that belong to unknown boards', () => {
    const orphan: BoardEvent = { id: 'o', boardId: 'ghost', at: NOW, origin: 'user', type: 'board.created' };
    const raw = exportWorkspaceToJson(seed.workspace, [...seed.events, orphan], NOW);
    const result = importWorkspaceFromJson(raw);
    expect(result.ok && result.value.events).toEqual(seed.events);
  });

  it('rejects a v3 file whose workspace breaks an invariant', () => {
    const broken = { ...seed.workspace, activeBoardId: 'missing' };
    const raw = JSON.stringify({ app: 'kanbam', schemaVersion: 3, exportedAt: NOW, workspace: broken, events: [] });
    const result = importWorkspaceFromJson(raw);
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
    expect(importWorkspaceFromJson(raw).ok).toBe(false);
  });

  it('rejects a v2 export and an MVP raw export', () => {
    const v2 = { app: 'kanbam', schemaVersion: 2, exportedAt: NOW, board: { columns: [], tasks: [] } };
    const rejectedV2 = importWorkspaceFromJson(JSON.stringify(v2));
    expect(!rejectedV2.ok && rejectedV2.error.code).toBe('INVALID_SCHEMA');
    const mvp = { version: 1, tasks: [], theme: 'dark' };
    const rejectedMvp = importWorkspaceFromJson(JSON.stringify(mvp));
    expect(!rejectedMvp.ok && rejectedMvp.error.code).toBe('INVALID_SCHEMA');
  });

  it.each([
    ['not json', '{oops', 'INVALID_JSON'],
    ['unrelated json', '{"foo":1}', 'INVALID_SCHEMA'],
    ['wrong app marker', '{"app":"other","schemaVersion":3}', 'INVALID_SCHEMA'],
    ['future version', '{"app":"kanbam","schemaVersion":4}', 'UNSUPPORTED_SCHEMA_VERSION'],
    ['array', '[]', 'INVALID_SCHEMA'],
    ['legacy-like with bad tasks', '{"tasks":"x"}', 'INVALID_SCHEMA'],
  ])('rejects %s', (_name, raw, code) => {
    const result = importWorkspaceFromJson(raw);
    expect(!result.ok && result.error.code).toBe(code);
  });
});
