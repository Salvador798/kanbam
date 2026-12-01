import { describe, expect, it } from 'vitest';
import { createSeedWorkspace } from '../../../../src/services/persistence/seed.ts';
import { isBoardEvent, isWorkspace } from '../../../../src/services/persistence/guards-v3.ts';
import { ctx } from '../../../support/v3.ts';

const NOW = '2026-03-10T12:00:00.000Z';

describe('createSeedWorkspace', () => {
  const { workspace, events } = createSeedWorkspace(ctx(NOW), new Date(NOW));
  const board = workspace.boards[0];

  it('builds a valid single-board workspace', () => {
    expect(isWorkspace(workspace)).toBe(true);
    expect(workspace.boards).toHaveLength(1);
    expect(board?.name).toBe('Mi tablero');
    expect(workspace.activeBoardId).toBe(board?.id);
    expect(board?.rev).toBe(0);
  });

  it('uses the default columns with Done flagged', () => {
    expect(board?.columns.map((c) => [c.title, c.wipLimit, c.isDone])).toEqual([
      ['Por hacer', null, false],
      ['En progreso', 3, false],
      ['En revisión', 2, false],
      ['Completado', null, true],
    ]);
  });

  it('seeds 6 to 8 cards with labels, subtasks and one blocked card', () => {
    const tasks = board?.tasks ?? [];
    expect(tasks.length).toBeGreaterThanOrEqual(6);
    expect(tasks.length).toBeLessThanOrEqual(8);
    expect(tasks.some((t) => t.labelIds.length > 0)).toBe(true);
    expect(tasks.some((t) => t.subtasks.length > 0)).toBe(true);
    const blocked = tasks.filter((t) => t.blocked !== null);
    expect(blocked).toHaveLength(1);
    expect(blocked[0]?.blocked?.reason.length).toBeGreaterThan(0);
  });

  it('derives due dates from the injected reference date', () => {
    const other = createSeedWorkspace(ctx(NOW), new Date('2030-01-01T00:00:00.000Z'));
    const due = (w: typeof workspace) => w.boards[0]?.tasks.map((t) => t.dueDate) ?? [];
    expect(due(other.workspace)).not.toEqual(due(workspace));
    const dates = due(workspace).filter((d): d is string => d !== null);
    expect(dates.some((d) => d < '2026-03-10')).toBe(true); // overdue
    expect(dates.some((d) => d > '2026-03-10')).toBe(true); // upcoming
  });

  it('is deterministic for the same ctx and reference date', () => {
    const again = createSeedWorkspace(ctx(NOW), new Date(NOW));
    expect(again).toEqual({ workspace, events });
  });

  it('emits board.created and one task.created per card, all valid', () => {
    expect(events[0]?.type).toBe('board.created');
    expect(events.filter((e) => e.type === 'task.created')).toHaveLength(board?.tasks.length ?? -1);
    expect(events.every(isBoardEvent)).toBe(true);
    expect(events.every((e) => e.boardId === board?.id)).toBe(true);
  });
});
