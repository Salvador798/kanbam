import { describe, expect, it } from 'vitest';
import { readBoardShape } from '../../../../src/components/board/board-shape.ts';
import { render, html } from '../../../../src/lib/html.ts';

function board(cardsPerColumn: readonly number[]): HTMLElement {
  return render(html`
    <main class="board">
      ${cardsPerColumn.map(
        (count) => html`
          <section class="column">
            <div class="column-list">
              ${Array.from({ length: count }, () => html`<article class="task-card"><h3 class="task-title"><button class="task-open">t</button></h3></article>`)}
              ${count === 0 ? html`<p class="column-empty">vacío</p>` : null}
            </div>
          </section>
        `,
      )}
    </main>
  `);
}

describe('readBoardShape', () => {
  it('counts cards per column and keeps empty columns', () => {
    const shape = readBoardShape(board([3, 0, 1]), () => 1);
    expect(shape.columns.map((column) => column.cards)).toEqual([3, 0, 1]);
  });

  it('records the title lines reported for each card, in order', () => {
    const lines = [2, 1, 1, 2] as const;
    let index = 0;
    const shape = readBoardShape(board([2, 2]), () => lines[index++] ?? 1);
    expect(shape.columns[0]?.titleLines).toEqual([2, 1]);
    expect(shape.columns[1]?.titleLines).toEqual([1, 2]);
  });

  it('caps each column at 8 cards', () => {
    expect(readBoardShape(board([12]), () => 1).columns[0]?.cards).toBe(8);
  });

  it('defaults to one line when nothing can be measured (no layout)', () => {
    expect(readBoardShape(board([2])).columns[0]?.titleLines).toEqual([1, 1]);
  });
});
