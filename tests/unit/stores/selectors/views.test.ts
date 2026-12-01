import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS } from '../../../../src/stores/index.ts';
import {
  listRows,
  monthGrid,
  sortRows,
  tasksByDueDate,
  undatedCount,
} from '../../../../src/stores/selectors/views.ts';
import { archiveTask, updateTask } from '../../../../src/domain/index.ts';
import { ctx, unwrapOk } from '../../../support/v3.ts';
import { TODAY, buildBoard } from '../../../support/store.ts';

const board = buildBoard([
  { title: 'Zeta', columnId: 'todo', priority: 'low', dueDate: '2026-03-12', estimate: 5, tags: ['ui'] },
  { title: 'Álamo', columnId: 'done', priority: 'high', dueDate: null, estimate: null },
  { title: 'alamo 2', columnId: 'todo', priority: 'medium', dueDate: '2026-03-05', estimate: 2 },
  { title: 'Beta', columnId: 'in_progress', priority: 'high', dueDate: '2026-03-12', estimate: 8 },
  { title: 'Gone', columnId: 'todo', priority: 'low' },
]);

function boardWithArchived() {
  const gone = board.tasks.find((t) => t.title === 'Gone');
  if (!gone) throw new Error('missing');
  return unwrapOk(archiveTask(board, gone.id, ctx('2026-03-10T12:00:00.000Z', 'x')));
}

describe('listRows', () => {
  it('returns visible active tasks in board order with derived fields', () => {
    const rows = listRows(boardWithArchived(), DEFAULT_FILTERS, TODAY);
    expect(rows.map((r) => r.task.title)).toEqual(['Zeta', 'alamo 2', 'Beta', 'Álamo']);
    const zeta = rows[0];
    expect(zeta?.columnTitle).toBe('Por hacer');
    expect(zeta?.columnIndex).toBe(0);
    expect(zeta?.labels.map((l) => l.name)).toEqual(['ui']);
    expect(zeta?.dueStatus).toBe('due_soon');
    expect(zeta?.subtaskProgress.total).toBe(0);
    expect(zeta?.blocked).toBe(false);
    expect(zeta?.commentCount).toBe(0);
    expect(rows[1]?.dueStatus).toBe('overdue');
    expect(rows[3]?.dueStatus).toBe('none');
  });

  it('applies filters and ignores a filter on a deleted label', () => {
    const b = boardWithArchived();
    expect(listRows(b, { ...DEFAULT_FILTERS, priority: 'high' }, TODAY)).toHaveLength(2);
    expect(listRows(b, { ...DEFAULT_FILTERS, labelId: 'ghost' }, TODAY)).toHaveLength(4);
  });
});

describe('sortRows', () => {
  const rows = listRows(board, DEFAULT_FILTERS, TODAY);
  const titles = (key: Parameters<typeof sortRows>[1]['key'], direction: 'asc' | 'desc') =>
    sortRows(rows, { key, direction }).map((r) => r.task.title);

  it('sorts titles locale-aware and accent-insensitive', () => {
    expect(titles('title', 'asc')).toEqual(['Álamo', 'alamo 2', 'Beta', 'Gone', 'Zeta']);
    expect(titles('title', 'desc')).toEqual(['Zeta', 'Gone', 'Beta', 'alamo 2', 'Álamo']);
  });

  it('sorts by column using board order, stable within a column', () => {
    expect(titles('column', 'asc')).toEqual(['Zeta', 'alamo 2', 'Gone', 'Beta', 'Álamo']);
  });

  it('sorts by priority (low to high ascending)', () => {
    expect(titles('priority', 'asc')).toEqual(['Zeta', 'Gone', 'alamo 2', 'Beta', 'Álamo']);
    expect(titles('priority', 'desc')).toEqual(['Beta', 'Álamo', 'alamo 2', 'Zeta', 'Gone']);
  });

  it('keeps missing due dates and estimates last in both directions', () => {
    expect(titles('dueDate', 'asc')).toEqual(['alamo 2', 'Zeta', 'Beta', 'Gone', 'Álamo']);
    expect(titles('dueDate', 'desc')).toEqual(['Zeta', 'Beta', 'alamo 2', 'Gone', 'Álamo']);
    expect(titles('estimate', 'asc')).toEqual(['alamo 2', 'Zeta', 'Beta', 'Gone', 'Álamo']);
    expect(titles('estimate', 'desc')).toEqual(['Beta', 'Zeta', 'alamo 2', 'Gone', 'Álamo']);
  });

  it('sorts by updatedAt and does not mutate the input', () => {
    const first = rows[0];
    if (!first) throw new Error('missing');
    const bumped = unwrapOk(
      updateTask(board, first.task.id, { title: 'Zeta!' }, ctx('2026-04-01T00:00:00.000Z', 'u')),
    );
    const next = listRows(bumped, DEFAULT_FILTERS, TODAY);
    const before = next.map((r) => r.task.id);
    expect(sortRows(next, { key: 'updatedAt', direction: 'desc' })[0]?.task.title).toBe('Zeta!');
    expect(next.map((r) => r.task.id)).toEqual(before);
  });
});

describe('monthGrid', () => {
  it('builds a 6x7 grid starting on Monday by default', () => {
    const grid = monthGrid(2026, 3);
    expect(grid).toHaveLength(6);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid[0]?.[0]).toEqual({ date: '2026-02-23', inMonth: false });
    expect(grid[0]?.[6]).toEqual({ date: '2026-03-01', inMonth: true });
    expect(grid[5]?.[6]?.date).toBe('2026-04-05');
    expect(grid.flat().filter((d) => d.inMonth)).toHaveLength(31);
  });

  it('supports Sunday as week start and year boundaries', () => {
    const grid = monthGrid(2026, 1, 0);
    expect(grid[0]?.[0]).toEqual({ date: '2025-12-28', inMonth: false });
    expect(monthGrid(2024, 2).flat().filter((d) => d.inMonth)).toHaveLength(29);
  });
});

describe('tasksByDueDate / undatedCount', () => {
  const b = boardWithArchived();
  it('groups filtered active tasks by due date within the range', () => {
    const map = tasksByDueDate(b, DEFAULT_FILTERS, { from: '2026-03-01', to: '2026-03-31' }, TODAY);
    expect([...map.keys()].sort()).toEqual(['2026-03-05', '2026-03-12']);
    expect(map.get('2026-03-12')?.map((t) => t.title)).toEqual(['Zeta', 'Beta']);
    const narrow = tasksByDueDate(b, DEFAULT_FILTERS, { from: '2026-03-06', to: '2026-03-31' }, TODAY);
    expect([...narrow.keys()]).toEqual(['2026-03-12']);
    const high = tasksByDueDate(b, { ...DEFAULT_FILTERS, priority: 'high' }, { from: '2026-03-01', to: '2026-03-31' }, TODAY);
    expect(high.get('2026-03-12')?.map((t) => t.title)).toEqual(['Beta']);
  });

  it('counts visible tasks without due date (excluding archived)', () => {
    expect(undatedCount(b, DEFAULT_FILTERS, TODAY)).toBe(1);
    expect(undatedCount(board, DEFAULT_FILTERS, TODAY)).toBe(2);
  });
});
