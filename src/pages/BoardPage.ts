import { Board } from '../components/board/Board.ts';
import type { BoardProps } from '../components/board/Board.ts';
import { BoardPager } from '../components/board/BoardPager.ts';
import { ColumnTabs } from '../components/board/ColumnTabs.ts';
import { html, render } from '../lib/html.ts';

export interface BoardPageHandle {
  readonly element: HTMLElement;
  /** Stops the column tabs' visibility tracking and the pager listeners; call before the page is replaced. */
  dispose(): void;
}

/** `#/tablero`: the kanban board, preceded by the phone-only column tabs and the column pager. */
export function BoardPage(props: BoardProps): BoardPageHandle {
  const board = Board(props);
  board.id = 'board';
  const tabs = ColumnTabs({
    board,
    columns: props.store.getColumns().map((column) => ({
      id: column.id,
      title: column.title,
      count: props.store.getVisibleColumnTasks(column.id).length,
    })),
  });
  const page = render(html`<div class="board-page"></div>`);
  const pager = BoardPager({ board });
  page.append(tabs.element, pager.element, board);
  return {
    element: page,
    dispose() {
      tabs.dispose();
      pager.dispose();
    },
  };
}
