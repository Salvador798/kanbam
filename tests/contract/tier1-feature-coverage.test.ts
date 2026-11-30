import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TAG_SUGGESTIONS,
  DUE_DATE_STATUS_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  createDefaultColumns,
  getBoardWipEvaluations,
  getColumnWipEvaluation,
  getDueDateEvaluation,
  getSubtaskProgress,
  getTasksByColumn,
  isValidColumnId,
  isValidPriority,
  validateDueDate,
  validateLabelIds,
  validateLabelName,
  validateSubtaskTitle,
  validateWipLimit,
} from '../../src/domain/index.ts';
import type { Column } from '../../src/domain/index.ts';
import { ctx, unwrapOk } from '../support/v3.ts';
import {
  addSubtask,
  createBoard,
  createTask,
  deleteTask,
  makeTask,
  moveTask,
  removeSubtask,
  toggleSubtask,
  updateSubtaskTitle,
  updateTask,
  withLabels,
} from './kit.ts';

describe('Tier 1 — Feature Coverage (Happy Path)', () => {
  describe('Area 1: Columns & WIP Limits', () => {
    it('T1-01: initializes default 4-column board with Spanish titles, WIP limits and one Done column', () => {
      const board = createBoard();
      const columns = createDefaultColumns(ctx());

      expect(board.tasks).toEqual([]);
      expect(columns).toHaveLength(4);
      expect(new Set(columns.map((c) => c.id)).size).toBe(4);
      expect(columns.every((c) => c.id.length > 0)).toBe(true);
      expect(columns.map((c) => c.title)).toEqual([
        'Por hacer',
        'En progreso',
        'En revisión',
        'Completado',
      ]);
      expect(columns.map((c) => c.wipLimit)).toEqual([null, 3, 2, null]);
      expect(columns.map((c) => c.isDone)).toEqual([false, false, false, true]);
    });

    it('T1-02: validates any board column id with isValidColumnId (ids are arbitrary strings)', () => {
      const board = createBoard();
      for (const column of board.columns) {
        expect(isValidColumnId(board, column.id)).toBe(true);
      }
      const generated = createDefaultColumns(ctx());
      const custom = { ...board, columns: generated };
      for (const column of generated) {
        expect(isValidColumnId(custom, column.id)).toBe(true);
      }
      expect(isValidColumnId(custom, 'todo')).toBe(false);
    });

    it('T1-03: validates null and positive integer WIP limits', () => {
      expect(unwrapOk(validateWipLimit(null))).toBeNull();
      expect(unwrapOk(validateWipLimit(1))).toBe(1);
      expect(unwrapOk(validateWipLimit(5))).toBe(5);
    });

    it('T1-04: evaluates single-column WIP statuses (unlimited, within_limit, at_limit, exceeded)', () => {
      const unlimitedCol: Column = { id: 'todo', title: 'Por hacer', wipLimit: null, isDone: false };
      const limitThreeCol: Column = { id: 'in_progress', title: 'En progreso', wipLimit: 3, isDone: false };
      const limitTwoCol: Column = { id: 'in_review', title: 'En revisión', wipLimit: 2, isDone: false };

      expect(getColumnWipEvaluation(unlimitedCol, 4).status).toBe('unlimited');
      expect(getColumnWipEvaluation(limitThreeCol, 2).status).toBe('within_limit');
      expect(getColumnWipEvaluation(limitTwoCol, 2).status).toBe('at_limit');
      expect(getColumnWipEvaluation(limitTwoCol, 3).status).toBe('exceeded');
    });

    it('T1-05: evaluates board-wide WIP across all 4 columns and permits soft warning mode', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Revisión A', columnId: 'in_review', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Revisión B', columnId: 'in_review', priority: 'medium' }));

      const beforeExceed = getBoardWipEvaluations(board);
      expect(Object.keys(beforeExceed).sort()).toEqual(board.columns.map((c) => c.id).sort());
      expect(beforeExceed.todo.status).toBe('unlimited');
      expect(beforeExceed.in_progress.status).toBe('within_limit');
      expect(beforeExceed.in_review.status).toBe('at_limit');
      expect(beforeExceed.done.status).toBe('unlimited');

      const softBoard = unwrapOk(
        createTask(
          board,
          { title: 'Revisión C (suave)', columnId: 'in_review', priority: 'high' },
          { enforceWipLimit: false },
        ),
      );
      expect(getBoardWipEvaluations(softBoard).in_review.status).toBe('exceeded');
      expect(getTasksByColumn(softBoard, 'in_review')).toHaveLength(3);
    });
  });

  describe('Area 2: Task CRUD & Validation', () => {
    it('T1-06: exposes PRIORITIES, PRIORITY_LABELS in neutral Spanish, and valid isValidPriority guard', () => {
      expect(PRIORITIES).toEqual(['low', 'medium', 'high']);
      expect(PRIORITY_LABELS).toEqual({
        low: 'Baja',
        medium: 'Media',
        high: 'Alta',
      });
      for (const priority of PRIORITIES) {
        expect(isValidPriority(priority)).toBe(true);
      }
    });

    it('T1-07: creates a task with minimal required fields and sensible defaults', () => {
      const initial = createBoard();
      const updated = unwrapOk(
        createTask(initial, {
          title: 'Diseñar esquema',
          columnId: 'todo',
          priority: 'medium',
        }),
      );

      expect(initial.tasks).toHaveLength(0);
      expect(updated.tasks).toHaveLength(1);
      const created = updated.tasks[0];
      expect(created?.title).toBe('Diseñar esquema');
      expect(created?.description).toBe('');
      expect(created?.columnId).toBe('todo');
      expect(created?.order).toBe(0);
      expect(created?.priority).toBe('medium');
      expect(created?.labelIds).toEqual([]);
      expect(created?.startDate).toBeNull();
      expect(created?.estimate).toBeNull();
      expect(created?.blocked).toBeNull();
      expect(created?.archivedAt).toBeNull();
      expect(created?.comments).toEqual([]);
      expect(updated.rev).toBe(initial.rev + 1);
      expect(created?.dueDate).toBeNull();
      expect(created?.subtasks).toEqual([]);
      expect(created?.id.length).toBeGreaterThan(0);
      expect(created?.createdAt.length).toBeGreaterThan(0);
      expect(created?.updatedAt.length).toBeGreaterThan(0);
    });

    it('T1-08: creates a task with full enriched fields, trims title, and appends contiguous order', () => {
      const { board: labeled, ids } = withLabels(createBoard(), ['Feature', 'Testing']);
      let board = labeled;
      board = unwrapOk(createTask(board, { title: 'Primera tarea', columnId: 'todo', priority: 'low' }));

      board = unwrapOk(
        createTask(board, {
          title: '  Implementar guardas  ',
          description: 'Validar esquemas de entrada con precisión',
          columnId: 'todo',
          priority: 'high',
          labelIds: [ids.Feature ?? '', ids.Testing ?? ''],
          dueDate: '2026-12-20',
          startDate: '2026-12-01',
          estimate: 5,
        }),
      );

      const todoTasks = getTasksByColumn(board, 'todo');
      expect(todoTasks).toHaveLength(2);
      const second = todoTasks[1];
      expect(second?.title).toBe('Implementar guardas');
      expect(second?.description).toBe('Validar esquemas de entrada con precisión');
      expect(second?.priority).toBe('high');
      expect(second?.labelIds).toEqual([ids.Feature, ids.Testing]);
      expect(second?.dueDate).toBe('2026-12-20');
      expect(second?.startDate).toBe('2026-12-01');
      expect(second?.estimate).toBe(5);
      expect(second?.order).toBe(1);
    });

    it('T1-09: updates task title, description, priority, and updatedAt immutably', () => {
      const boardBefore = unwrapOk(
        createTask(createBoard(), {
          title: 'Borrador inicial',
          description: 'Texto previo',
          columnId: 'todo',
          priority: 'low',
        }),
      );
      const taskId = boardBefore.tasks[0]?.id ?? '';
      const fixedNow = '2026-11-27T16:00:00.000Z';

      const boardAfter = unwrapOk(
        updateTask(
          boardBefore,
          taskId,
          {
            title: '  Título refinado  ',
            description: 'Descripción actualizada',
            priority: 'high',
          },
          { now: fixedNow },
        ),
      );

      expect(boardBefore.tasks[0]?.title).toBe('Borrador inicial');
      expect(boardAfter.tasks[0]?.title).toBe('Título refinado');
      expect(boardAfter.tasks[0]?.description).toBe('Descripción actualizada');
      expect(boardAfter.tasks[0]?.priority).toBe('high');
      expect(boardAfter.tasks[0]?.updatedAt).toBe(fixedNow);
    });

    it('T1-10: deletes middle task and re-indexes remaining tasks contiguously without mutating input', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Uno', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Dos', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Tres', columnId: 'todo', priority: 'high' }));
      board = unwrapOk(createTask(board, { title: 'En curso', columnId: 'in_progress', priority: 'low' }));

      const todoTasks = getTasksByColumn(board, 'todo');
      const middleId = todoTasks[1]?.id ?? '';

      const afterDelete = unwrapOk(deleteTask(board, middleId));

      expect(getTasksByColumn(board, 'todo')).toHaveLength(3);
      const remainingTodo = getTasksByColumn(afterDelete, 'todo');
      expect(remainingTodo.map((t) => t.title)).toEqual(['Uno', 'Tres']);
      expect(remainingTodo.map((t) => t.order)).toEqual([0, 1]);
      expect(getTasksByColumn(afterDelete, 'in_progress')).toHaveLength(1);
    });

    it('T1-11: queries tasks per column sorted ascending by order', () => {
      const board = createBoard([
        makeTask({ id: 't-2', title: 'Segunda', columnId: 'todo', order: 1 }),
        makeTask({ id: 't-other', title: 'En revisión', columnId: 'in_review', order: 0 }),
        makeTask({ id: 't-1', title: 'Primera', columnId: 'todo', order: 0 }),
        makeTask({ id: 't-3', title: 'Tercera', columnId: 'todo', order: 2 }),
      ]);

      const todoSorted = getTasksByColumn(board, 'todo');
      expect(todoSorted.map((t) => t.id)).toEqual(['t-1', 't-2', 't-3']);
      expect(todoSorted.map((t) => t.order)).toEqual([0, 1, 2]);
    });
  });

  describe('Area 3: Multi-Tag Support', () => {
    it('T1-12: exposes expected preset tag suggestions', () => {
      expect(DEFAULT_TAG_SUGGESTIONS).toEqual(['UI', 'Bug', 'Feature', 'Docs', 'Refactor', 'Testing']);
    });

    it('T1-13: validates single and multiple existing label ids', () => {
      const { board, ids } = withLabels(createBoard(), ['UI', 'Testing', 'Docs']);
      expect(unwrapOk(validateLabelIds(board, [ids.UI ?? '']))).toEqual([ids.UI]);
      expect(unwrapOk(validateLabelIds(board, [ids.UI ?? '', ids.Testing ?? '', ids.Docs ?? '']))).toEqual([
        ids.UI,
        ids.Testing,
        ids.Docs,
      ]);
    });

    it('T1-14: trims surrounding whitespace from label names', () => {
      expect(unwrapOk(validateLabelName('  UI  '))).toBe('UI');
      expect(unwrapOk(validateLabelName('\tBug\n'))).toBe('Bug');
    });

    it('T1-15: deduplicates repeated label ids preserving first-seen order', () => {
      const { board, ids } = withLabels(createBoard(), ['Feature', 'UI', 'Docs']);
      const feature = ids.Feature ?? '';
      const ui = ids.UI ?? '';
      const docs = ids.Docs ?? '';
      expect(unwrapOk(validateLabelIds(board, [feature, ui, feature, ui, docs]))).toEqual([
        feature,
        ui,
        docs,
      ]);
    });

    it('T1-16: creates task with multiple labels and clears labels via updateTask', () => {
      const { board: labeled, ids } = withLabels(createBoard(), ['UI', 'Refactor']);
      const boardWithTask = unwrapOk(
        createTask(labeled, {
          title: 'Refactorizar vista',
          columnId: 'todo',
          priority: 'medium',
          labelIds: [ids.UI ?? '', ids.Refactor ?? ''],
        }),
      );
      const taskId = boardWithTask.tasks[0]?.id ?? '';
      expect(boardWithTask.tasks[0]?.labelIds).toEqual([ids.UI, ids.Refactor]);

      const clearedBoard = unwrapOk(updateTask(boardWithTask, taskId, { labelIds: [] }));
      expect(clearedBoard.tasks[0]?.labelIds).toEqual([]);
    });
  });

  describe('Area 4: Optional Due Date & Expiration Status', () => {
    it('T1-17: validates null and valid YYYY-MM-DD calendar date strings', () => {
      expect(unwrapOk(validateDueDate(null))).toBeNull();
      expect(unwrapOk(validateDueDate('2026-12-15'))).toBe('2026-12-15');
    });

    it('T1-18: evaluates null due date as none with Spanish label Sin fecha', () => {
      const evaluation = getDueDateEvaluation(null, '2026-11-27');
      expect(evaluation.status).toBe('none');
      expect(evaluation.label).toBe(DUE_DATE_STATUS_LABELS.none);
      expect(evaluation.label).toBe('Sin fecha');
    });

    it('T1-19: evaluates future due date (>3 days ahead) as on_track with Spanish label En plazo', () => {
      const evaluation = getDueDateEvaluation('2026-12-05', '2026-11-27');
      expect(evaluation.status).toBe('on_track');
      expect(evaluation.label).toBe(DUE_DATE_STATUS_LABELS.on_track);
      expect(evaluation.label).toBe('En plazo');
    });

    it('T1-20: evaluates near due date (1-3 days ahead) as due_soon with Spanish label Próxima a vencer', () => {
      const evaluation = getDueDateEvaluation('2026-11-29', '2026-11-27');
      expect(evaluation.status).toBe('due_soon');
      expect(evaluation.label).toBe(DUE_DATE_STATUS_LABELS.due_soon);
      expect(evaluation.label).toBe('Próxima a vencer');
    });

    it('T1-21: evaluates past due date with Date reference as overdue with Spanish label Vencida', () => {
      const evaluation = getDueDateEvaluation('2026-11-20', new Date('2026-11-27T12:00:00.000Z'));
      expect(evaluation.status).toBe('overdue');
      expect(evaluation.label).toBe(DUE_DATE_STATUS_LABELS.overdue);
      expect(evaluation.label).toBe('Vencida');
    });
  });

  describe('Area 5: Subtasks & Progress', () => {
    it('T1-22: validates and trims valid subtask title', () => {
      expect(unwrapOk(validateSubtaskTitle('  Escribir pruebas  '))).toBe('Escribir pruebas');
    });

    it('T1-23: adds a subtask to an existing task immutably and updates updatedAt', () => {
      const boardBefore = unwrapOk(
        createTask(createBoard(), {
          title: 'Preparar lanzamiento',
          columnId: 'todo',
          priority: 'high',
        }),
      );
      const taskId = boardBefore.tasks[0]?.id ?? '';
      const fixedNow = '2026-11-27T17:00:00.000Z';

      const boardAfter = unwrapOk(
        addSubtask(boardBefore, taskId, { title: 'Crear archivo' }, { now: fixedNow }),
      );

      expect(boardBefore.tasks[0]?.subtasks).toHaveLength(0);
      const subtasks = boardAfter.tasks[0]?.subtasks ?? [];
      expect(subtasks).toHaveLength(1);
      expect(subtasks[0]?.title).toBe('Crear archivo');
      expect(subtasks[0]?.completed).toBe(false);
      expect(boardAfter.tasks[0]?.updatedAt).toBe(fixedNow);
    });

    it('T1-24: updates subtask title while preserving completion state', () => {
      let board = unwrapOk(
        createTask(createBoard(), { title: 'Documentación', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, taskId, { title: 'Borrador' }));
      const subtaskId = board.tasks[0]?.subtasks[0]?.id ?? '';
      board = unwrapOk(toggleSubtask(board, taskId, subtaskId));

      const fixedNow = '2026-11-27T18:00:00.000Z';
      const updated = unwrapOk(
        updateSubtaskTitle(board, taskId, subtaskId, '  Actualizar contrato  ', fixedNow),
      );

      expect(updated.tasks[0]?.subtasks[0]?.title).toBe('Actualizar contrato');
      expect(updated.tasks[0]?.subtasks[0]?.completed).toBe(true);
      expect(updated.tasks[0]?.updatedAt).toBe(fixedNow);
    });

    it('T1-25: toggles subtask completion state back and forth', () => {
      let board = unwrapOk(
        createTask(createBoard(), { title: 'Checklist', columnId: 'todo', priority: 'medium' }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, taskId, { title: 'Verificar casos' }));
      const subtaskId = board.tasks[0]?.subtasks[0]?.id ?? '';

      const firstToggle = unwrapOk(toggleSubtask(board, taskId, subtaskId, '2026-11-27T18:10:00.000Z'));
      expect(firstToggle.tasks[0]?.subtasks[0]?.completed).toBe(true);
      expect(firstToggle.tasks[0]?.updatedAt).toBe('2026-11-27T18:10:00.000Z');

      const secondToggle = unwrapOk(
        toggleSubtask(firstToggle, taskId, subtaskId, '2026-11-27T18:20:00.000Z'),
      );
      expect(secondToggle.tasks[0]?.subtasks[0]?.completed).toBe(false);
      expect(secondToggle.tasks[0]?.updatedAt).toBe('2026-11-27T18:20:00.000Z');
    });

    it('T1-26: removes subtask and computes SubtaskProgress label and percentage', () => {
      let board = unwrapOk(
        createTask(createBoard(), { title: 'Pruebas unitarias', columnId: 'in_progress', priority: 'high' }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, taskId, { title: 'Subtarea 1' }));
      board = unwrapOk(addSubtask(board, taskId, { title: 'Subtarea 2' }));
      board = unwrapOk(addSubtask(board, taskId, { title: 'Subtarea 3' }));

      const sub1 = board.tasks[0]?.subtasks[0]?.id ?? '';
      const sub2 = board.tasks[0]?.subtasks[1]?.id ?? '';

      board = unwrapOk(toggleSubtask(board, taskId, sub1));
      board = unwrapOk(removeSubtask(board, taskId, sub2, '2026-11-27T19:00:00.000Z'));

      const remaining = board.tasks[0]?.subtasks ?? [];
      expect(remaining).toHaveLength(2);
      expect(getSubtaskProgress(remaining)).toEqual({
        completed: 1,
        total: 2,
        percentage: 50,
        label: '1/2',
      });
    });
  });

  describe('Area 6: Task Move & Reorder', () => {
    it('T1-27: moves task across columns appending at end when targetIndex is omitted', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Todo A', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Todo B', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Progreso 1', columnId: 'in_progress', priority: 'high' }));

      const todoAId = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      const moved = unwrapOk(moveTask(board, todoAId, 'in_progress'));

      expect(getTasksByColumn(moved, 'todo').map((t) => [t.title, t.order])).toEqual([['Todo B', 0]]);
      expect(getTasksByColumn(moved, 'in_progress').map((t) => [t.title, t.order])).toEqual([
        ['Progreso 1', 0],
        ['Todo A', 1],
      ]);
    });

    it('T1-28: moves task across columns to explicit index 0 and middle index', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Todo 1', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Todo 2', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Prog A', columnId: 'in_progress', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Prog B', columnId: 'in_progress', priority: 'high' }));

      const todo1Id = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      board = unwrapOk(moveTask(board, todo1Id, 'in_progress', 1));
      expect(getTasksByColumn(board, 'in_progress').map((t) => [t.title, t.order])).toEqual([
        ['Prog A', 0],
        ['Todo 1', 1],
        ['Prog B', 2],
      ]);

      const todo2Id = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      const boardAtZero = unwrapOk(moveTask(board, todo2Id, 'in_progress', 0));
      expect(getTasksByColumn(boardAtZero, 'in_progress').map((t) => [t.title, t.order])).toEqual([
        ['Todo 2', 0],
        ['Prog A', 1],
        ['Todo 1', 2],
        ['Prog B', 3],
      ]);
    });

    it('T1-29: reorders task downward within the same column', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'A', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'B', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'C', columnId: 'todo', priority: 'high' }));

      const idA = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      const reordered = unwrapOk(moveTask(board, idA, 'todo', 2));

      expect(getTasksByColumn(reordered, 'todo').map((t) => [t.title, t.order])).toEqual([
        ['B', 0],
        ['C', 1],
        ['A', 2],
      ]);
    });

    it('T1-30: reorders task upward within the same column', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'A', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'B', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'C', columnId: 'todo', priority: 'high' }));

      const idC = getTasksByColumn(board, 'todo')[2]?.id ?? '';
      const reordered = unwrapOk(moveTask(board, idC, 'todo', 0));

      expect(getTasksByColumn(reordered, 'todo').map((t) => [t.title, t.order])).toEqual([
        ['C', 0],
        ['A', 1],
        ['B', 2],
      ]);
    });

    it('T1-31: moves task across columns with enforceWipLimit: true when capacity allows', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Origen', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Revisión 1', columnId: 'in_review', priority: 'high' }));

      const originId = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      const fixedNow = '2026-11-27T19:30:00.000Z';
      const moved = unwrapOk(
        moveTask(board, originId, 'in_review', 0, { enforceWipLimit: true, now: fixedNow }),
      );

      expect(getTasksByColumn(board, 'todo')).toHaveLength(1);
      const inReview = getTasksByColumn(moved, 'in_review');
      expect(inReview.map((t) => [t.title, t.order])).toEqual([
        ['Origen', 0],
        ['Revisión 1', 1],
      ]);
      expect(inReview[0]?.updatedAt).toBe(fixedNow);
    });
  });
});
