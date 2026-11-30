import { describe, expect, it } from 'vitest';
import {
  getBoardWipEvaluations,
  getDueDateEvaluation,
  getSubtaskProgress,
  getTasksByColumn,
} from '../../src/domain/index.ts';
import type { Board } from '../../src/domain/index.ts';
import { unwrapOk } from '../support/v3.ts';
import {
  addSubtask,
  createBoard,
  createTask,
  deleteTask,
  makeTask,
  moveTask,
  toggleSubtask,
  unwrapErr,
  updateTask,
  withLabels,
} from './kit.ts';

const LABEL_NAMES = ['UI', 'Bug', 'Feature', 'Testing', 'Refactor', 'Docs'] as const;

/** Seven-card Spanish backlog spread over the four default columns (replaces the v2 demo seed). */
function sprintBoard(): { readonly board: Board; readonly ids: Readonly<Record<string, string>> } {
  const { board, ids } = withLabels(createBoard(), LABEL_NAMES);
  const seeded: Board = {
    ...board,
    tasks: [
      makeTask({ id: 's1', title: 'Definir arquitectura', columnId: 'todo', order: 0, dueDate: '2026-11-30' }),
      makeTask({ id: 's2', title: 'Escribir documentación', columnId: 'todo', order: 1, labelIds: [ids.Docs ?? ''] }),
      makeTask({ id: 's3', title: 'Preparar entorno', columnId: 'todo', order: 2 }),
      makeTask({ id: 's4', title: 'Implementar tablero', columnId: 'in_progress', order: 0 }),
      makeTask({ id: 's5', title: 'Pulir interfaz', columnId: 'in_progress', order: 1, labelIds: [ids.UI ?? ''] }),
      makeTask({ id: 's6', title: 'Revisar accesibilidad', columnId: 'in_review', order: 0 }),
      makeTask({ id: 's7', title: 'Publicar versión inicial', columnId: 'done', order: 0 }),
    ],
  };
  return { board: seeded, ids };
}

function roundTrip(board: Board): Board {
  return JSON.parse(JSON.stringify(board)) as Board;
}

