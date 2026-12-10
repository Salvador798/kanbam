import { createBoardStore } from '../../src/stores/index.ts';
import type {
  BoardStore,
  BoardStoreDeps,
  PersistChange,
  PreferencesPersistence,
  PortError,
  Theme,
  WorkspacePersistence,
  WorkspaceSerializer,
} from '../../src/stores/index.ts';
import {
  addLabel,
  createSeedWorkspace,
  createTask,
  exportWorkspaceToJson,
  importWorkspaceFromJson,
  labelColorForName,
} from '../../src/domain/index.ts';
import type { Board, CreateTaskInput, Result, Workspace } from '../../src/domain/index.ts';
import { createMemoryWorkspaceRepository } from './memory-repository.ts';
import type { MemoryWorkspaceRepository } from './memory-repository.ts';
import { ctx, emptyBoard, unwrapOk } from './v3.ts';

export const NOW = '2026-03-10T12:00:00.000Z';
export const TODAY = new Date(NOW);

export type ColumnKey = 'todo' | 'in_progress' | 'in_review' | 'done';

/** Task seed: `tags` are label names, created on the board on demand. */
export type SeedInput = Omit<CreateTaskInput, 'labelIds'> & { readonly tags?: readonly string[] };

export function buildBoard(inputs: readonly SeedInput[], base: Board = emptyBoard()): Board {
  const seedCtx = ctx(NOW, 'seed');
  return inputs.reduce((board, { tags = [], ...input }) => {
    const withLabels = tags.reduce((current, name) => {
      if (current.labels.some((label) => label.name.toLowerCase() === name.toLowerCase())) return current;
      return unwrapOk(addLabel(current, { name, color: labelColorForName(name) }, seedCtx));
    }, board);
    const labelIds = tags.flatMap((name) => {
      const found = withLabels.labels.find((label) => label.name.toLowerCase() === name.toLowerCase());
      return found ? [found.id] : [];
    });
    return unwrapOk(createTask(withLabels, { ...input, labelIds }, seedCtx));
  }, base);
}

export function buildWorkspace(inputs: readonly SeedInput[] = []): Workspace {
  const board = buildBoard(inputs);
  return { boards: [board], activeBoardId: board.id };
}

export function counterIds(prefix = 'new'): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

export interface TestStoreOptions {
  readonly theme?: Theme;
  readonly workspace?: Workspace;
  readonly preferences?: PreferencesPersistence;
  readonly serializer?: WorkspaceSerializer;
  /** Wraps the memory repository (e.g. to delay or record commits). */
  readonly wrap?: (repository: MemoryWorkspaceRepository) => WorkspacePersistence;
}

export interface TestStore {
  readonly store: BoardStore;
  readonly repository: MemoryWorkspaceRepository;
}

export function createTestStore(
  inputs: readonly SeedInput[] = [],
  options: TestStoreOptions = {},
): TestStore {
  const workspace = options.workspace ?? buildWorkspace(inputs);
  const newId = counterIds();
  const repository = createMemoryWorkspaceRepository({ initial: { workspace } });
  const deps: BoardStoreDeps = {
    workspace,
    persistence: options.wrap ? options.wrap(repository) : repository,
    themes: { load: () => options.theme ?? 'light', save: () => undefined },
    serializer: options.serializer ?? {
      serialize: exportWorkspaceToJson,
      deserialize: importWorkspaceFromJson,
    },
    createDemo: createSeedWorkspace,
    labelColor: labelColorForName,
    clock: () => NOW,
    newId,
    ...(options.preferences ? { preferences: options.preferences } : {}),
  };
  return { store: createBoardStore(deps), repository };
}

export function titlesIn(store: BoardStore, columnId: ColumnKey): string[] {
  return store.getColumnTasks(columnId).map((task) => task.title);
}

export interface Deferred {
  readonly change: PersistChange;
  resolve(result?: Result<void, PortError>): void;
}

/** Persistence whose `commit` stays pending until the test resolves it, to exercise the queue. */
export function createManualPersistence(repository: MemoryWorkspaceRepository): {
  readonly persistence: WorkspacePersistence;
  readonly pending: Deferred[];
} {
  const pending: Deferred[] = [];
  const persistence: WorkspacePersistence = {
    loadBoards: () => repository.loadBoards(),
    seedWorkspace: (bundle) => repository.seedWorkspace(bundle),
    loadEvents: (boardId) => repository.loadEvents(boardId),
    replaceAll: (workspace, events) => repository.replaceAll(workspace, events),
    commit: (change) =>
      new Promise((done) => {
        pending.push({
          change,
          resolve: (result) => {
            done(result ?? { ok: true, value: undefined });
          },
        });
      }),
  };
  return { persistence, pending };
}
