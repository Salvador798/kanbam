import { beforeEach, describe, expect, it } from 'vitest';
import { addColumn } from '../../../../src/domain/index.ts';
import type { Board, Workspace } from '../../../../src/domain/index.ts';
import { Board as BoardView } from '../../../../src/components/board/Board.ts';
import { createTaskModal } from '../../../../src/components/task/TaskModal.ts';
import { ctx, emptyBoard, unwrapOk } from '../../../support/v3.ts';
import { buildBoard, createTestStore } from '../../../support/store.ts';

function fiveColumns(): Board {
  const base = emptyBoard();
  const withQa = unwrapOk(addColumn(base, { title: 'QA' }, ctx()));
  return withQa;
}

function mount(workspace?: Workspace): ReturnType<typeof createTestStore> & { root: HTMLElement } {
  const created = createTestStore([], workspace ? { workspace } : {});
  const root = BoardView({ store: created.store, onEditTask: () => undefined, onDeleteTask: () => undefined });
  document.body.replaceChildren(root);
  return { ...created, root };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('Board', () => {
  it('renders the four default columns in board order', () => {
    const { root } = mount();

    const titles = Array.from(root.querySelectorAll('.column-title')).map((node) => node.textContent);
    expect(titles).toEqual(['Por hacer', 'En progreso', 'En revisión', 'Completado']);
  });

  it('renders N dynamic columns of a custom five-column board with their WIP counters', () => {
    const board = fiveColumns();
    const { root } = mount({ boards: [board], activeBoardId: board.id });

    const sections = Array.from(root.querySelectorAll<HTMLElement>('section.column'));
    expect(sections).toHaveLength(5);
    expect(sections.map((section) => section.querySelector('.column-title')?.textContent)).toEqual([
      'Por hacer',
      'En progreso',
      'En revisión',
      'Completado',
      'QA',
    ]);
    expect(sections.map((section) => section.dataset.columnId)).toEqual(board.columns.map((column) => column.id));
    expect(sections[1]?.querySelector('.column-meta')?.getAttribute('aria-label')).toBe('0 tarjetas');
  });

  it('renders cards with label chips colored by the label palette', () => {
    const seeded = buildBoard([{ title: 'Con etiquetas', tags: ['Bug', 'UI'] }]);
    const colored = ['red', 'blue'].reduce(
      (board, color, index) => {
        const label = board.labels[index];
        if (!label) return board;
        return { ...board, labels: board.labels.map((item) => (item.id === label.id ? { ...item, color: color as 'red' } : item)) };
      },
      seeded,
    );
    const { root } = mount({ boards: [colored], activeBoardId: colored.id });

    const chips = Array.from(root.querySelectorAll('.label-chip'));
    expect(chips.map((chip) => chip.textContent)).toEqual(['Bug', 'UI']);
    expect(chips[0]?.classList.contains('label-red')).toBe(true);
    expect(chips[1]?.classList.contains('label-blue')).toBe(true);
    expect(root.querySelector('.task-card')?.getAttribute('aria-label')).toContain('Etiquetas: Bug, UI');
  });

  it('shows the due badge from the injected clock', () => {
    const board = buildBoard([{ title: 'Vencida', dueDate: '2026-03-01' }]);
    const { root } = mount({ boards: [board], activeBoardId: board.id });

    expect(root.querySelector('.task-due')?.textContent).toBe('Vencida el 01/03/2026');
  });

  it('enables the move buttons by the neighbouring columns of the custom board', () => {
    const board = fiveColumns();
    const withTask = { ...buildBoard([{ title: 'T' }], board) };
    const { root } = mount({ boards: [withTask], activeBoardId: withTask.id });

    const left = root.querySelector<HTMLButtonElement>('button[data-action="move-left"]');
    const right = root.querySelector<HTMLButtonElement>('button[data-action="move-right"]');
    expect(left?.disabled).toBe(true);
    expect(right?.disabled).toBe(false);
  });
});

describe('TaskModal', () => {
  function openModal(workspace?: Workspace): {
    modal: ReturnType<typeof createTaskModal>;
    store: ReturnType<typeof createTestStore>['store'];
  } {
    const { store } = createTestStore([], workspace ? { workspace } : {});
    const modal = createTaskModal({ store });
    document.body.append(modal.element);
    if (typeof modal.element.showModal !== 'function') {
      modal.element.showModal = () => {
        modal.element.setAttribute('open', '');
      };
    }
    return { modal, store };
  }

  it('builds the column select from the board columns and defaults to the first', () => {
    const board = fiveColumns();
    const { modal } = openModal({ boards: [board], activeBoardId: board.id });

    modal.openCreate();

    const select = modal.element.querySelector<HTMLSelectElement>('#task-column-input');
    expect(Array.from(select?.options ?? []).map((option) => option.textContent)).toEqual([
      'Por hacer',
      'En progreso',
      'En revisión',
      'Completado',
      'QA',
    ]);
    expect(select?.value).toBe(board.columns[0]?.id);
  });

  it('creates a card in a custom column and resolves free-text tags into labels', () => {
    const board = fiveColumns();
    const { modal, store } = openModal({ boards: [board], activeBoardId: board.id });
    modal.openCreate();
    const qa = board.columns[4]?.id ?? '';
    const form = modal.element.querySelector('form');
    const title = modal.element.querySelector<HTMLInputElement>('#task-title-input');
    const column = modal.element.querySelector<HTMLSelectElement>('#task-column-input');
    const tag = modal.element.querySelector<HTMLInputElement>('#task-tag-input');
    if (!form || !title || !column || !tag) throw new Error('missing fields');
    title.value = 'Nueva';
    column.value = qa;
    tag.value = 'Urgente';

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    const created = store.getColumnTasks(qa)[0];
    expect(created?.title).toBe('Nueva');
    const label = store.getLabels().find((item) => item.name === 'Urgente');
    expect(label).toBeDefined();
    expect(created?.labelIds).toEqual([label?.id]);
  });

  it('prefills the label names when editing', () => {
    const board = buildBoard([{ title: 'T', tags: ['Bug'] }]);
    const { modal, store } = openModal({ boards: [board], activeBoardId: board.id });
    const task = store.getBoard().tasks[0];
    if (!task) throw new Error('missing task');

    modal.openEdit(task);

    expect(Array.from(modal.element.querySelectorAll('[data-role="chips"] li span')).map((n) => n.textContent)).toEqual(['Bug']);
  });
});


describe('Board column anchors', () => {
  it('gives every column section an id the column tabs can target', () => {
    const { root, store } = mount();
    const ids = Array.from(root.querySelectorAll<HTMLElement>('section.column')).map((section) => section.id);
    expect(ids).toEqual(store.getColumns().map((column) => `column-${column.id}`));
  });
});