describe('Tier 4 — Real-World Neutral-Spanish Kanban Workflows', () => {
  it('T4-01: Ciclo completo de sprint en español con WIP estricto y subtareas', () => {
    const { board: initialBoard, ids } = sprintBoard();
    expect(initialBoard.tasks).toHaveLength(7);

    let board = initialBoard;
    // Ensure `in_review` (wipLimit: 2) reaches exact capacity (`at_limit`)
    const inReviewCol = board.columns.find((c) => c.id === 'in_review');
    const reviewLimit = inReviewCol?.wipLimit ?? 2;
    while (getTasksByColumn(board, 'in_review').length < reviewLimit) {
      const candidate = getTasksByColumn(board, 'todo')[0] ?? getTasksByColumn(board, 'in_progress')[0];
      if (!candidate) {
        board = unwrapOk(
          createTask(board, {
            title: 'Revisar accesibilidad de tarjetas',
            columnId: 'in_review',
            priority: 'high',
            labelIds: [ids.UI ?? ''],
          }),
        );
      } else {
        board = unwrapOk(moveTask(board, candidate.id, 'in_review', undefined, { enforceWipLimit: true }));
      }
    }
    expect(getBoardWipEvaluations(board).in_review.status).toBe('at_limit');

    // Create a pending task in `todo` and verify strict WIP blocks moving it into `in_review`
    board = unwrapOk(
      createTask(board, {
        title: 'Auditar contraste en modo oscuro',
        columnId: 'todo',
        priority: 'high',
        labelIds: [ids.UI ?? '', ids.Testing ?? ''],
      }),
    );
    const pendingTask = getTasksByColumn(board, 'todo').find(
      (t) => t.title === 'Auditar contraste en modo oscuro',
    );
    const pendingId = pendingTask?.id ?? '';
    expect(
      unwrapErr(moveTask(board, pendingId, 'in_review', 0, { enforceWipLimit: true })).code,
    ).toBe('WIP_LIMIT_EXCEEDED');

    // Prepare an `in_review` task with 3 subtasks and complete all of them (`3/3`, 100%)
    const reviewTarget = getTasksByColumn(board, 'in_review')[0];
    const reviewTargetId = reviewTarget?.id ?? '';
    while ((board.tasks.find((t) => t.id === reviewTargetId)?.subtasks.length ?? 0) < 3) {
      const currentCount = board.tasks.find((t) => t.id === reviewTargetId)?.subtasks.length ?? 0;
      board = unwrapOk(
        addSubtask(board, reviewTargetId, { title: `Verificación ${currentCount + 1}` }),
      );
    }
    const subtasksToComplete = board.tasks.find((t) => t.id === reviewTargetId)?.subtasks ?? [];
    for (const sub of subtasksToComplete) {
      if (!sub.completed) {
        board = unwrapOk(toggleSubtask(board, reviewTargetId, sub.id, '2026-11-27T16:05:00.000Z'));
      }
    }
    const completedTask = board.tasks.find((t) => t.id === reviewTargetId);
    const completedProgress = getSubtaskProgress(completedTask?.subtasks ?? []);
    expect(completedProgress.percentage).toBe(100);
    expect(completedProgress.label).toBe(
      `${completedProgress.total}/${completedProgress.total}`,
    );

    // Move completed card from `in_review` to `done` (Completado), freeing capacity
    board = unwrapOk(
      moveTask(board, reviewTargetId, 'done', 0, {
        enforceWipLimit: true,
        now: '2026-11-27T16:10:00.000Z',
      }),
    );
    expect(getBoardWipEvaluations(board).in_review.status).toBe('within_limit');

    // Now the blocked task moves cleanly into `in_review`
    board = unwrapOk(
      moveTask(board, pendingId, 'in_review', 0, {
        enforceWipLimit: true,
        now: '2026-11-27T16:15:00.000Z',
      }),
    );

    // A serialized snapshot restores the exact final sprint state
    const reloaded = roundTrip(board);
    expect(reloaded).toEqual(board);
    expect(getTasksByColumn(reloaded, 'done')[0]?.id).toBe(reviewTargetId);
    expect(getTasksByColumn(reloaded, 'in_review')[0]?.id).toBe(pendingId);
    expect(board.rev).toBeGreaterThan(initialBoard.rev);
  });

  it('T4-02: Creación, refinamiento, etiquetado y control de vencimientos', () => {
    const fixedRef = new Date('2026-11-27T12:00:00.000Z');
    const { board: initialBoard, ids } = sprintBoard();
    const bug = ids.Bug ?? '';
    const refactor = ids.Refactor ?? '';

    let board = initialBoard;
    board = unwrapOk(
      createTask(board, {
        title: '  Corregir fuga de memoria en caché  ',
        columnId: 'todo',
        priority: 'high',
        labelIds: [bug, refactor, bug],
        dueDate: '2026-11-29',
      }),
    );

    const created = getTasksByColumn(board, 'todo').find(
      (t) => t.title === 'Corregir fuga de memoria en caché',
    );
    const createdId = created?.id ?? '';
    expect(created?.labelIds).toEqual([bug, refactor]);
    expect(getDueDateEvaluation(created?.dueDate ?? null, fixedRef)).toMatchObject({
      status: 'due_soon',
      label: 'Próxima a vencer',
    });

    board = unwrapOk(addSubtask(board, createdId, { title: 'Reproducir fuga con perfilador' }));
    board = unwrapOk(addSubtask(board, createdId, { title: 'Liberar referencias al desmontar' }));

    board = unwrapOk(
      updateTask(
        board,
        createdId,
        { description: 'Limpiar suscripciones pendientes al cerrar vista' },
        { now: '2026-11-27T17:00:00.000Z' },
      ),
    );
    board = unwrapOk(
      moveTask(board, createdId, 'in_progress', 0, { now: '2026-11-27T17:05:00.000Z' }),
    );

    const reloaded = roundTrip(board);
    const inProgress = getTasksByColumn(reloaded, 'in_progress');
    expect(inProgress[0]?.id).toBe(createdId);
    expect(inProgress[0]?.labelIds).toEqual([bug, refactor]);
    expect(inProgress[0]?.subtasks).toHaveLength(2);
    for (const { id: colId } of reloaded.columns) {
      const colTasks = getTasksByColumn(reloaded, colId);
      expect(colTasks.map((t) => t.order)).toEqual(colTasks.map((_, idx) => idx));
    }
  });

  it('T4-06: Limpieza de backlog y reordenamiento masivo multi-columna', () => {
    const { board: initialBoard, ids } = sprintBoard();
    let board = initialBoard;

    // Add 2 new backlog items in `todo`
    board = unwrapOk(
      createTask(board, {
        title: 'Prioridad 1: Corregir bloqueo de teclado',
        columnId: 'todo',
        priority: 'high',
        labelIds: [ids.Bug ?? '', ids.UI ?? ''],
        dueDate: '2026-11-28',
      }),
    );
    board = unwrapOk(
      createTask(board, {
        title: 'Prioridad 2: Optimizar exportación JSON',
        columnId: 'todo',
        priority: 'medium',
        labelIds: [ids.Refactor ?? ''],
      }),
    );

    // Delete 1 obsolete task from `todo` (oldest existing task)
    const todoBeforeDelete = getTasksByColumn(board, 'todo');
    const obsoleteId = todoBeforeDelete[0]?.id ?? '';
    board = unwrapOk(deleteTask(board, obsoleteId));

    // Reorder the two new priority items to indices 0 and 1 in `todo`
    const prio1Id =
      getTasksByColumn(board, 'todo').find((t) =>
        t.title.startsWith('Prioridad 1'),
      )?.id ?? '';
    const prio2Id =
      getTasksByColumn(board, 'todo').find((t) =>
        t.title.startsWith('Prioridad 2'),
      )?.id ?? '';

    board = unwrapOk(moveTask(board, prio1Id, 'todo', 0));
    board = unwrapOk(moveTask(board, prio2Id, 'todo', 1));
    expect(getTasksByColumn(board, 'todo').slice(0, 2).map((t) => t.id)).toEqual([prio1Id, prio2Id]);

    // Promote top task across the full workflow: todo -> in_progress -> in_review -> done
    board = unwrapOk(moveTask(board, prio1Id, 'in_progress', 0));
    board = unwrapOk(moveTask(board, prio1Id, 'in_review', 0));
    board = unwrapOk(moveTask(board, prio1Id, 'done', 0));

    // Verify zero duplicate IDs, contiguous order in all 4 columns, and accurate WIP evaluations
    const allIds = new Set(board.tasks.map((t) => t.id));
    expect(allIds.size).toBe(board.tasks.length);

    const wipEvaluations = getBoardWipEvaluations(board);
    for (const { id: colId } of board.columns) {
      const colTasks = getTasksByColumn(board, colId);
      expect(colTasks.map((t) => t.order)).toEqual(colTasks.map((_, idx) => idx));
      expect(wipEvaluations[colId]).toBeDefined();
    }
    expect(getTasksByColumn(board, 'done')[0]?.id).toBe(prio1Id);

    // A serialized snapshot round-trips losslessly
    expect(roundTrip(board)).toEqual(board);
  });
});
