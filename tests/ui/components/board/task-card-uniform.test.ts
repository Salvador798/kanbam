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
  it('always renders one description slot, with the full text as title', () => {
    const card = render({ title: 'A', description: LONG });
    const slots = card.querySelectorAll('.task-desc');
    expect(slots).toHaveLength(1);
    expect(slots[0]?.textContent).toBe(LONG);
    expect(slots[0]?.getAttribute('title')).toBe(LONG);
  });

  it('keeps an empty, aria-hidden spacer when there is no description', () => {
    const card = render({ title: 'A' });
    const slot = card.querySelector('.task-desc');
    expect(slot?.textContent).toBe('');
    expect(slot?.getAttribute('aria-hidden')).toBe('true');
    expect(slot?.hasAttribute('title')).toBe(false);
  });

  it('puts the blocked notice in the description slot (no extra row)', () => {
    const card = render({ title: 'A', description: LONG }, 'Falta API');
    expect(card.querySelectorAll('.task-desc')).toHaveLength(1);
    const slot = card.querySelector('.task-desc');
    expect(slot?.classList.contains('task-blocked')).toBe(true);
    expect(slot?.textContent).toContain('Bloqueada');
    expect(slot?.textContent).toContain('Falta API');
    expect(slot?.getAttribute('title')).toBe('Falta API');
    expect(card.textContent).not.toContain('Una descripcion');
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
