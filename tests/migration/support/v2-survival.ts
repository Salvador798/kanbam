// Wraps the frozen v2 persistence entry points so that every successful result produced by the
// relocated v2 tests is also asserted to survive `migrateV2ToV3` into a valid v3 workspace.
import { expect } from 'vitest';
import { isWorkspace } from '../../../src/services/persistence/guards-v3.ts';
import { migrateV2ToV3 } from '../../../src/services/persistence/migrate-v3.ts';
import { migrateBoardPayload as realMigrateBoardPayload } from '../../../src/services/persistence/v2/migrations.ts';
import { createLocalStorageBoardRepository as realCreateRepository } from '../../../src/services/persistence/v2/repository.ts';
import type { BoardRepositoryOptions } from '../../../src/services/persistence/v2/repository.ts';
import { createSeedBoard as realCreateSeedBoard } from '../../../src/services/persistence/v2/seed.ts';
import { importBoardFromJson as realImportBoardFromJson } from '../../../src/services/persistence/v2/serialization.ts';
import type { BoardState } from '../../../src/services/persistence/v2/types.ts';
import { ctx } from '../../support/v3.ts';

const MIGRATION_TIME = '2026-06-01T00:00:00.000Z';

export function expectSurvivesV3(board: BoardState): void {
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

export function createLocalStorageBoardRepository(options?: BoardRepositoryOptions) {
  const repository = realCreateRepository(options);
  return {
    ...repository,
    load() {
      const result = repository.load();
      expectSurvivesV3(result.board);
      return result;
    },
  };
}

export function createSeedBoard(referenceDate: Date): BoardState {
  const board = realCreateSeedBoard(referenceDate);
  expectSurvivesV3(board);
  return board;
}

export function importBoardFromJson(raw: string): ReturnType<typeof realImportBoardFromJson> {
  const result = realImportBoardFromJson(raw);
  if (result.ok) expectSurvivesV3(result.value);
  return result;
}

export function migrateBoardPayload(payload: unknown): ReturnType<typeof realMigrateBoardPayload> {
  const result = realMigrateBoardPayload(payload);
  if (result.ok) expectSurvivesV3(result.value.board);
  return result;
}
