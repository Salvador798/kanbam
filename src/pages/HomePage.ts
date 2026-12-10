import { boardSummaries, dueSoon } from '../stores/index.ts';
import type { BoardStore, BoardSummary, DueSoonItem } from '../stores/index.ts';
import { html, on, render, type Template } from '../lib/html.ts';
import { viewHash } from '../app/router.ts';

export interface HomePageProps {
  readonly store: BoardStore;
  /** Activates the board and shows it. */
  readonly onOpenBoard: (boardId: string) => void;
  readonly onNewBoard: () => void;
}

const DUE_SOON_DAYS = 7;

/** `YYYY-MM-DD` as `DD/MM/YYYY`. */
const formatDay = (isoDay: string): string => isoDay.split('-').reverse().join('/');

function stat(label: string, value: number): Template {
  return html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
}

function boardCard(summary: BoardSummary): Template {
  return html`
    <li class="board-card">
      <a class="board-card-link" href="${viewHash('board')}" data-action="open-board" data-board-id="${summary.id}">
        <span class="board-card-name">${summary.name}</span>
        <dl class="board-card-stats">
          ${stat('Tarjetas', summary.totalCards)}
          ${stat('Vencidas', summary.overdueCards)}
          ${stat('Completadas', summary.doneCards)}
        </dl>
      </a>
    </li>
  `;
}

function dueItem(item: DueSoonItem): Template {
  return html`
    <li class="due-item">
      <a href="${viewHash('board')}" data-action="open-board" data-board-id="${item.boardId}">${item.title}</a>
      <span class="due-item-board">${item.boardName}</span>
      <time datetime="${item.dueDate}">${formatDay(item.dueDate)}</time>
    </li>
  `;
}

/** Home dashboard: every board with its counters and the cards due in the next days. */
export function HomePage({ store, onOpenBoard, onNewBoard }: HomePageProps): HTMLElement {
  const referenceDate = store.getReferenceDate();
  const boards = store.getBoards();
  const summaries = boardSummaries(boards, referenceDate);
  const due = dueSoon(boards, referenceDate, { days: DUE_SOON_DAYS });
  const page = render(html`
    <section class="home" aria-labelledby="home-title">
      <div class="home-header">
        <h2 id="home-title">Inicio</h2>
        <button type="button" class="btn btn-primary" data-action="new-board">Nuevo tablero</button>
      </div>
      <div class="home-columns">
        <section class="home-section" aria-labelledby="home-boards-title">
          <h3 id="home-boards-title">Tus tableros</h3>
          <ul class="board-grid">${summaries.map(boardCard)}</ul>
        </section>
        <section class="home-section" aria-labelledby="home-due-title">
          <h3 id="home-due-title">Vencen pronto</h3>
          ${due.length === 0
            ? html`<p class="home-empty">Nada vence en los próximos ${DUE_SOON_DAYS} días.</p>`
            : html`<ul class="due-list">${due.map(dueItem)}</ul>`}
        </section>
      </div>
    </section>
  `);
  on(page, {
    'open-board': (link, event) => {
      event.preventDefault();
      onOpenBoard(link.dataset.boardId ?? '');
    },
    'new-board': onNewBoard,
  });
  return page;
}
