import { Board } from '../components/board/Board.ts';
import type { BoardProps } from '../components/board/Board.ts';
import { ColumnTabs } from '../components/board/ColumnTabs.ts';
import { html, render } from '../lib/html.ts';

export interface BoardPageHandle {
  readonly element: HTMLElement;
  /** Stops the column tabs' visibility tracking; call before the page is replaced. */
  dispose(): void;
}

/** `#/tablero`: the kanban board, preceded by the phone-only column tabs. */
export function BoardPage(props: BoardProps): BoardPageHandle {
  const board = Board(props);
  const tabs = ColumnTabs({
    board,
    columns: props.store.getColumns().map((column) => ({
      id: column.id,
      title: column.title,
      count: props.store.getVisibleColumnTasks(column.id).length,
    })),
  });
  const page = render(html`<div class="board-page"></div>`);
  page.append(tabs.element, board);
  return { element: page, dispose: tabs.dispose };
}
