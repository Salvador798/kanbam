import { describe, expect, it } from 'vitest';
import { isBoardState } from '../../src/services/persistence/v2/guards.ts';
import { createLocalStorageBoardRepository } from '../../src/services/persistence/v2/repository.ts';
import { migrateBoardPayload } from '../../src/services/persistence/v2/migrations.ts';
import {
  BOARD_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  LEGACY_BOARD_STORAGE_KEY,
} from '../../src/services/persistence/v2/schema.ts';
import { createSeedBoard } from '../../src/services/persistence/v2/seed.ts';
import { exportBoardToJson, importBoardFromJson } from '../../src/services/persistence/v2/serialization.ts';
import type { StorageAdapter } from '../../src/services/persistence/v2/storage.ts';
import type { BoardState } from '../../src/services/persistence/v2/types.ts';
import { isWorkspace } from '../../src/services/persistence/guards-v3.ts';
import { migratePayloadToV3, migrateV2ToV3 } from '../../src/services/persistence/migrate-v3.ts';
import { ctx } from '../support/v3.ts';
import exportSeed from '../fixtures/v2/export-seed.json';
import legacyMvp from '../fixtures/v2/legacy-mvp.json';
import persistedEmpty from '../fixtures/v2/persisted-empty.json';
import persistedSeed from '../fixtures/v2/persisted-seed.json';
import persistedTagged from '../fixtures/v2/persisted-tagged.json';
import v0Payload from '../fixtures/v2/v0-payload.json';
import v1Envelope from '../fixtures/v2/v1-envelope.json';

const MIGRATION_TIME = '2026-06-01T00:00:00.000Z';
const REFERENCE = new Date('2026-03-10T12:00:00.000Z');

function memoryStorage(initial: Record<string, string> = {}): StorageAdapter & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** Asserts the v2 board survives `migrateV2ToV3` with every task kept and valid v3 output. */
function expectSurvivesV3(board: BoardState): void {
  const { workspace, events } = migrateV2ToV3(
    { schemaVersion: 2, updatedAt: MIGRATION_TIME, board },
    ctx(MIGRATION_TIME),
  );
  expect(isWorkspace(workspace)).toBe(true);
  expect(workspace.boards[0]?.tasks.map((task) => task.id).sort()).toEqual(
    board.tasks.map((task) => task.id).sort(),
  );
  expect(events).toHaveLength(1 + board.tasks.length);
}

describe('v2 storage key and schemaVersion 2 envelope', () => {
  it('stores the board under kanbam:board in a schemaVersion 2 envelope', () => {
    const storage = memoryStorage();
    const repository = createLocalStorageBoardRepository({ storage, now: () => MIGRATION_TIME });
    const board = createSeedBoard(REFERENCE);
    expect(repository.save(board).ok).toBe(true);
    const stored: unknown = JSON.parse(storage.data.get(BOARD_STORAGE_KEY) ?? 'null');
    expect(stored).toEqual({ schemaVersion: CURRENT_SCHEMA_VERSION, updatedAt: MIGRATION_TIME, board });
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expectSurvivesV3(board);
  });

  it('loads a persisted v2 fixture unchanged and it survives migration', () => {
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedSeed) });
    const result = createLocalStorageBoardRepository({ storage }).load();
    expect(result.status).toBe('loaded');
    expect(result.board).toEqual(persistedSeed.board);
    expectSurvivesV3(result.board);
  });

  it('loads an empty persisted board', () => {
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(persistedEmpty) });
    const result = createLocalStorageBoardRepository({ storage }).load();
    expect(result.status).toBe('loaded');
    expectSurvivesV3(result.board);
  });

  it('seeds an empty store and persists the seed', () => {
    const storage = memoryStorage();
    const result = createLocalStorageBoardRepository({ storage, referenceDate: () => REFERENCE }).load();
    expect(result.status).toBe('seeded');
    expect(storage.data.has(BOARD_STORAGE_KEY)).toBe(true);
    expectSurvivesV3(result.board);
  });
});

