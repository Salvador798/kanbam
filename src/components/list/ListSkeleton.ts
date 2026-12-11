import { DEFAULT_SORT } from '../../stores/index.ts';
import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { loadingRegion, skeleton } from '../ui/Skeleton.ts';
import { ListHead } from './ListHead.ts';

/**
 * Loading state of the list view. It is the same table: the real column group and header row lay
 * the columns out (fixed widths), and every row repeats the loaded row's cells with a bar sized
 * after the text it stands in for. Rows have a fixed height, so they match the loaded ones. Bar
 * widths cycle through a few lengths so the rows do not look stamped, and labels come in 0, 1 or 2 pills.
 */

const TITLE_WIDTHS = ['62%', '85%', '48%', '74%'] as const;
const LABEL_PILLS = [1, 0, 2, 1, 0] as const;

function labelsCell(pills: number): Template {
  return html`
    <td data-col="labels" data-label="Etiquetas">
      <div class="chip-list">
        ${pills === 0 ? skeleton({ width: '1em' }) : Array.from({ length: pills }, () => skeleton({ shape: 'pill', width: '3.5em' }))}
      </div>
    </td>
  `;
}

function rowPlaceholder(index: number): Template {
  return html`
    <tr>
      <td class="list-select" data-col="select"><input type="checkbox" tabindex="-1" /></td>
      <td data-col="title" data-label="Título">
        <div class="list-title-cell">${skeleton({ width: TITLE_WIDTHS[index % TITLE_WIDTHS.length] ?? '62%' })}</div>
      </td>
      <td data-col="column" data-label="Columna">${skeleton({ width: '5.5em' })}</td>
      <td data-col="priority" data-label="Prioridad">${skeleton({ width: '3em' })}</td>
      ${labelsCell(LABEL_PILLS[index % LABEL_PILLS.length] ?? 0)}
      <td data-col="due" data-label="Fecha límite">${skeleton({ width: '5.5em' })}</td>
      <td data-col="subtasks" data-label="Subtareas">${skeleton({ width: '2em' })}</td>
      <td data-col="updated" data-label="Actualizada">${skeleton({ width: '6.5em' })}</td>
    </tr>
  `;
}

/** `rows` is how many cards the list will probably hold (see `listRowCount`). */
export function ListSkeleton(rows: number): HTMLElement {
  return loadingRegion(
    html`
      <section class="list-view">
        <div class="list-scroll">
          <table class="list-table">
            ${ListHead(DEFAULT_SORT)}
            <tbody>
              ${Array.from({ length: rows }, (_, index) => rowPlaceholder(index))}
            </tbody>
          </table>
        </div>
      </section>
    `,
    { className: 'skeleton-list', label: 'Cargando la lista…' },
  );
}
