import { dashboardStatus, dueSoonGroups, overdueItems, boardSummaries } from '../stores/index.ts';
import type { BoardStore, BoardSummary, DueSoonItem } from '../stores/index.ts';
import { PRIORITY_LABELS } from '../domain/index.ts';
import { html, on, render, type Template } from '../lib/html.ts';
import { viewHash } from '../app/router.ts';

export interface HomePageProps {
  readonly store: BoardStore;
  /** Activates the board and shows it. */
  readonly onOpenBoard: (boardId: string) => void;
  /** Activates the board, shows it and opens the card's detail. */
  readonly onOpenCard: (boardId: string, taskId: string) => void;
  readonly onNewBoard: () => void;
}

const DUE_SOON_DAYS = 7;
const OVERDUE_ID = 'home-overdue';
const DUE_ID = 'home-due';
const BOARDS_ID = 'home-boards';

const dateFormat = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

/** `YYYY-MM-DD` as `DD/MM/YYYY`. */
const formatDay = (isoDay: string): string => isoDay.split('-').reverse().join('/');

const cardsLabel = (count: number): string => `${count} ${count === 1 ? 'tarjeta' : 'tarjetas'}`;

function jump(label: string, target: string): Template {
  return html`<button type="button" class="home-jump" data-action="jump" data-target="${target}">${label}</button>`;
}

/** The one sentence that says what needs attention; its counts jump to their sections. */
function statusSentence(overdue: number, dueThisWeek: number): Template {
  if (overdue === 0 && dueThisWeek === 0) return html`No tienes tarjetas pendientes de fecha.`;
  const overdueLabel = `${cardsLabel(overdue)} ${overdue === 1 ? 'vencida' : 'vencidas'}`;
  const dueVerb = dueThisWeek === 1 ? 'vence' : 'vencen';
  if (dueThisWeek === 0) return html`Tienes ${jump(overdueLabel, OVERDUE_ID)}.`;
  if (overdue === 0) {
    return html`Tienes ${jump(`${cardsLabel(dueThisWeek)} que ${dueVerb} esta semana`, DUE_ID)}.`;
  }
  return html`Tienes ${jump(overdueLabel, OVERDUE_ID)} y ${jump(`${dueThisWeek} que ${dueVerb} esta semana`, DUE_ID)}.`;
}

function laneBar(summary: BoardSummary): Template {
  const label = summary.columns.map((column) => `${column.columnName} ${column.count}`).join(', ');
  const segments = summary.columns
    .filter((column) => column.count > 0)
    .map(
      (column) =>
        html`<span class="lane-segment ${column.isDone ? 'lane-done' : ''}" style="flex-grow: ${column.count}"></span>`,
    );
  return html`<div class="lane-bar" role="img" aria-label="${label}" title="${label}">${segments}</div>`;
}

function boardCard(summary: BoardSummary): Template {
  const overdue =
    summary.overdueCards > 0
      ? html` · <span class="board-card-overdue">${summary.overdueCards} ${summary.overdueCards === 1 ? 'vencida' : 'vencidas'}</span>`
      : '';
  const wip = summary.wipOverLimit > 0 ? html`<span class="board-card-wip">Límite WIP superado</span>` : '';
  return html`
    <li class="board-card">
      <a class="board-card-name" href="${viewHash('board')}" data-action="open-board" data-board-id="${summary.id}">${summary.name}</a>
      ${laneBar(summary)}
      <p class="board-card-meta">${cardsLabel(summary.totalCards)}${overdue} · ${summary.completionPercent} % completado</p>
      ${wip}
    </li>
  `;
}

function dueItem(item: DueSoonItem): Template {
  const priority = PRIORITY_LABELS[item.priority];
  return html`
    <li class="due-item">
      <span class="priority-dot prio-${item.priority}" role="img" aria-label="Prioridad ${priority.toLowerCase()}" title="Prioridad ${priority.toLowerCase()}"></span>
      <div class="due-item-text">
        <a href="${viewHash('board')}" data-action="open-card" data-board-id="${item.boardId}" data-task-id="${item.taskId}">${item.title}</a>
        <span class="due-item-board">${item.boardName}</span>
      </div>
      <time datetime="${item.dueDate}">${formatDay(item.dueDate)}</time>
    </li>
  `;
}

