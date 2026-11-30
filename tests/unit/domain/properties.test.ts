import { describe, expect, it } from 'vitest';
import {
  addColumn,
  addComment,
  addLabel,
  addSubtask,
  archiveTask,
  blockTask,
  createTask,
  deleteTask,
  diffBoard,
  moveColumn,
  moveTask,
  removeColumn,
  removeLabel,
  renameColumn,
  restoreTask,
  setColumnWipLimit,
  setDoneColumn,
  toggleSubtask,
  unblockTask,
  updateLabel,
  updateTask,
  LABEL_COLORS,
} from '../../../src/domain/index.ts';
import type { Board, Ctx, DomainError, Result } from '../../../src/domain/index.ts';
import { emptyBoard, invariantViolations } from './helpers.ts';

/** Mulberry32: tiny deterministic PRNG. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Op = (board: Board, ctx: Ctx, pick: <T>(items: readonly T[]) => T | undefined, rnd: () => number) => Result<Board, DomainError>;

const NO_TASK = 'missing';

const ops: readonly Op[] = [
  (b, c, _p, r) => createTask(b, { title: `T${Math.floor(r() * 1000)}`, columnId: b.columns[Math.floor(r() * b.columns.length)]?.id, labelIds: b.labels.slice(0, 2).map((l) => l.id) }, c),
  (b, c, p) => updateTask(b, p(b.tasks)?.id ?? NO_TASK, { title: 'Editada', priority: 'high' }, c),
  (b, c, p) => updateTask(b, p(b.tasks)?.id ?? NO_TASK, { columnId: p(b.columns)?.id ?? 'x' }, c),
  (b, c, p, r) => moveTask(b, p(b.tasks)?.id ?? NO_TASK, p(b.columns)?.id ?? 'x', c, { index: Math.floor(r() * 4) }),
  (b, c, p) => moveTask(b, p(b.tasks)?.id ?? NO_TASK, p(b.columns)?.id ?? 'x', c, { enforceWipLimit: true }),
  (b, c, p) => deleteTask(b, p(b.tasks)?.id ?? NO_TASK, c),
  (b, c, p) => archiveTask(b, p(b.tasks)?.id ?? NO_TASK, c),
  (b, c, p) => restoreTask(b, p(b.tasks.filter((t) => t.archivedAt !== null))?.id ?? NO_TASK, c),
  (b, c, p) => blockTask(b, p(b.tasks)?.id ?? NO_TASK, 'motivo', c),
  (b, c, p) => unblockTask(b, p(b.tasks)?.id ?? NO_TASK, c),
  (b, c, p) => addSubtask(b, p(b.tasks)?.id ?? NO_TASK, { title: 'sub' }, c),
  (b, c, p) => {
    const task = p(b.tasks);
    return toggleSubtask(b, task?.id ?? NO_TASK, task?.subtasks[0]?.id ?? 'x', c);
  },
  (b, c, p) => addComment(b, p(b.tasks)?.id ?? NO_TASK, 'comentario', c),
  (b, c, _p, r) => addColumn(b, { title: `Col ${Math.floor(r() * 100)}`, wipLimit: r() < 0.5 ? null : 2, index: Math.floor(r() * (b.columns.length + 1)) }, c),
  (b, c, p, r) => moveColumn(b, p(b.columns)?.id ?? 'x', Math.floor(r() * b.columns.length), c),
  (b, c, p) => renameColumn(b, p(b.columns)?.id ?? 'x', 'Renombrada', c),
  (b, c, p, r) => setColumnWipLimit(b, p(b.columns)?.id ?? 'x', r() < 0.5 ? null : 1 + Math.floor(r() * 3), c),
  (b, c, p) => setDoneColumn(b, p(b.columns)?.id ?? 'x', c),
  (b, c, p) => {
    const target = p(b.columns);
    const others = b.columns.filter((col) => col.id !== target?.id);
    return removeColumn(b, target?.id ?? 'x', c, { moveTasksTo: p(others)?.id ?? 'x' });
  },
  (b, c, _p, r) => addLabel(b, { name: `L${Math.floor(r() * 6)}`, color: LABEL_COLORS[Math.floor(r() * LABEL_COLORS.length)] ?? 'red' }, c),
  (b, c, p) => updateLabel(b, p(b.labels)?.id ?? 'x', { color: 'teal' }, c),
  (b, c, p) => removeLabel(b, p(b.labels)?.id ?? 'x', c),
];

function runSequence(seed: number, steps: number): { successes: number; failures: number } {
  const rnd = prng(seed);
  const pick = <T,>(items: readonly T[]): T | undefined => items[Math.floor(rnd() * items.length)];
  let counter = 0;
  const makeCtx = (step: number): Ctx => ({
    now: `2026-01-01T00:${String(step % 60).padStart(2, '0')}:00.000Z`,
    newId: () => {
      counter += 1;
      return `p${seed}-${counter}`;
    },
  });

  let board = emptyBoard();
  let successes = 0;
  let failures = 0;
  for (let step = 0; step < steps; step += 1) {
    const op = ops[Math.floor(rnd() * ops.length)];
    if (op === undefined) continue;
    const context = makeCtx(step);
    const snapshot = JSON.stringify(board);
    const result = op(board, context, pick, rnd);
    if (result.ok) {
      successes += 1;
      expect(result.value.rev).toBe(board.rev + 1);
      expect(result.value.updatedAt).toBe(context.now);
      expect(invariantViolations(result.value), `seed ${seed} step ${step}`).toEqual([]);
      // The diff of any real transition never throws and is deterministic in size.
      const events = diffBoard(board, result.value, { ctx: makeCtx(step), origin: 'user' });
      expect(events.every((e) => e.boardId === board.id)).toBe(true);
      board = result.value;
    } else {
      failures += 1;
      expect(JSON.stringify(board)).toBe(snapshot);
    }
  }
  return { successes, failures };
}

describe('property: random op sequences', () => {
  for (const seed of [1, 7, 42, 2026, 99991]) {
    it(`seed ${seed}: invariants hold and rev increments by 1 per success`, () => {
      const { successes, failures } = runSequence(seed, 400);
      expect(successes).toBeGreaterThan(100);
      expect(failures).toBeGreaterThan(0);
    });
  }
});
