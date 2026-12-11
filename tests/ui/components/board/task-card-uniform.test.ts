import { describe, expect, it } from 'vitest';
import { TaskCard } from '../../../../src/components/board/TaskCard.ts';
import { buildBoard } from '../../../support/store.ts';
import type { SeedInput } from '../../../support/store.ts';
import { ctx, unwrapOk } from '../../../support/v3.ts';
import { blockTask } from '../../../../src/domain/index.ts';

function render(input: SeedInput, blockedReason?: string): HTMLElement {
  let board = buildBoard([input]);
  const id = board.tasks[0]?.id ?? '';
  if (blockedReason !== undefined) board = unwrapOk(blockTask(board, id, blockedReason, ctx()));
  const task = board.tasks[0];
  if (!task) throw new Error('missing');
  return TaskCard({
    task,
    labels: board.labels,
    referenceDate: new Date('2026-03-10T12:00:00Z'),
    onEdit: () => undefined,
    onDelete: () => undefined,
  });
}

const LONG_TITLE = 'Un titulo bastante largo que ocupa varias lineas dentro de la tarjeta del tablero kanban';
const LONG = 'Una descripcion muy larga '.repeat(20).trim();

describe('uniform card anatomy', () => {
  it('always renders two meta rows: priority, blocked and labels, then due, progress and glyph', () => {
    const card = render({ title: 'A', description: LONG, tags: ['uno'], dueDate: '2026-03-12', subtasks: [{ title: 'x' }] }, 'Falta API');
    const rows = card.querySelectorAll(':scope > .task-meta');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector('.task-priority')).not.toBeNull();
    expect(rows[0]?.querySelector('.task-blocked')).not.toBeNull();
    expect(rows[0]?.querySelector('.task-tag')).not.toBeNull();
    expect(rows[0]?.querySelector('.task-due, .subtask-progress, .task-has-desc')).toBeNull();
    expect(rows[1]?.querySelector('.task-due')?.textContent).toBe('Vence pronto 12 mar');
    expect(rows[1]?.querySelector('.subtask-progress')).not.toBeNull();
    expect(rows[1]?.lastElementChild?.classList.contains('task-has-desc')).toBe(true);
  });

  it('keeps the second row present (empty) when the task has no due date, progress or description', () => {
    const card = render({ title: 'A' });
    expect(card.querySelectorAll(':scope > .task-meta')).toHaveLength(2);
    expect(card.querySelectorAll(':scope > .task-meta')[1]?.children).toHaveLength(0);
  });

  it('renders no description text, only a glyph when there is a description', () => {
    const card = render({ title: 'A', description: LONG });
    expect(card.querySelector('.task-desc')).toBeNull();
    expect(card.textContent).not.toContain('Una descripcion');
    const glyph = card.querySelector('.task-meta .task-has-desc');
    expect(glyph?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(glyph?.querySelector('.visually-hidden')?.textContent).toBe('Tiene descripción');
  });

  it('omits the glyph when the description is empty or blank', () => {
    expect(render({ title: 'A' }).querySelector('.task-has-desc')).toBeNull();
    expect(render({ title: 'A', description: '   ' }).querySelector('.task-has-desc')).toBeNull();
  });

  it('shows a compact blocked indicator in the meta row without the reason text', () => {
    const card = render({ title: 'A', description: LONG }, 'Falta API');
    const badge = card.querySelector('.task-meta .task-blocked');
    expect(badge?.textContent).toBe('Bloqueada');
    expect(badge?.getAttribute('title')).toBe('Falta API');
    expect(card.textContent).not.toContain('Falta API');
  });

  it('shows at most two labels plus a +N chip with the hidden names', () => {
    const card = render({ title: 'A', tags: ['uno', 'dos', 'tres', 'cuatro', 'cinco'] });
    expect(card.querySelectorAll('.task-tag:not(.task-tag-more)')).toHaveLength(2);
    const more = card.querySelector('.task-tag-more');
    expect(more?.querySelector('[aria-hidden="true"]')?.textContent).toBe('+3');
    expect(more?.getAttribute('title')).toBe('tres, cuatro, cinco');
    expect(more?.querySelector('.visually-hidden')?.textContent).toContain('más');
  });

  it('renders no +N chip when two or fewer labels', () => {
    const card = render({ title: 'A', tags: ['uno', 'dos'] });
    expect(card.querySelectorAll('.task-tag')).toHaveLength(2);
    expect(card.querySelector('.task-tag-more')).toBeNull();
  });

  it('gives each label chip its full name as title and keeps the title text intact', () => {
    const card = render({ title: LONG_TITLE, tags: ['uno'] });
    expect(card.querySelector('.task-tag')?.getAttribute('title')).toBe('uno');
    expect(card.querySelector('.task-open')?.getAttribute('title')).toBe(LONG_TITLE);
    expect(card.querySelector('.task-meta')).not.toBeNull();
  });
});
