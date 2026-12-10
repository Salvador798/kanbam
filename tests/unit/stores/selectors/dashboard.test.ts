import { describe, expect, it } from 'vitest';
import { boardSummaries, dueSoon } from '../../../../src/stores/selectors/dashboard.ts';
import type { Board, Task } from '../../../../src/domain/index.ts';
import { emptyBoard } from '../../../support/v3.ts';

const TODAY = new Date('2026-03-10T12:00:00.000Z');

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarea ${id}`,
    description: '',
    columnId: 'todo',
    order: 0,
    priority: 'medium',
    labelIds: [],
    dueDate: null,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: [],
    comments: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const board = (id: string, tasks: Task[], overrides: Partial<Board> = {}): Board =>
  emptyBoard({ id, name: `Tablero ${id}`, tasks, ...overrides });

describe('boardSummaries', () => {
  it('counts total, overdue and done cards per board, in order', () => {
    const a = board('a', [
      task('1', { dueDate: '2026-03-01' }),
      task('2', { dueDate: '2026-03-10' }),
      task('3', { columnId: 'done', dueDate: '2026-03-01' }),
      task('4', { columnId: 'done' }),
    ]);
    const b = board('b', []);
    expect(boardSummaries([a, b], TODAY)).toEqual([
      { id: 'a', name: 'Tablero a', totalCards: 4, overdueCards: 1, doneCards: 2 },
      { id: 'b', name: 'Tablero b', totalCards: 0, overdueCards: 0, doneCards: 0 },
    ]);
  });

  it('ignores archived cards and archived boards', () => {
    const a = board('a', [task('1'), task('2', { archivedAt: '2026-03-01T00:00:00.000Z', dueDate: '2026-01-01' })]);
    const archived = board('z', [task('9')], { archivedAt: '2026-03-01T00:00:00.000Z' });
    expect(boardSummaries([a, archived], TODAY)).toEqual([
      { id: 'a', name: 'Tablero a', totalCards: 1, overdueCards: 0, doneCards: 0 },
    ]);
  });
});

describe('dueSoon', () => {
  const boards = [
    board('a', [
      task('1', { dueDate: '2026-03-12', title: 'Beta' }),
      task('2', { dueDate: '2026-03-10', title: 'Hoy' }),
      task('3', { dueDate: '2026-03-17', title: 'Límite' }),
      task('4', { dueDate: '2026-03-18', title: 'Fuera' }),
      task('5', { dueDate: '2026-03-09', title: 'Vencida' }),
      task('6', { dueDate: '2026-03-11', title: 'Hecha', columnId: 'done' }),
      task('7', { dueDate: '2026-03-11', title: 'Archivada', archivedAt: '2026-03-01T00:00:00.000Z' }),
      task('8', { title: 'Sin fecha' }),
    ]),
    board('b', [task('9', { dueDate: '2026-03-12', title: 'Alfa' })]),
    board('z', [task('10', { dueDate: '2026-03-11' })], { archivedAt: '2026-03-01T00:00:00.000Z' }),
  ];

  it('lists open cards due within 7 days, ascending, with their board', () => {
    expect(dueSoon(boards, TODAY).map((item) => [item.title, item.boardName, item.dueDate])).toEqual([
      ['Hoy', 'Tablero a', '2026-03-10'],
      ['Alfa', 'Tablero b', '2026-03-12'],
      ['Beta', 'Tablero a', '2026-03-12'],
      ['Límite', 'Tablero a', '2026-03-17'],
    ]);
  });

  it('caps the list', () => {
    expect(dueSoon(boards, TODAY, { limit: 2 })).toHaveLength(2);
  });

  it('returns an empty list when nothing is due', () => {
    expect(dueSoon([board('a', [])], TODAY)).toEqual([]);
  });
});
