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

describe('Tier 3 — Cross-Feature Combinations & Runtime Isolation', () => {
  it('T3-01: Columns/WIP x Move/Reorder x Update enforcement and release lifecycle', () => {
    let board = createBoard();
    board = unwrapOk(createTask(board, { title: 'Pendiente', columnId: 'todo', priority: 'high' }));
    board = unwrapOk(createTask(board, { title: 'Revisión 1', columnId: 'in_review', priority: 'low' }));
    board = unwrapOk(createTask(board, { title: 'Revisión 2', columnId: 'in_review', priority: 'medium' }));

    expect(getBoardWipEvaluations(board).in_review.status).toBe('at_limit');

    const pendingId = getTasksByColumn(board, 'todo')[0]?.id ?? '';
    const rev1Id = getTasksByColumn(board, 'in_review')[0]?.id ?? '';
    const rev2Id = getTasksByColumn(board, 'in_review')[1]?.id ?? '';

    expect(unwrapErr(moveTask(board, pendingId, 'in_review', 0, { enforceWipLimit: true })).code).toBe(
      'WIP_LIMIT_EXCEEDED',
    );

    // Same-column reorder succeeds even at WIP limit
    board = unwrapOk(moveTask(board, rev2Id, 'in_review', 0, { enforceWipLimit: true }));
    expect(getTasksByColumn(board, 'in_review').map((t) => t.id)).toEqual([rev2Id, rev1Id]);

    // Moving a task out via updateTask lowers WIP below limit
    board = unwrapOk(updateTask(board, rev1Id, { columnId: 'done' }, { enforceWipLimit: true }));
    expect(getBoardWipEvaluations(board).in_review.status).toBe('within_limit');

    // Previously blocked move now succeeds
    board = unwrapOk(moveTask(board, pendingId, 'in_review', 1, { enforceWipLimit: true }));
    expect(getBoardWipEvaluations(board).in_review.status).toBe('at_limit');
    expect(getTasksByColumn(board, 'in_review').map((t) => t.id)).toEqual([rev2Id, pendingId]);
  });

  it('T3-02: Tags x Subtasks x Task Update preserves subtasks while normalizing updated tags', () => {
    const { board: labeled, ids } = withLabels(createBoard(), ['UI', 'Bug', 'Feature', 'Testing']);
    const ui = ids.UI ?? '';
    const bug = ids.Bug ?? '';
    const feature = ids.Feature ?? '';
    const testing = ids.Testing ?? '';
    let board = unwrapOk(
      createTask(labeled, {
        title: 'Diseñar componentes',
        columnId: 'todo',
        priority: 'medium',
        labelIds: [ui, ui, bug],
      }),
    );
    const taskId = board.tasks[0]?.id ?? '';
    expect(board.tasks[0]?.labelIds).toEqual([ui, bug]);

    board = unwrapOk(addSubtask(board, taskId, { title: 'Sub 1' }));
    board = unwrapOk(addSubtask(board, taskId, { title: 'Sub 2' }));
    board = unwrapOk(addSubtask(board, taskId, { title: 'Sub 3' }));
    const sub1Id = board.tasks[0]?.subtasks[0]?.id ?? '';
    board = unwrapOk(toggleSubtask(board, taskId, sub1Id));

    board = unwrapOk(
      updateTask(board, taskId, {
        title: 'Diseñar componentes accesibles',
        labelIds: [feature, testing, feature],
      }),
    );

    const updatedTask = board.tasks[0];
    expect(updatedTask?.title).toBe('Diseñar componentes accesibles');
    expect(updatedTask?.labelIds).toEqual([feature, testing]);
    expect(updatedTask?.subtasks).toHaveLength(3);
    expect(getSubtaskProgress(updatedTask?.subtasks ?? [])).toEqual({
      completed: 1,
      total: 3,
      percentage: 33,
      label: '1/3',
    });
  });

  it('T3-03: Due Dates x Reference Date evaluates temporal drift purely', () => {
    const fiveDaysLater = '2026-12-02';
    const board: Board = createBoard([
      makeTask({ id: 'a', dueDate: '2026-11-28', order: 0 }),
      makeTask({ id: 'b', dueDate: '2026-12-20', order: 1 }),
      makeTask({ id: 'c', dueDate: null, order: 2 }),
      makeTask({ id: 'd', dueDate: '2026-11-29', order: 3 }),
    ]);
    const snapshot = structuredClone(board);

    const dueSoonAtDayZero = board.tasks.filter(
      (t) => getDueDateEvaluation(t.dueDate, '2026-11-27').status === 'due_soon',
    );
    expect(dueSoonAtDayZero.map((t) => t.id)).toEqual(['a', 'd']);

    for (const task of dueSoonAtDayZero) {
      expect(getDueDateEvaluation(task.dueDate, fiveDaysLater).status).toBe('overdue');
    }
    expect(board).toEqual(snapshot);
  });

  it('T3-04: Task Delete x Move/Reorder x Contiguous Order across columns', () => {
    let board = createBoard();
    board = unwrapOk(createTask(board, { title: 'T0', columnId: 'todo', priority: 'low' }));
    board = unwrapOk(createTask(board, { title: 'T1', columnId: 'todo', priority: 'medium' }));
    board = unwrapOk(createTask(board, { title: 'T2', columnId: 'todo', priority: 'high' }));
    board = unwrapOk(createTask(board, { title: 'T3', columnId: 'todo', priority: 'low' }));

    const todoTasks = getTasksByColumn(board, 'todo');
    const id0 = todoTasks[0]?.id ?? '';
    const id1 = todoTasks[1]?.id ?? '';

    board = unwrapOk(moveTask(board, id1, 'in_progress'));
    board = unwrapOk(deleteTask(board, id0));

    const remainingTodo = getTasksByColumn(board, 'todo');
    expect(remainingTodo.map((t) => [t.title, t.order])).toEqual([
      ['T2', 0],
      ['T3', 1],
    ]);

    const inProgress = getTasksByColumn(board, 'in_progress');
    expect(inProgress.map((t) => [t.title, t.order])).toEqual([['T1', 0]]);
  });

  it('T3-10: WIP exceeded board survives a JSON round-trip with exceeded status intact', () => {
    let board = createBoard();
    board = unwrapOk(
      createTask(board, { title: 'Rev 1', columnId: 'in_review', priority: 'low' }, { enforceWipLimit: false }),
    );
    board = unwrapOk(
      createTask(board, { title: 'Rev 2', columnId: 'in_review', priority: 'medium' }, { enforceWipLimit: false }),
    );
    board = unwrapOk(
      createTask(board, { title: 'Rev 3', columnId: 'in_review', priority: 'high' }, { enforceWipLimit: false }),
    );

    expect(getBoardWipEvaluations(board).in_review.status).toBe('exceeded');

    const restored = JSON.parse(JSON.stringify(board)) as Board;

    expect(restored).toEqual(board);
    expect(getBoardWipEvaluations(restored).in_review.status).toBe('exceeded');
    expect(getTasksByColumn(restored, 'in_review')).toHaveLength(3);
  });

  it('T3-13: Runtime browser-global isolation check verifies pure domain runs with window/localStorage undefined', () => {
    expect(Reflect.get(globalThis, 'window')).toBeUndefined();
    expect(Reflect.get(globalThis, 'localStorage')).toBeUndefined();

    const { board: labeled, ids } = withLabels(createBoard(), ['Testing', 'Refactor']);
    let board = labeled;
    board = unwrapOk(
      createTask(board, {
        title: 'Dominio puro sin navegador',
        description: 'Ejecutado en Node sin DOM ni localStorage',
        columnId: 'todo',
        priority: 'high',
        labelIds: [ids.Testing ?? '', ids.Refactor ?? ''],
        dueDate: '2026-11-30',
      }),
    );
    const taskId = board.tasks[0]?.id ?? '';
    board = unwrapOk(addSubtask(board, taskId, { title: 'Validar aislamiento' }));
    const subId = board.tasks[0]?.subtasks[0]?.id ?? '';
    board = unwrapOk(toggleSubtask(board, taskId, subId));
    board = unwrapOk(updateTask(board, taskId, { description: 'Verificado en entorno puro' }));
    board = unwrapOk(moveTask(board, taskId, 'in_progress', 0, { enforceWipLimit: true }));

    expect(getBoardWipEvaluations(board).in_progress.status).toBe('within_limit');
    expect(getDueDateEvaluation(board.tasks[0]?.dueDate ?? null, '2026-11-27').status).toBe('due_soon');
    expect(getSubtaskProgress(board.tasks[0]?.subtasks ?? []).label).toBe('1/1');

    board = unwrapOk(deleteTask(board, taskId));
    expect(board.tasks).toHaveLength(0);
  });
});
