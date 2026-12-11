import { describe, expect, it } from 'vitest';
import { LIST_COLUMNS } from '../../../../src/components/list/ListHead.ts';
import { ListSkeleton } from '../../../../src/components/list/ListSkeleton.ts';

describe('ListSkeleton', () => {
  it('is a busy list region with an inert preview and a screen-reader status', () => {
    const region = ListSkeleton(3);
    expect(region.classList.contains('skeleton-list')).toBe(true);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(region.querySelector('[role="status"]')?.textContent).toBe('Cargando la lista…');
    expect(region.querySelector('.skeleton-content[inert] .list-view .list-table')).not.toBeNull();
  });

  it('draws the real header row: select-all and every column title', () => {
    const headers = Array.from(ListSkeleton(1).querySelectorAll('thead th'));
    expect(headers[0]?.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(headers.slice(1).map((header) => header.textContent?.trim())).toEqual(LIST_COLUMNS.map((column) => column.header));
    expect(ListSkeleton(1).querySelector('thead .skeleton')).toBeNull();
  });

  it('draws the requested number of rows, each with a cell per column and a bar in every data cell', () => {
    const rows = Array.from(ListSkeleton(4).querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.querySelectorAll('td')).toHaveLength(LIST_COLUMNS.length + 1);
      expect(Array.from(row.querySelectorAll('td[data-label]'), (cell) => cell.getAttribute('data-label'))).toEqual(
        LIST_COLUMNS.map((column) => column.header),
      );
      for (const cell of row.querySelectorAll('td[data-label]')) expect(cell.querySelector('.skeleton')).not.toBeNull();
    }
  });

  it('varies the label cell between none, one and two pills', () => {
    const pills = Array.from(ListSkeleton(5).querySelectorAll('tbody tr'), (row) => row.querySelectorAll('td[data-label="Etiquetas"] .skeleton--pill').length);
    expect(new Set(pills)).toEqual(new Set([0, 1, 2]));
  });

  it('lays out with the same column group as the list, and names every cell by column', () => {
    const table = ListSkeleton(2);
    const cols = Array.from(table.querySelectorAll('colgroup col'), (col) => col.getAttribute('data-col'));
    expect(cols).toEqual(['select', ...LIST_COLUMNS.map((column) => column.id)]);
    for (const row of table.querySelectorAll('tbody tr')) {
      expect(Array.from(row.children, (cell) => cell.getAttribute('data-col'))).toEqual(cols);
    }
  });

  it('keeps the title in a cell that reserves two lines, like the loaded row', () => {
    expect(ListSkeleton(1).querySelector('tbody td[data-col="title"] > .list-title-cell .skeleton')).not.toBeNull();
  });
});
