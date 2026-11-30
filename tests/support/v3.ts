import type { Board, Ctx, Result } from '../../src/domain/model.ts';

export const FIXED_NOW = '2026-01-15T10:00:00.000Z';

/** Deterministic context: fixed clock and incremental ids (`id-1`, `id-2`, ...). */
export function ctx(now: string = FIXED_NOW, prefix = 'id'): Ctx {
  let counter = 0;
  return {
    now,
    newId: () => {
      counter += 1;
      return `${prefix}-${counter}`;
    },
  };
}

/** A valid v3 board: four default-like columns (the last one is Done) and no tasks. */
export function emptyBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: 'board-test',
    name: 'Test board',
    rev: 0,
    columns: [
      { id: 'todo', title: 'Por hacer', wipLimit: null, isDone: false },
      { id: 'in_progress', title: 'En progreso', wipLimit: 3, isDone: false },
      { id: 'in_review', title: 'En revisión', wipLimit: 2, isDone: false },
      { id: 'done', title: 'Completado', wipLimit: null, isDone: true },
    ],
    labels: [],
    tasks: [],
    templates: [],
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    archivedAt: null,
    ...overrides,
  };
}

/** Returns the value of an `ok` result, failing loudly otherwise. */
export function unwrapOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}