describe('v0 / v1 chains', () => {
  it('upgrades a v1 envelope to v2 and then to v3', () => {
    const migrated = migrateBoardPayload(v1Envelope);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(isBoardState(migrated.value.board)).toBe(true);
    expectSurvivesV3(migrated.value.board);
    const direct = migratePayloadToV3(v1Envelope, ctx(MIGRATION_TIME));
    expect(direct.ok && isWorkspace(direct.value.workspace)).toBe(true);
  });

  it('upgrades a v0 payload (tasks only) with default columns', () => {
    const migrated = migrateBoardPayload(v0Payload);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.updatedAt).toBe('1970-01-01T00:00:00.000Z');
    expect(migrated.value.board.columns).toHaveLength(4);
    expectSurvivesV3(migrated.value.board);
    const direct = migratePayloadToV3(v0Payload, ctx(MIGRATION_TIME));
    expect(direct.ok && direct.value.events.every((e) => e.at !== '1970-01-01T00:00:00.000Z')).toBe(true);
  });

  it('writes the upgraded board back as a v2 envelope when loading a v1 payload', () => {
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: JSON.stringify(v1Envelope) });
    const result = createLocalStorageBoardRepository({ storage }).load();
    expect(result.status).toBe('migrated');
    const stored: { schemaVersion?: number } = JSON.parse(storage.data.get(BOARD_STORAGE_KEY) ?? '{}');
    expect(stored.schemaVersion).toBe(2);
    expectSurvivesV3(result.board);
  });

  it('rejects future schema versions', () => {
    expect(migrateBoardPayload({ ...persistedSeed, schemaVersion: 3 }).ok).toBe(false);
    expect(migrateBoardPayload({ ...persistedSeed, schemaVersion: 99 }).ok).toBe(false);
  });

  it('migrates the MVP payload end to end from the legacy key', () => {
    const storage = memoryStorage({ [LEGACY_BOARD_STORAGE_KEY]: JSON.stringify(legacyMvp) });
    const result = createLocalStorageBoardRepository({ storage, now: () => MIGRATION_TIME }).load();
    expect(result.status).toBe('migrated');
    expect(result.board.tasks).toHaveLength(2);
    expectSurvivesV3(result.board);
  });
});

describe('corrupted storage recovery', () => {
  it.each([
    ['invalid json', '{not json'],
    ['wrong shape', '{"schemaVersion":2,"updatedAt":"x","board":{"columns":[],"tasks":[]}}'],
    ['a json string', '"hola"'],
    ['unsupported version', '{"schemaVersion":42,"updatedAt":"2026-01-01T00:00:00.000Z","board":{}}'],
  ])('recovers the seed from %s', (_name, corrupt) => {
    const storage = memoryStorage({ [BOARD_STORAGE_KEY]: corrupt });
    const result = createLocalStorageBoardRepository({ storage, referenceDate: () => REFERENCE }).load();
    expect(result.status).toBe('recovered_from_corruption');
    expect(result.warning).toBeDefined();
    expect(isBoardState(result.board)).toBe(true);
    expectSurvivesV3(result.board);
  });

  it('recovers when storage is unavailable', () => {
    const result = createLocalStorageBoardRepository({ storage: null, referenceDate: () => REFERENCE }).load();
    expect(result.status).toBe('recovered_from_storage_error');
    expectSurvivesV3(result.board);
  });
});

describe('v2 import / export', () => {
  it('exports the v2 envelope and imports it back', () => {
    const board = createSeedBoard(REFERENCE);
    const raw = exportBoardToJson(board, '2026-03-10T12:00:00.000Z');
    expect(JSON.parse(raw)).toEqual(exportSeed);
    const imported = importBoardFromJson(raw);
    expect(imported.ok && imported.value).toEqual(board);
    expectSurvivesV3(board);
  });

  it('imports the v2 export fixture', () => {
    const imported = importBoardFromJson(JSON.stringify(exportSeed));
    expect(imported.ok).toBe(true);
    if (imported.ok) expectSurvivesV3(imported.value);
  });

  it('imports a v1 export and the MVP raw export', () => {
    const v1 = importBoardFromJson(JSON.stringify({ app: 'kanbam', schemaVersion: 1, exportedAt: '2026-01-01T00:00:00.000Z', board: persistedTagged.board }));
    expect(v1.ok).toBe(true);
    if (v1.ok) expectSurvivesV3(v1.value);
    const legacy = importBoardFromJson(JSON.stringify(legacyMvp));
    expect(legacy.ok).toBe(true);
    if (legacy.ok) expectSurvivesV3(legacy.value);
  });

  it.each(['{oops', '{"app":"other","schemaVersion":2}', '{"foo":1}'])('rejects %s', (raw) => {
    expect(importBoardFromJson(raw).ok).toBe(false);
  });
});
