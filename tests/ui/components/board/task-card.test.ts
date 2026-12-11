import { describe, expect, it, vi } from 'vitest';
import { TaskCard, openDetailTaskId } from '../../../../src/components/board/TaskCard.ts';
import { buildBoard } from '../../../support/store.ts';
import { ctx, unwrapOk } from '../../../support/v3.ts';
import { addComment, blockTask } from '../../../../src/domain/index.ts';

function render(options: { blocked?: boolean; comments?: number; estimate?: number }, onOpen = vi.fn()) {
  let board = buildBoard([{ title: 'Alpha', ...(options.estimate === undefined ? {} : { estimate: options.estimate }) }]);
  const id = board.tasks[0]?.id ?? '';
  if (options.blocked) board = unwrapOk(blockTask(board, id, 'Falta API', ctx()));
  for (let i = 0; i < (options.comments ?? 0); i += 1) board = unwrapOk(addComment(board, id, `c${i}`, ctx()));
  const task = board.tasks[0];
  if (!task) throw new Error('missing');
  const card = TaskCard({
    task,
    labels: board.labels,
    referenceDate: new Date('2026-03-10T12:00:00Z'),
    onEdit: () => undefined,
    onDelete: () => undefined,
    onOpen,
  });
  document.body.replaceChildren(card);
  return { card, task, onOpen };
}

describe('TaskCard additions', () => {
  it('title is an open-detail button with an accessible name', () => {
    const { card, task, onOpen } = render({});
    const button = card.querySelector<HTMLButtonElement>('[data-action="open-detail"]');
    expect(button?.getAttribute('aria-label')).toBe('Abrir detalle: Alpha');
    expect(button?.closest('.task-title')).not.toBeNull();
    expect(card.dataset.taskId).toBe(task.id);
    button?.click();
    expect(onOpen).toHaveBeenCalledWith(task);
  });

  it('exposes the priority on the card for the colored tab', () => {
    const { card, task } = render({});
    expect(card.dataset.priority).toBe(task.priority);
  });

  it('keeps edit and delete named while giving them an icon and a text label', () => {
    const { card } = render({});
    for (const [action, label, name] of [
      ['edit', 'Editar', 'Editar tarjeta: Alpha'],
      ['delete', 'Eliminar', 'Eliminar tarjeta: Alpha'],
    ] as const) {
      const button = card.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
      expect(button?.getAttribute('aria-label')).toBe(name);
      expect(button?.querySelector('svg.task-action-icon')).not.toBeNull();
      expect(button?.querySelector('.task-action-label')?.textContent).toBe(label);
    }
  });

  it('shows a Bloqueada indicator (reason only in the title)', () => {
    const { card } = render({ blocked: true });
    const badge = card.querySelector('.task-blocked');
    expect(badge?.textContent).toContain('Bloqueada');
    expect(badge?.getAttribute('title')).toBe('Falta API');
    expect(card.getAttribute('aria-label')).toContain('Bloqueada');
    expect(badge?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('omits blocked, comments and estimate when absent', () => {
    const { card } = render({});
    expect(card.querySelector('.task-blocked')).toBeNull();
    expect(card.querySelector('.task-comments')).toBeNull();
    expect(card.querySelector('.task-estimate')).toBeNull();
  });

  it('shows comment count and estimate', () => {
    const { card } = render({ comments: 2, estimate: 5 });
    expect(card.querySelector('.task-comments')?.textContent).toContain('2');
    expect(card.querySelector('.task-estimate')?.textContent).toContain('5');
  });
});

describe('TaskCard selection', () => {
  function renderSelectable(selected: boolean, onSelect = vi.fn(), onOpen = vi.fn()) {
    const board = buildBoard([{ title: 'Alpha' }]);
    const task = board.tasks[0];
    if (!task) throw new Error('missing');
    const card = TaskCard({
      task,
      labels: board.labels,
      referenceDate: new Date('2026-03-10T12:00:00Z'),
      onEdit: () => undefined,
      onDelete: () => undefined,
      onOpen,
      selected,
      onSelect,
    });
    document.body.replaceChildren(card);
    return { card, task, onSelect, onOpen };
  }

  it('renders a labelled checkbox reflecting the selected state', () => {
    const { card } = renderSelectable(true);
    const box = card.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(box?.getAttribute('aria-label')).toBe('Seleccionar: Alpha');
    expect(box?.checked).toBe(true);
    expect(card.getAttribute('aria-selected')).toBe('true');
    expect(card.classList.contains('selected')).toBe(true);
  });

  it('is unselected by default', () => {
    const { card } = renderSelectable(false);
    expect(card.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);
    expect(card.getAttribute('aria-selected')).toBe('false');
  });

  it('calls onSelect with extend=false on click and extend=true on Shift+click', () => {
    const { card, task, onSelect, onOpen } = renderSelectable(false);
    const box = card.querySelector<HTMLInputElement>('input[type="checkbox"]');
    box?.click();
    box?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(onSelect).toHaveBeenNthCalledWith(1, task, false);
    expect(onSelect).toHaveBeenNthCalledWith(2, task, true);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('has no checkbox without onSelect', () => {
    const { card } = render({});
    expect(card.querySelector('input[type="checkbox"]')).toBeNull();
  });
});

describe('whole-card click opens the detail', () => {
  function setup(selected = false) {
    const board = buildBoard([{ title: 'Alpha', description: 'Texto' }]);
    const task = board.tasks[0];
    if (!task) throw new Error('missing');
    const card = TaskCard({
      task,
      labels: board.labels,
      referenceDate: new Date('2026-03-10T12:00:00Z'),
      onEdit: () => undefined,
      onDelete: () => undefined,
      onSelect: () => undefined,
      moves: { 'move-left': true, 'move-right': true, 'move-up': true, 'move-down': true },
      selected,
    });
    const host = document.createElement('div');
    const opened: Array<string | null> = [];
    host.addEventListener('click', (event) => opened.push(openDetailTaskId(event)));
    host.append(card);
    document.body.replaceChildren(host);
    return { card, task, opened };
  }

  it('opens from the card body and the title, not from controls', () => {
    const { card, task, opened } = setup();
    card.querySelector<HTMLElement>('.task-meta')?.click();
    card.querySelector<HTMLElement>('.task-open')?.click();
    expect(opened).toEqual([task.id, task.id]);
    for (const selector of ['.task-select-input', '[data-action="edit"]', '[data-action="delete"]', '[data-action="move-left"]']) {
      card.querySelector<HTMLElement>(selector)?.click();
    }
    expect(opened.slice(2).every((id) => id === null)).toBe(true);
    expect(opened).toHaveLength(5); // the checkbox stops propagation itself
  });

  it('ignores clicks while dragging or when the event was handled', () => {
    const { card, opened } = setup();
    card.classList.add('dragging');
    card.click();
    expect(opened).toEqual([null]);
  });

  it('ignores clicks that end a text selection', () => {
    const { card, opened } = setup();
    const spy = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'abc' } as Selection);
    card.querySelector<HTMLElement>('.task-meta')?.click();
    spy.mockRestore();
    expect(opened).toEqual([null]);
  });
});
