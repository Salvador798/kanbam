import { MOVE_HELP_ID } from './components/TaskCard.ts';
import {
  bindShortcuts,
  createAnnouncer,
  createMoveRunner,
  setupBoardDnd,
  setupMoveControls,
} from './interaction/index.ts';
import { Board } from './components/Board.ts';
import { createBulkBar } from './components/BulkBar.ts';
import { CalendarView, createCalendarCursor } from './components/CalendarView.ts';
import type { CalendarCursor } from './components/CalendarView.ts';
import { ListView } from './components/ListView.ts';
import { MetricsView } from './components/MetricsView.ts';
import type { RangeOption } from './metrics/map.ts';
import { createCommandPalette } from './command-palette/index.ts';
import type { PaletteCommand } from './command-palette/index.ts';
import { BoardManager } from './components/BoardManager.ts';
import { ColumnEditor } from './components/ColumnEditor.ts';
import { LabelManager } from './components/LabelManager.ts';
import { createArchiveDialog } from './components/ArchiveDialog.ts';
import { createTaskDetail } from './components/TaskDetail.ts';
import { createTemplateManager } from './components/TemplateManager.ts';
import { createConfirmModal, createTaskModal } from './components/TaskModal.ts';
import { createToast } from './components/Toast.ts';
import type { ToastType } from './components/Toast.ts';
import { Toolbar } from './components/Toolbar.ts';
import { listRows } from '../application/index.ts';
import type { BoardStore } from '../application/index.ts';
import type { Task } from '../domain/index.ts';
import { htmlToElement, requireElement } from './utils/dom.ts';
import { rememberFocus } from './utils/focus.ts';