/** Empty state of an aside section: a sentence and the next useful step. */
function emptySection(message: string, hasBoards: boolean): Template {
  return html`
    <div class="home-empty">
      <p>${message}</p>
      ${hasBoards
        ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="jump" data-target="${BOARDS_ID}">Ver tus tableros</button>`
        : html`<button type="button" class="btn btn-ghost btn-sm" data-action="new-board">Crear un tablero</button>`}
    </div>
  `;
}

function dueGroup(title: string, items: readonly DueSoonItem[]): Template {
  if (items.length === 0) return html``;
  return html`
    <div class="due-group">
      <h3>${title}</h3>
      <ul class="due-list">${items.map(dueItem)}</ul>
    </div>
  `;
}

function emptyWorkspace(): Template {
  return html`
    <div class="home-welcome">
      <h2 id="${BOARDS_ID}-title">Aún no tienes tableros</h2>
      <p>Un tablero reúne tus tarjetas en columnas. Crea el primero para empezar.</p>
      <button type="button" class="btn btn-primary" data-action="new-board">Crear tu primer tablero</button>
    </div>
  `;
}

/** Home dashboard: what needs attention first, then every board and the cards coming due. */
export function HomePage({ store, onOpenBoard, onOpenCard, onNewBoard }: HomePageProps): HTMLElement {
  const referenceDate = store.getReferenceDate();
  const boards = store.getBoards();
  const archived = store.getArchivedBoards();
  const summaries = boardSummaries(boards, referenceDate);
  const status = dashboardStatus(boards, referenceDate, DUE_SOON_DAYS);
  const overdue = overdueItems(boards, referenceDate);
  const groups = dueSoonGroups(boards, referenceDate, DUE_SOON_DAYS);
  const hasBoards = summaries.length > 0;
  const hasDue = status.dueThisWeek > 0;
  const page = render(html`
    <section class="home" aria-labelledby="home-title">
      <header class="home-header">
        <div class="home-heading">
          <h1 id="home-title">Inicio</h1>
          <time class="home-date" datetime="${referenceDate.toISOString()}">${dateFormat.format(referenceDate)}</time>
        </div>
        <button type="button" class="btn btn-primary" data-action="new-board">Nuevo tablero</button>
        <p class="home-status">${statusSentence(status.overdue, status.dueThisWeek)}</p>
      </header>
      <div class="home-columns">
        <section class="home-main" id="${BOARDS_ID}" aria-labelledby="${BOARDS_ID}-title">
          ${hasBoards
            ? html`
                <h2 id="${BOARDS_ID}-title" tabindex="-1">Tus tableros <span class="home-count">${summaries.length}</span></h2>
                <ul class="board-grid">
                  ${summaries.map(boardCard)}
                  <li class="board-card-new">
                    <button type="button" data-action="new-board">Nuevo tablero</button>
                  </li>
                </ul>
              `
            : emptyWorkspace()}
          ${archived.length > 0
            ? html`
                <details class="home-archived">
                  <summary>Archivados (${archived.length})</summary>
                  <ul>${archived.map((board) => html`<li>${board.name}</li>`)}</ul>
                </details>
              `
            : ''}
        </section>
        <aside class="home-aside" aria-label="Fechas de entrega">
          <section class="home-panel home-panel-overdue" id="${OVERDUE_ID}" aria-labelledby="${OVERDUE_ID}-title">
            <h2 id="${OVERDUE_ID}-title" tabindex="-1">Vencidas</h2>
            ${overdue.length === 0
              ? emptySection('Nada vencido: vas al día.', hasBoards)
              : html`<ul class="due-list">${overdue.map(dueItem)}</ul>`}
          </section>
          <section class="home-panel" id="${DUE_ID}" aria-labelledby="${DUE_ID}-title">
            <h2 id="${DUE_ID}-title" tabindex="-1">Vencen pronto</h2>
            ${hasDue
              ? html`${dueGroup('Hoy', groups.today)}${dueGroup('Mañana', groups.tomorrow)}${dueGroup('Esta semana', groups.thisWeek)}`
              : emptySection(`Nada vence en los próximos ${DUE_SOON_DAYS} días.`, hasBoards)}
          </section>
        </aside>
      </div>
    </section>
  `);
  on(page, {
    'open-board': (link, event) => {
      event.preventDefault();
      onOpenBoard(link.dataset.boardId ?? '');
    },
    'open-card': (link, event) => {
      event.preventDefault();
      onOpenCard(link.dataset.boardId ?? '', link.dataset.taskId ?? '');
    },
    'new-board': onNewBoard,
    jump: (button) => {
      const section = page.querySelector<HTMLElement>(`#${button.dataset.target ?? ''}`);
      if (section === null) return;
      section.scrollIntoView?.({ block: 'start' });
      section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    },
  });
  return page;
}
