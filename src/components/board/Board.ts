import type { BoardStore } from '../../stores/index.ts';
import type { Task, WipEvaluation } from '../../domain/index.ts';
import { htmlToElement } from '../../lib/utils/dom.ts';
import { MOVE_ACTIONS, resolveKeyboardMove } from '../../lib/interaction/index.ts';
import type { MoveAction } from '../../lib/interaction/index.ts';
import { Column } from './Column.ts';

const EMPTY_WIP: WipEvaluation = {
  status: 'unlimited',
  count: 0,
  limit: null,
  isAtOrOverLimit: false,
  wouldExceedOnAdd: false,
};

/** Anchor of the last checkbox toggle per store, for Shift+click range selection. */
const lastToggled = new WeakMap<BoardStore, string>();

export interface BoardProps {
  store: BoardStore;
  onEditTask: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  onOpenTask?: ((task: Task) => void) | undefined;
}

export function Board({ store, onEditTask, onDeleteTask, onOpenTask }: BoardProps): HTMLElement {
  const main = htmlToElement('<main class="board" aria-label="Tablero Kanban"></main>');
  const hasActiveFilters = store.hasActiveFilters();
  const wip = store.getState().wip;
  const labels = store.getLabels();
  const referenceDate = store.getReferenceDate();

  const board = store.getBoard();
  const getMoves = (task: Task): Record<MoveAction, boolean> => {
    const canMove = (action: MoveAction) =>
      resolveKeyboardMove(board, task.id, MOVE_ACTIONS[action], { altKey: true }) !== null;
    return {
      'move-left': canMove('move-left'),
      'move-up': canMove('move-up'),
      'move-down': canMove('move-down'),
      'move-right': canMove('move-right'),
    };
  };

  const selection = new Set(store.getSelection());
  if (selection.size > 0) main.classList.add('selecting');
  const onSelectTask = (task: Task, extend: boolean) => {
    const anchor = lastToggled.get(store);
    if (extend && anchor !== undefined) store.selectRange(anchor, task.id);
    else store.toggleSelected(task.id);
    lastToggled.set(store, task.id);
  };

  main.append(
    ...store.getColumns().map((column) =>
      Column({
        column,
        labels,
        referenceDate,
        tasks: store.getVisibleColumnTasks(column.id),
        wip: wip[column.id] ?? EMPTY_WIP,
        hasActiveFilters,
        onEditTask,
        onDeleteTask,
        onOpenTask,
        getMoves,
        isSelected: (task) => selection.has(task.id),
        onSelectTask,
      }),
    ),
  );
  return main;
}