export function App(store: BoardStore): HTMLElement {
  const shell = htmlToElement(`
    <div class="app-shell">
      <p id="${MOVE_HELP_ID}" class="visually-hidden">
        Para mover la tarjeta enfocada usa Alt más las flechas: izquierda y derecha cambian de
        columna, arriba y abajo cambian el orden.
      </p>
      <div data-slot="board"></div>
      <footer class="app-footer">
        <details class="shortcuts-help">
          <summary>Atajos de teclado</summary>
          <dl class="shortcuts-list">
            <dt><kbd>N</kbd></dt><dd>Nueva tarjeta</dd>
            <dt><kbd>/</kbd></dt><dd>Buscar</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Z</kbd></dt><dd>Deshacer</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Y</kbd> o <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></dt><dd>Rehacer</dd>
            <dt><kbd>Alt</kbd> + <kbd>←</kbd> <kbd>→</kbd></dt><dd>Mover la tarjeta enfocada de columna</dd>
            <dt><kbd>Alt</kbd> + <kbd>↑</kbd> <kbd>↓</kbd></dt><dd>Reordenar la tarjeta enfocada</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>K</kbd></dt><dd>Paleta de comandos (Ctrl+K)</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>A</kbd></dt><dd>Seleccionar todas las tarjetas visibles</dd>
            <dt><kbd>Esc</kbd></dt><dd>Cerrar diálogos o limpiar la selección</dd>
          </dl>
        </details>
      </footer>
    </div>
  `);

  const toast = createToast();
  const boardContainer = requireElement<HTMLDivElement>(shell, '[data-slot="board"]');
  boardContainer.setAttribute('data-shortcut-collection', '');
  const announcer = createAnnouncer(shell);
  const runMove = createMoveRunner(store, announcer, (message) => toast.show(message, 'error'));
  setupBoardDnd(boardContainer, store, runMove);
  setupMoveControls(boardContainer, store, runMove);

  const confirmModal = createConfirmModal();
  const taskModal = createTaskModal({
    store,
    onSaved: (mode) => {
      toast.show(mode === 'create' ? 'Tarjeta creada.' : 'Cambios guardados.', 'success');
    },
  });

  const onNotify = (message: string, type?: ToastType) => toast.show(message, type);
  const boardManager = BoardManager({ store, confirm: confirmModal.open, onNotify });
  const columnEditor = ColumnEditor({ store, onNotify });
  const labelManager = LabelManager({ store, confirm: confirmModal.open, onNotify });
  const taskDetail = createTaskDetail({
    store,
    toast,
    announce: announcer.announce,
    onEditTask: (task) => taskModal.openEdit(task),
  });
  const archiveDialog = createArchiveDialog({ store, toast });
  const templateManager = createTemplateManager({ store, toast });

  const handleRequestResetDemo = () => {
    confirmModal.open({
      title: 'Restaurar tablero demo',
      message: 'Se reemplazarán las tarjetas actuales por las de ejemplo.',
      confirmText: 'Restaurar',
      tone: 'primary',
      onConfirm: () => {
        const result = store.resetDemo();
        if (result.ok) {
          toast.show('Demo restaurada.', 'info');
        } else {
          toast.show(result.error.message, 'error');
        }
      },
    });
  };

  const toolbar = Toolbar({
    store,
    onNewTask: () => taskModal.openCreate(),
    onRequestResetDemo: handleRequestResetDemo,
    onNotify,
    onManageBoards: () => boardManager.open(),
    onOpenColumns: () => columnEditor.open(),
    onOpenLabels: () => labelManager.open(),
    onOpenArchive: () => archiveDialog.open(),
    onOpenTemplates: () => templateManager.open(),
  });

  const bulkBar = createBulkBar({
    store,
    toast,
    announce: announcer.announce,
    confirm: confirmModal.open,
  });

  let calendarCursor: CalendarCursor | null = null;
  let calendarBoardId = '';
  let metricsRange: RangeOption | undefined;
  let disposeMetrics: (() => void) | null = null;

  const palette = createCommandPalette({
    getCommands: (): readonly PaletteCommand[] => {
      const action = (id: string, title: string, run: () => void, hint?: string): PaletteCommand => ({
        id: `action:${id}`,
        title,
        group: 'Acciones',
        ...(hint === undefined ? {} : { hint }),
        run,
      });
      const board = store.getBoard();
      const referenceDate = store.getReferenceDate();
      const actions: PaletteCommand[] = [
        action('new-task', 'Nueva tarjeta', () => taskModal.openCreate(), 'N'),
        action('undo', 'Deshacer', () => travel('undo'), 'Ctrl+Z'),
        action('redo', 'Rehacer', () => travel('redo'), 'Ctrl+Y'),
        action('theme', 'Cambiar tema', () => store.toggleTheme()),
        action('export', 'Exportar', () => toolbar.trigger('export')),
        action('import', 'Importar', () => toolbar.trigger('import')),
        action('columns', 'Columnas', () => columnEditor.open()),
        action('labels', 'Etiquetas', () => labelManager.open()),
        action('templates', 'Plantillas', () => templateManager.open()),
        action('archive', 'Tarjetas archivadas', () => archiveDialog.open()),
        action('view-board', 'Ver tablero', () => store.setActiveView('board')),
        action('view-list', 'Ver lista', () => store.setActiveView('list')),
        action('view-calendar', 'Ver calendario', () => store.setActiveView('calendar')),
        action('view-metrics', 'Ver métricas', () => store.setActiveView('metrics')),
      ];
      const boards: PaletteCommand[] = store.getBoards().map((candidate) => ({
        id: `board:${candidate.id}`,
        title: candidate.name,
        group: 'Tableros',
        ...(candidate.id === board.id ? { hint: 'Activo' } : {}),
        run: () => {
          const result = store.switchBoard(candidate.id);
          if (!result.ok) toast.show(result.error.message, 'error');
        },
      }));
      const cards: PaletteCommand[] = listRows(board, store.getFilters(), referenceDate).map((row) => ({
        id: `task:${row.task.id}`,
        title: row.task.title,
        group: 'Tarjetas',
        keywords: [row.columnTitle, ...row.labels.map((label) => label.name)],
        hint: row.columnTitle,
        run: () => taskDetail.open(row.task.id),
      }));
      const views: PaletteCommand[] = store.getSavedViews().map((view) => ({
        id: `view:${view.id}`,
        title: view.name,
        group: 'Vistas',
        run: () => {
          const result = store.applySavedView(view.id);
          if (!result.ok) toast.show(result.error.message, 'error');
        },
      }));
      return [...actions, ...boards, ...cards, ...views];
    },
  });

  shell.prepend(toolbar.element);
  shell.append(
    bulkBar.element,
    palette.element,
    taskModal.element,
    boardManager.element,
    columnEditor.element,
    labelManager.element,
    taskDetail.element,
    archiveDialog.element,
    templateManager.element,
    confirmModal.element,
    toast.element,
  );

  boardContainer.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const trigger = event.target.closest<HTMLElement>('[data-action="open-detail"]');
    const taskId = trigger?.closest<HTMLElement>('[data-task-id]')?.dataset.taskId;
    if (taskId !== undefined) taskDetail.open(taskId);
  });

  const handleEdit = (task: Task) => {
    taskModal.openEdit(task);
  };

  const handleDelete = (task: Task) => {
    confirmModal.open({
      title: 'Eliminar tarjeta',
      message: `¿Seguro que quieres eliminar "${task.title}"?`,
      confirmText: 'Eliminar',
      onConfirm: () => {
        const result = store.deleteTask(task.id);
        if (result.ok) {
          toast.show('Tarjeta eliminada.', 'info', {
            actionLabel: 'Deshacer',
            onAction: () => {
              const undone = store.undo();
              toast.show(
                undone.ok ? 'Eliminación deshecha.' : undone.error.message,
                undone.ok ? 'success' : 'error',
              );
            },
          });
        } else {
          toast.show(result.error.message, 'error');
        }
      },
    });
  };

  const render = () => {
    document.documentElement.dataset.theme = store.getTheme();
    toolbar.sync();
    const restoreFocus = boardContainer.contains(document.activeElement) ? rememberFocus() : null;
    const view = store.getActiveView();
    boardContainer.dataset.view = view;
    // metrics holds no cards: keyboard card shortcuts must not treat it as a collection
    boardContainer.toggleAttribute('data-shortcut-collection', view !== 'metrics');
    disposeMetrics?.();
    disposeMetrics = null;
    if (view === 'metrics') {
      const metrics = MetricsView({
        store,
        ...(metricsRange === undefined ? {} : { initialRange: metricsRange }),
        onRangeChange: (range) => {
          metricsRange = range;
        },
      });
      disposeMetrics = metrics.dispose;
      boardContainer.replaceChildren(metrics.element);
    } else if (view === 'list') {
      boardContainer.replaceChildren(ListView({ store }));
    } else if (view === 'calendar') {
      const boardId = store.getActiveBoardId();
      if (calendarCursor === null || calendarBoardId !== boardId) {
        calendarCursor = createCalendarCursor(store.getReferenceDate());
        calendarBoardId = boardId;
      }
      boardContainer.replaceChildren(CalendarView({ store, cursor: calendarCursor }));
    } else {
      boardContainer.replaceChildren(
        Board({
          store,
          onEditTask: handleEdit,
          onDeleteTask: handleDelete,
        }),
      );
    }
    restoreFocus?.();
  };

  const searchInput = requireElement<HTMLInputElement>(toolbar.element, '[data-role="search"]');
  const travel = (action: 'undo' | 'redo') => {
    if (action === 'undo' ? !store.canUndo() : !store.canRedo()) return;
    const result = action === 'undo' ? store.undo() : store.redo();
    if (result.ok) {
      toast.show(action === 'undo' ? 'Cambio deshecho.' : 'Cambio rehecho.', 'info');
    } else {
      toast.show(result.error.message, 'error');
    }
  };

  // Escape is intentionally not bound: <dialog> closes itself and must not be preventDefault-ed
  bindShortcuts(
    document,
    {
      'new-task': () => taskModal.openCreate(),
      'focus-search': () => searchInput.focus(),
      undo: () => travel('undo'),
      redo: () => travel('redo'),
      'command-palette': () => palette.open(),
      'select-all': () => store.selectAllVisible(),
      'clear-selection': () => store.clearSelection(),
    },
    () => document.querySelector('dialog[open]') !== null,
    { hasSelection: () => store.getSelection().length > 0 },
  );

  // write-behind failures arrive out of band: the change itself was kept in memory
  store.onPersistError((error) => toast.show(error.message, 'error'));

  // saving status changes alone must not rebuild the board (it would drop focus and scroll)
  let rendered = store.getState();
  store.subscribe((next) => {
    const previous = rendered;
    rendered = next;
    if (
      previous.workspace === next.workspace &&
      previous.filters === next.filters &&
      previous.theme === next.theme &&
      previous.activeView === next.activeView &&
      previous.sort === next.sort &&
      previous.savedViews === next.savedViews &&
      previous.selection === next.selection
    ) {
      return;
    }
    render();
  });
  render();

  const startupWarning = store.getStartupWarning();
  if (startupWarning !== undefined) {
    toast.show(startupWarning, 'error');
  }

  return shell;
}
