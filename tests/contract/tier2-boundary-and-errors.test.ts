import { describe, expect, it } from 'vitest';
import {
  DESCRIPTION_MAX_LENGTH,
  DUE_SOON_THRESHOLD_DAYS,
  LABEL_NAME_MAX_LENGTH,
  MAX_TAGS_PER_TASK,
  SUBTASK_TITLE_MAX_LENGTH,
  TAG_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  addLabel,
  getDueDateEvaluation,
  getSubtaskProgress,
  getTasksByColumn,
  isValidColumnId,
  isValidPriority,
  validateDescription,
  validateDueDate,
  validateLabelIds,
  validateLabelName,
  validateSubtaskTitle,
  validateTaskTitle,
  validateWipLimit,
} from '../../src/domain/index.ts';
import type { ColumnId, Priority, Subtask } from '../../src/domain/index.ts';
import { ctx, unwrapOk } from '../support/v3.ts';
import {
  addSubtask,
  createBoard,
  createTask,
  deleteTask,
  moveTask,
  removeSubtask,
  toggleSubtask,
  unwrapErr,
  updateSubtaskTitle,
  updateTask,
  withLabels,
} from './kit.ts';

describe('Tier 2 — Boundary Conditions & Error Handling', () => {
  describe('Area 1: Columns & WIP Limits', () => {
    it('T2-01: rejects invalid column IDs in isValidColumnId and createTask', () => {
      const invalidValues: readonly unknown[] = ['backlog', '', null, 123, 'Por hacer'];
      const board = createBoard();
      for (const value of invalidValues) {
        expect(isValidColumnId(board, value)).toBe(false);
      }

      const err = unwrapErr(
        createTask(board, {
          title: 'Tarea en columna inválida',
          columnId: 'backlog' as ColumnId,
          priority: 'medium',
        }),
      );
      expect(err.code).toBe('INVALID_COLUMN');
    });

    it('T2-02: rejects 0, negative, float, NaN, and Infinity WIP limits', () => {
      for (const badLimit of [0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const err = unwrapErr(validateWipLimit(badLimit));
        expect(err.code).toBe('INVALID_WIP_LIMIT');
      }
    });

    it('T2-03: blocks createTask when target column is at WIP limit and enforceWipLimit is true', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Rev 1', columnId: 'in_review', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Rev 2', columnId: 'in_review', priority: 'medium' }));

      const err = unwrapErr(
        createTask(
          board,
          { title: 'Rev 3 bloqueada', columnId: 'in_review', priority: 'high' },
          { enforceWipLimit: true },
        ),
      );
      expect(err.code).toBe('WIP_LIMIT_EXCEEDED');
      expect(getTasksByColumn(board, 'in_review')).toHaveLength(2);
    });

    it('T2-04: blocks updateTask changing columnId into full column when enforceWipLimit is true', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'En espera', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Prog 1', columnId: 'in_progress', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Prog 2', columnId: 'in_progress', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Prog 3', columnId: 'in_progress', priority: 'low' }));

      const todoId = getTasksByColumn(board, 'todo')[0]?.id ?? '';
      const err = unwrapErr(
        updateTask(board, todoId, { columnId: 'in_progress' }, { enforceWipLimit: true }),
      );
      expect(err.code).toBe('WIP_LIMIT_EXCEEDED');
      expect(getTasksByColumn(board, 'todo')).toHaveLength(1);
      expect(getTasksByColumn(board, 'in_progress')).toHaveLength(3);
    });

    it('T2-05: allows updateTask editing fields on a task inside an already exceeded column', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Rev 1', columnId: 'in_review', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Rev 2', columnId: 'in_review', priority: 'medium' }));
      board = unwrapOk(
        createTask(
          board,
          { title: 'Rev 3', columnId: 'in_review', priority: 'high' },
          { enforceWipLimit: false },
        ),
      );

      const targetId = getTasksByColumn(board, 'in_review')[0]?.id ?? '';
      const updated = unwrapOk(
        updateTask(board, targetId, { title: 'Rev 1 actualizada' }, { enforceWipLimit: true }),
      );
      expect(getTasksByColumn(updated, 'in_review')[0]?.title).toBe('Rev 1 actualizada');
    });
  });

  describe('Area 2: Task CRUD & Validation', () => {
    it('T2-06: rejects empty and whitespace-only titles on validateTaskTitle, createTask, and updateTask', () => {
      const board = unwrapOk(
        createTask(createBoard(), { title: 'Válida', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      for (const badTitle of ['', '   ', '\t\n ']) {
        expect(unwrapErr(validateTaskTitle(badTitle)).code).toBe('EMPTY_TITLE');
        expect(
          unwrapErr(createTask(board, { title: badTitle, columnId: 'todo', priority: 'low' })).code,
        ).toBe('EMPTY_TITLE');
        expect(unwrapErr(updateTask(board, taskId, { title: badTitle })).code).toBe('EMPTY_TITLE');
      }
    });

    it('T2-07: enforces TITLE_MAX_LENGTH (120) boundary after trimming', () => {
      expect(TITLE_MAX_LENGTH).toBe(120);
      const exact = 'a'.repeat(TITLE_MAX_LENGTH);
      const padded = `  ${exact}  `;
      const over = 'a'.repeat(TITLE_MAX_LENGTH + 1);

      expect(unwrapOk(validateTaskTitle(exact))).toBe(exact);
      expect(unwrapOk(validateTaskTitle(padded))).toBe(exact);
      expect(unwrapErr(validateTaskTitle(over)).code).toBe('TITLE_TOO_LONG');

      const created = unwrapOk(
        createTask(createBoard(), { title: padded, columnId: 'todo', priority: 'medium' }),
      );
      expect(created.tasks[0]?.title).toHaveLength(120);
      expect(
        unwrapErr(createTask(created, { title: over, columnId: 'todo', priority: 'medium' })).code,
      ).toBe('TITLE_TOO_LONG');
    });

    it('T2-08: enforces DESCRIPTION_MAX_LENGTH (2000) boundary', () => {
      expect(DESCRIPTION_MAX_LENGTH).toBe(2000);
      const exact = 'd'.repeat(DESCRIPTION_MAX_LENGTH);
      const over = 'd'.repeat(DESCRIPTION_MAX_LENGTH + 1);

      expect(unwrapOk(validateDescription(''))).toBe('');
      expect(unwrapOk(validateDescription(exact))).toBe(exact);
      expect(unwrapErr(validateDescription(over)).code).toBe('DESCRIPTION_TOO_LONG');

      const created = unwrapOk(
        createTask(createBoard(), {
          title: 'Desc límite',
          description: exact,
          columnId: 'todo',
          priority: 'low',
        }),
      );
      expect(created.tasks[0]?.description).toHaveLength(2000);
      expect(
        unwrapErr(
          createTask(created, {
            title: 'Desc excedida',
            description: over,
            columnId: 'todo',
            priority: 'low',
          }),
        ).code,
      ).toBe('DESCRIPTION_TOO_LONG');
    });

    it('T2-09: rejects invalid priority values including Spanish display labels', () => {
      for (const badPriority of ['urgent', 'Alta', '', null, 42]) {
        expect(isValidPriority(badPriority)).toBe(false);
      }

      const board = unwrapOk(
        createTask(createBoard(), { title: 'Base', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      expect(
        unwrapErr(
          createTask(board, {
            title: 'Mala prioridad',
            columnId: 'todo',
            priority: 'Alta' as Priority,
          }),
        ).code,
      ).toBe('INVALID_PRIORITY');
      expect(
        unwrapErr(updateTask(board, taskId, { priority: 'urgent' as Priority })).code,
      ).toBe('INVALID_PRIORITY');
    });

    it('T2-10: rejects updateTask and deleteTask when taskId does not exist', () => {
      const board = createBoard();

      expect(unwrapErr(updateTask(board, 'nonexistent-id', { title: 'Nuevo' })).code).toBe(
        'TASK_NOT_FOUND',
      );
      expect(unwrapErr(deleteTask(board, 'nonexistent-id')).code).toBe('TASK_NOT_FOUND');
    });

    it('T2-11: leaves input BoardState and nested tasks unmutated on failed CRUD operations', () => {
      const { board: labeled, ids } = withLabels(createBoard(), ['UI']);
      const initial = unwrapOk(
        createTask(labeled, {
          title: 'Intacta',
          description: 'Original',
          columnId: 'todo',
          priority: 'medium',
          labelIds: [ids.UI ?? ''],
        }),
      );
      const snapshot = structuredClone(initial);
      const taskId = initial.tasks[0]?.id ?? '';

      expect(createTask(initial, { title: '   ', columnId: 'todo', priority: 'low' }).ok).toBe(false);
      expect(updateTask(initial, taskId, { title: '' }).ok).toBe(false);
      expect(deleteTask(initial, 'missing').ok).toBe(false);

      expect(initial).toEqual(snapshot);
    });
  });

  describe('Area 3: Multi-Label Support', () => {
    it('T2-12: rejects empty and whitespace-only label names', () => {
      expect(unwrapErr(validateLabelName('   ')).code).toBe('EMPTY_LABEL_NAME');
      expect(unwrapErr(validateLabelName('')).code).toBe('EMPTY_LABEL_NAME');
    });

    it('T2-13: enforces TAG_MAX_LENGTH / LABEL_NAME_MAX_LENGTH (32) boundary', () => {
      expect(TAG_MAX_LENGTH).toBe(32);
      expect(LABEL_NAME_MAX_LENGTH).toBe(32);
      const validName = 'x'.repeat(LABEL_NAME_MAX_LENGTH);
      const invalidName = 'x'.repeat(LABEL_NAME_MAX_LENGTH + 1);

      expect(unwrapOk(validateLabelName(validName))).toBe(validName);
      expect(unwrapErr(validateLabelName(invalidName)).code).toBe('LABEL_NAME_TOO_LONG');
    });

    it('T2-14: enforces MAX_TAGS_PER_TASK (10) boundary on label ids', () => {
      expect(MAX_TAGS_PER_TASK).toBe(10);
      const names = Array.from({ length: 11 }, (_, i) => `tag-${i + 1}`);
      const { board, ids } = withLabels(createBoard(), names);
      const allIds = names.map((name) => ids[name] ?? '');

      expect(unwrapOk(validateLabelIds(board, allIds.slice(0, 10)))).toEqual(allIds.slice(0, 10));
      expect(unwrapErr(validateLabelIds(board, allIds)).code).toBe('TOO_MANY_TAGS');
    });

    it('T2-15: rejects whitespace-padded and case-insensitive duplicate label names', () => {
      const { board } = withLabels(createBoard(), ['UI']);
      for (const duplicate of [' UI ', '  UI\t', 'ui']) {
        expect(unwrapErr(addLabel(board, { name: duplicate, color: 'red' }, ctx())).code).toBe(
          'DUPLICATE_LABEL_NAME',
        );
      }
    });

    it('T2-16: rejects unknown or excessive labels in createTask and updateTask without mutation', () => {
      const names = Array.from({ length: 11 }, (_, i) => `etiqueta-${i + 1}`);
      const { board: labeled, ids } = withLabels(createBoard(), names);
      const board = unwrapOk(
        createTask(labeled, {
          title: 'Con etiquetas válidas',
          columnId: 'todo',
          priority: 'medium',
          labelIds: [ids['etiqueta-1'] ?? ''],
        }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      expect(
        unwrapErr(
          createTask(board, {
            title: 'Etiqueta inexistente',
            columnId: 'todo',
            priority: 'low',
            labelIds: ['no-existe'],
          }),
        ).code,
      ).toBe('LABEL_NOT_FOUND');

      const eleven = names.map((name) => ids[name] ?? '');
      expect(unwrapErr(updateTask(board, taskId, { labelIds: eleven })).code).toBe('TOO_MANY_TAGS');
      expect(board.tasks[0]?.labelIds).toEqual([ids['etiqueta-1']]);
    });
  });

  describe('Area 4: Optional Due Date & Expiration Status', () => {
    it('T2-17: rejects empty string and malformed date formats', () => {
      for (const badDate of [
        '',
        '2026/11/27',
        '27-11-2026',
        '2026-1-5',
        '2026-11-27T00:00:00Z',
        'no-es-fecha',
      ]) {
        expect(unwrapErr(validateDueDate(badDate)).code).toBe('INVALID_DUE_DATE');
      }
    });

    it('T2-18: rejects impossible calendar dates', () => {
      for (const impossible of ['2026-02-30', '2026-04-31', '2026-13-01', '2026-01-00', '2026-00-10']) {
        expect(unwrapErr(validateDueDate(impossible)).code).toBe('INVALID_DUE_DATE');
      }
    });

    it('T2-19: validates leap years accurately (2024-02-29 valid vs 2026-02-29 and 2100-02-29 invalid)', () => {
      expect(unwrapOk(validateDueDate('2024-02-29'))).toBe('2024-02-29');
      expect(unwrapErr(validateDueDate('2026-02-29')).code).toBe('INVALID_DUE_DATE');
      expect(unwrapErr(validateDueDate('2100-02-29')).code).toBe('INVALID_DUE_DATE');
    });

    it('T2-20: evaluates exact DUE_SOON_THRESHOLD_DAYS (3) boundary (+3 due_soon vs +4 on_track)', () => {
      expect(DUE_SOON_THRESHOLD_DAYS).toBe(3);
      const ref = '2026-11-27';

      const plusThree = getDueDateEvaluation('2026-11-30', ref);
      expect(plusThree.status).toBe('due_soon');
      expect(plusThree.label).toBe('Próxima a vencer');

      const plusFour = getDueDateEvaluation('2026-12-01', ref);
      expect(plusFour.status).toBe('on_track');
      expect(plusFour.label).toBe('En plazo');
    });

    it('T2-21: evaluates same-day (0d) as due_soon and yesterday (-1d) as overdue', () => {
      const ref = '2026-11-27';

      const sameDay = getDueDateEvaluation('2026-11-27', ref);
      expect(sameDay.status).toBe('due_soon');
      expect(sameDay.label).toBe('Próxima a vencer');

      const yesterday = getDueDateEvaluation('2026-11-26', ref);
      expect(yesterday.status).toBe('overdue');
      expect(yesterday.label).toBe('Vencida');
    });

    it('T2-22: rejects invalid dueDate in createTask and updateTask', () => {
      const board = unwrapOk(
        createTask(createBoard(), { title: 'Fecha válida', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      expect(
        unwrapErr(
          createTask(board, {
            title: 'Fecha imposible',
            columnId: 'todo',
            priority: 'medium',
            dueDate: '2026-02-30',
          }),
        ).code,
      ).toBe('INVALID_DUE_DATE');
      expect(unwrapErr(updateTask(board, taskId, { dueDate: '2026-04-31' })).code).toBe(
        'INVALID_DUE_DATE',
      );
    });
  });

  describe('Area 5: Subtasks & Progress', () => {
    it('T2-23: rejects empty or whitespace-only subtask titles across validator, add, and update', () => {
      let board = unwrapOk(
        createTask(createBoard(), { title: 'Con subtarea', columnId: 'todo', priority: 'medium' }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      board = unwrapOk(addSubtask(board, taskId, { title: 'Inicial' }));
      const subtaskId = board.tasks[0]?.subtasks[0]?.id ?? '';

      for (const bad of ['', '   ', '\t\n']) {
        expect(unwrapErr(validateSubtaskTitle(bad)).code).toBe('EMPTY_SUBTASK_TITLE');
        expect(unwrapErr(addSubtask(board, taskId, { title: bad })).code).toBe('EMPTY_SUBTASK_TITLE');
        expect(unwrapErr(updateSubtaskTitle(board, taskId, subtaskId, bad)).code).toBe(
          'EMPTY_SUBTASK_TITLE',
        );
      }
    });

    it('T2-24: enforces SUBTASK_TITLE_MAX_LENGTH (120) boundary', () => {
      expect(SUBTASK_TITLE_MAX_LENGTH).toBe(120);
      const valid = 's'.repeat(SUBTASK_TITLE_MAX_LENGTH);
      const tooLong = 's'.repeat(SUBTASK_TITLE_MAX_LENGTH + 1);

      expect(unwrapOk(validateSubtaskTitle(valid))).toBe(valid);
      expect(unwrapErr(validateSubtaskTitle(tooLong)).code).toBe('SUBTASK_TITLE_TOO_LONG');

      const board = unwrapOk(
        createTask(createBoard(), { title: 'Padre', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';
      expect(unwrapErr(addSubtask(board, taskId, { title: tooLong })).code).toBe(
        'SUBTASK_TITLE_TOO_LONG',
      );
    });

    it('T2-25: returns TASK_NOT_FOUND for subtask operations targeting nonexistent taskId', () => {
      const board = createBoard();

      expect(unwrapErr(addSubtask(board, 'missing-task', { title: 'Sub' })).code).toBe('TASK_NOT_FOUND');
      expect(unwrapErr(updateSubtaskTitle(board, 'missing-task', 'sub-1', 'Nuevo')).code).toBe(
        'TASK_NOT_FOUND',
      );
      expect(unwrapErr(toggleSubtask(board, 'missing-task', 'sub-1')).code).toBe('TASK_NOT_FOUND');
      expect(unwrapErr(removeSubtask(board, 'missing-task', 'sub-1')).code).toBe('TASK_NOT_FOUND');
    });

    it('T2-26: returns SUBTASK_NOT_FOUND when taskId exists but subtaskId does not', () => {
      const board = unwrapOk(
        createTask(createBoard(), { title: 'Padre existente', columnId: 'todo', priority: 'low' }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      expect(unwrapErr(updateSubtaskTitle(board, taskId, 'missing-sub', 'Nuevo')).code).toBe(
        'SUBTASK_NOT_FOUND',
      );
      expect(unwrapErr(toggleSubtask(board, taskId, 'missing-sub')).code).toBe('SUBTASK_NOT_FOUND');
      expect(unwrapErr(removeSubtask(board, taskId, 'missing-sub')).code).toBe('SUBTASK_NOT_FOUND');
    });

    it('T2-27: computes SubtaskProgress for empty, 1/3 rounding, and 100% completed lists', () => {
      expect(getSubtaskProgress([])).toEqual({
        completed: 0,
        total: 0,
        percentage: 0,
        label: '0/0',
      });

      const twoDone: readonly Subtask[] = [
        { id: '1', title: 'A', completed: true },
        { id: '2', title: 'B', completed: true },
      ];
      expect(getSubtaskProgress(twoDone)).toEqual({
        completed: 2,
        total: 2,
        percentage: 100,
        label: '2/2',
      });

      const oneOfThree: readonly Subtask[] = [
        { id: '1', title: 'A', completed: true },
        { id: '2', title: 'B', completed: false },
        { id: '3', title: 'C', completed: false },
      ];
      expect(getSubtaskProgress(oneOfThree)).toEqual({
        completed: 1,
        total: 3,
        percentage: 33,
        label: '1/3',
      });
    });

    it('T2-28: subtask updates on one task leave sibling task subtasks and original board unmutated', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'Tarea 1', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'Tarea 2', columnId: 'todo', priority: 'medium' }));

      const id1 = board.tasks[0]?.id ?? '';
      const id2 = board.tasks[1]?.id ?? '';
      board = unwrapOk(addSubtask(board, id1, { title: 'Sub T1' }));
      board = unwrapOk(addSubtask(board, id2, { title: 'Sub T2' }));

      const sub1 = board.tasks[0]?.subtasks[0]?.id ?? '';
      const snapshot = structuredClone(board);
      const toggled = unwrapOk(toggleSubtask(board, id1, sub1));

      expect(board).toEqual(snapshot);
      expect(toggled.tasks.find((t) => t.id === id1)?.subtasks[0]?.completed).toBe(true);
      expect(toggled.tasks.find((t) => t.id === id2)?.subtasks).toEqual(
        snapshot.tasks.find((t) => t.id === id2)?.subtasks,
      );
    });
  });

  describe('Area 6: Task Move & Reorder', () => {
    it('T2-29: rejects moveTask for nonexistent taskId or invalid targetColumnId', () => {
      const board = unwrapOk(
        createTask(createBoard(), { title: 'Existente', columnId: 'todo', priority: 'low' }),
      );
      const existingId = board.tasks[0]?.id ?? '';

      expect(unwrapErr(moveTask(board, 'missing-id', 'in_progress')).code).toBe('TASK_NOT_FOUND');
      expect(unwrapErr(moveTask(board, existingId, 'invalid-col' as ColumnId)).code).toBe(
        'INVALID_COLUMN',
      );
    });

    it('T2-30: rejects negative, fractional, and NaN targetIndex values', () => {
      const board = unwrapOk(
        createTask(createBoard(), { title: 'Mover', columnId: 'todo', priority: 'medium' }),
      );
      const taskId = board.tasks[0]?.id ?? '';

      for (const badIndex of [-1, 1.5, Number.NaN]) {
        expect(unwrapErr(moveTask(board, taskId, 'in_progress', badIndex)).code).toBe(
          'INVALID_POSITION',
        );
      }
    });

    it('T2-31: rejects out-of-bounds targetIndex for cross-column and same-column moves', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'T1', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'T2', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'T3', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'P1', columnId: 'in_progress', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'P2', columnId: 'in_progress', priority: 'low' }));

      const todo1Id = getTasksByColumn(board, 'todo')[0]?.id ?? '';

      // Cross-column into 2-task column: valid 0..2, invalid 3
      expect(unwrapErr(moveTask(board, todo1Id, 'in_progress', 3)).code).toBe('INVALID_POSITION');
      // Same-column with 3 tasks: valid 0..2, invalid 3
      expect(unwrapErr(moveTask(board, todo1Id, 'todo', 3)).code).toBe('INVALID_POSITION');
    });

    it('T2-32: blocks cross-column move into column at WIP limit when enforceWipLimit is true', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'En espera', columnId: 'in_progress', priority: 'high' }));
      board = unwrapOk(createTask(board, { title: 'Rev 1', columnId: 'in_review', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'Rev 2', columnId: 'in_review', priority: 'low' }));

      const movingId = getTasksByColumn(board, 'in_progress')[0]?.id ?? '';
      const err = unwrapErr(moveTask(board, movingId, 'in_review', 0, { enforceWipLimit: true }));

      expect(err.code).toBe('WIP_LIMIT_EXCEEDED');
      expect(getTasksByColumn(board, 'in_progress')).toHaveLength(1);
      expect(getTasksByColumn(board, 'in_review')).toHaveLength(2);
    });

    it('T2-33: allows same-column reorder even when column exceeds WIP limit with enforceWipLimit: true', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'R0', columnId: 'in_review', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'R1', columnId: 'in_review', priority: 'medium' }));
      board = unwrapOk(
        createTask(
          board,
          { title: 'R2', columnId: 'in_review', priority: 'high' },
          { enforceWipLimit: false },
        ),
      );

      const lastId = getTasksByColumn(board, 'in_review')[2]?.id ?? '';
      const reordered = unwrapOk(moveTask(board, lastId, 'in_review', 0, { enforceWipLimit: true }));

      expect(getTasksByColumn(reordered, 'in_review').map((t) => [t.title, t.order])).toEqual([
        ['R2', 0],
        ['R0', 1],
        ['R1', 2],
      ]);
    });

    it('T2-34: keeps contiguous 0..n-1 order on no-op same-column move to current index', () => {
      let board = createBoard();
      board = unwrapOk(createTask(board, { title: 'A', columnId: 'todo', priority: 'low' }));
      board = unwrapOk(createTask(board, { title: 'B', columnId: 'todo', priority: 'medium' }));
      board = unwrapOk(createTask(board, { title: 'C', columnId: 'todo', priority: 'high' }));

      const middleId = getTasksByColumn(board, 'todo')[1]?.id ?? '';
      const moved = unwrapOk(moveTask(board, middleId, 'todo', 1));

      expect(getTasksByColumn(moved, 'todo').map((t) => [t.title, t.order])).toEqual([
        ['A', 0],
        ['B', 1],
        ['C', 2],
      ]);
    });
  });
});
