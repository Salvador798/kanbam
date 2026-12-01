import { Board } from '../components/board/Board.ts';
import type { BoardProps } from '../components/board/Board.ts';

/** `#/tablero`: the kanban board. */
export function BoardPage(props: BoardProps): HTMLElement {
  return Board(props);
}
