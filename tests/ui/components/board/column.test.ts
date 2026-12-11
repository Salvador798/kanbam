import { describe, expect, it } from 'vitest';
import { Column } from '../../../../src/components/board/Column.ts';
import { buildBoard } from '../../../support/store.ts';

function renderEmpty(hasActiveFilters: boolean): HTMLElement {
  const board = buildBoard([]);
  const column = board.columns[0];
  if (!column) throw new Error('missing column');
  return Column({
    column,
    labels: board.labels,
    referenceDate: new Date('2026-03-10T12:00:00Z'),
    tasks: [],
    hasActiveFilters,
    onEditTask: () => undefined,
    onDeleteTask: () => undefined,
  });
}

describe('Column empty state', () => {
  it('invites to drop or create a card when there are no filters', () => {
    const empty = renderEmpty(false).querySelector('.column-empty');
    expect(empty?.textContent).toBe('Suelta una tarjeta aquí o crea una con Nueva tarjeta.');
  });

  it('explains that nothing matches when filters are active', () => {
    const empty = renderEmpty(true).querySelector('.column-empty');
    expect(empty?.textContent).toBe('Ninguna tarjeta coincide con los filtros.');
  });
});
