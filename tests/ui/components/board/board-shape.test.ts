import { describe, expect, it } from 'vitest';
import { readBoardShape } from '../../../../src/components/board/board-shape.ts';
import { render, html } from '../../../../src/lib/html.ts';
import type { Template } from '../../../../src/lib/html.ts';

function card(title: string, meta: Template | null = null): Template {
  return html`<article class="task-card"><h3 class="task-title"><button class="task-open">${title}</button></h3>${meta}</article>`;
}

function board(columns: readonly { title: string; cards: readonly Template[] }[]): HTMLElement {
  return render(html`
    <main class="board">
      ${columns.map(
        ({ title, cards }) => html`
          <section class="column">
            <div class="column-header"><h2 class="column-title">${title}</h2></div>
            <div class="column-list">
              ${cards}
              ${cards.length === 0 ? html`<p class="column-empty">vacío</p>` : null}
            </div>
          </section>
        `,
      )}
    </main>
  `);
}

const many = (count: number): Template[] => Array.from({ length: count }, () => card('t'));

describe('readBoardShape', () => {
  it('reads each lane title and keeps empty lanes', () => {
    const shape = readBoardShape(board([{ title: 'Por hacer', cards: many(3) }, { title: 'Hecho', cards: [] }]), () => 1);
    expect(shape.columns.map((column) => [column.title, column.cards.length])).toEqual([
      ['Por hacer', 3],
      ['Hecho', 0],
    ]);
  });

  it('records the title lines reported for each card, in order', () => {
    const lines = [2, 1, 1, 2] as const;
    let index = 0;
    const shape = readBoardShape(
      board([{ title: 'A', cards: many(2) }, { title: 'B', cards: many(2) }]),
      () => lines[index++] ?? 1,
    );
    expect(shape.columns[0]?.cards.map((entry) => entry.lines)).toEqual([2, 1]);
    expect(shape.columns[1]?.cards.map((entry) => entry.lines)).toEqual([1, 2]);
  });

  it('caps each column at 8 cards', () => {
    expect(readBoardShape(board([{ title: 'A', cards: many(12) }]), () => 1).columns[0]?.cards).toHaveLength(8);
  });

  it('defaults to one line when nothing can be measured (no layout)', () => {
    expect(readBoardShape(board([{ title: 'A', cards: many(2) }])).columns[0]?.cards.map((entry) => entry.lines)).toEqual([1, 1]);
  });

  it('classifies the title length', () => {
    const shape = readBoardShape(
      board([{ title: 'A', cards: [card('Corto'), card('Diseñar el flujo de bienvenida'), card('Corregir el desbordamiento en columnas largas')] }]),
      () => 1,
    );
    expect(shape.columns[0]?.cards.map((entry) => entry.size)).toEqual(['short', 'medium', 'long']);
  });

  it('flags what each card shows and nothing else', () => {
    const bare = card('Sin nada');
    const full = card(
      'Completa',
      html`
        <div class="task-meta">
          <span class="task-priority"></span>
          <span class="task-blocked"></span>
          <span class="task-tag"></span><span class="task-tag"></span><span class="task-tag task-tag-more"></span>
        </div>
        <div class="task-meta task-meta-detail">
          <span class="task-due"></span><span class="subtask-progress"></span><span class="task-has-desc"></span>
        </div>
      `,
    );
    const oneLabel = card('Una', html`<div class="task-meta"><span class="task-tag"></span></div>`);
    const [first, second, third] = readBoardShape(board([{ title: 'A', cards: [bare, full, oneLabel] }]), () => 1).columns[0]?.cards ?? [];
    expect(first).toMatchObject({ labels: 0, due: false, subtasks: false, description: false, blocked: false });
    expect(second).toMatchObject({ labels: 2, due: true, subtasks: true, description: true, blocked: true });
    expect(third).toMatchObject({ labels: 1, due: false });
  });
});
