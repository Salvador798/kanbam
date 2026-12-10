import {
  bindShortcuts,
  createAnnouncer,
  createMoveRunner,
  setupBoardDnd,
  setupMoveControls,
} from '../lib/interaction/index.ts';
import { BoardPage } from '../pages/BoardPage.ts';
import { HomePage } from '../pages/HomePage.ts';
import { NotFoundPage } from '../pages/NotFoundPage.ts';
import { AccountMenu } from '../components/account/AccountMenu.ts';
import { MainLayout } from '../layouts/MainLayout.ts';
import { Breadcrumb, breadcrumbTrail } from '../components/navigation/Breadcrumb.ts';
import { createSidebar } from '../components/navigation/Sidebar.ts';
import { VIEW_ROUTES, createRouter, viewHash } from './router.ts';
import type { ResolvedRoute, RouteChange } from './router.ts';
import { createBulkBar } from '../components/board/BulkBar.ts';
import { CalendarPage, createCalendarCursor } from '../pages/CalendarPage.ts';
import type { CalendarCursor } from '../pages/CalendarPage.ts';
import { ListPage } from '../pages/ListPage.ts';
import { MetricsPage } from '../pages/MetricsPage.ts';
import type { RangeOption } from '../components/charts/map.ts';
import { createCommandPalette } from '../components/command-palette/index.ts';
import type { PaletteCommand } from '../components/command-palette/index.ts';
import { BoardManager } from '../components/management/BoardManager.ts';
import { createNewBoardDialog } from '../components/management/NewBoardDialog.ts';
import { ColumnEditor } from '../components/management/ColumnEditor.ts';
import { LabelManager } from '../components/management/LabelManager.ts';
import { createArchiveDialog } from '../components/management/ArchiveDialog.ts';
import { createTaskDetail } from '../components/task/TaskDetail.ts';
import { createTemplateManager } from '../components/management/TemplateManager.ts';
import { createConfirmModal, createTaskModal } from '../components/task/TaskModal.ts';
import { createToast } from '../components/ui/Toast.ts';
import type { ToastType } from '../components/ui/Toast.ts';
import { Toolbar } from '../components/board/Toolbar.ts';
import { listRows } from '../stores/index.ts';
import type { BoardStore } from '../stores/index.ts';
import type { SidebarPersistence, ViewMode } from '../services/ports.ts';
import type { Task } from '../domain/index.ts';
import { requireElement } from '../lib/utils/dom.ts';
import { rememberFocus } from '../lib/utils/focus.ts';

export interface AppOptions {
  /** Where the sidebar's collapsed state is remembered; omit to keep it in memory only. */
  readonly sidebar?: SidebarPersistence;
  /** Signed-in account shown in the header; omit for a header without account bar. */
  readonly account?: {
    readonly email: string;
    /** Ends the session; resolves with a user-facing message when it failed. */
    readonly signOut: () => Promise<{ readonly error: string | null }>;
  };
}

export interface AppHandle {
  readonly element: HTMLElement;
  setAccountEmail(email: string): void;
  /** Removes every listener the app registered (router, shortcuts, store subscription). */
  dispose(): void;
}

export function App(store: BoardStore, options: AppOptions = {}): HTMLElement {
  return createApp(store, options).element;
}

export function createApp(store: BoardStore, options: AppOptions = {}): AppHandle {
  const accountMenu =
    options.account === undefined
      ? null
      : AccountMenu({ email: options.account.email, onSignOut: () => requestSignOut() });
  const layout = MainLayout(accountMenu === null ? {} : { account: accountMenu.element });
  const shell = layout.element;
  const boardContainer = layout.outlet;
  boardContainer.setAttribute('data-shortcut-collection', '');
  const announcer = createAnnouncer(shell);
  const toast = createToast();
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
  const sidebar = createSidebar({
    store,
    onOpenBoard: (boardId) => openBoard(boardId),
    onNewBoard: () => newBoardDialog.open(),
    ...(options.sidebar === undefined ? {} : { preference: options.sidebar }),
  });
  const breadcrumb = Breadcrumb();
  layout.mountNavigation({ sidebar: sidebar.element, toggle: sidebar.toggle, breadcrumb: breadcrumb.element });
  const boardManager = BoardManager({ store, confirm: confirmModal.open, onNotify });
  const newBoardDialog = createNewBoardDialog({
    store,
    onCreated: (boardId) => {
      openBoard(boardId);
      toast.show('Tablero creado.', 'success');
    },
  });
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

  /** Saves pending changes first; with unsaved ones left, asks before ending the session. */
  const requestSignOut = async (): Promise<void> => {
    const account = options.account;
    if (account === undefined) return;
    const endSession = async (): Promise<void> => {
      const { error } = await account.signOut();
      if (error !== null) toast.show(error, 'error');
    };
    if (await store.flush()) {
      await endSession();
      return;
    }
    confirmModal.open({
      title: 'Cerrar sesión',
      message: 'Hay cambios sin guardar que se perderán. ¿Cerrar sesión de todos modos?',
      confirmText: 'Cerrar sesión',
      onConfirm: () => void endSession(),
    });
  };

  let route: ResolvedRoute | null = null;
  let renders = 0;

  const toolbar = Toolbar({
    store,
    onNewTask: () => taskModal.openCreate(),
    getView: () => (route?.kind === 'view' ? route.view : null),
    onSelectView: (view) => router.navigate(view),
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
        action('home', 'Ir a Inicio', () => router.navigateHome()),
        action('new-board', 'Nuevo tablero', () => newBoardDialog.open()),
        action('view-board', 'Ver tablero', () => router.navigate('board')),
        action('view-list', 'Ver lista', () => router.navigate('list')),
        action('view-calendar', 'Ver calendario', () => router.navigate('calendar')),
        action('view-metrics', 'Ver métricas', () => router.navigate('metrics')),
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

  layout.mountHeader(toolbar.element);
  layout.main.append(bulkBar.element);
  shell.append(
    palette.element,
    taskModal.element,
    boardManager.element,
    newBoardDialog.element,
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

  const showsView = (view: ViewMode): boolean => route?.kind === 'view' && route.view === view;

  const render = () => {
    renders += 1;
    document.documentElement.dataset.theme = store.getTheme();
    toolbar.sync();
    sidebar.sync(route);
    // the sidebar lives only on the dashboard; leaving it also closes the off-canvas panel
    const onHome = route === null || route.kind === 'home';
    if (!onHome) sidebar.dismiss();
    layout.setSidebarVisible(onHome);
    breadcrumb.sync(
      route === null ? [] : breadcrumbTrail(route, store.getBoards().find((b) => b.id === store.getActiveBoardId())?.name ?? ''),
    );
    // the toolbar (search, filters, view switcher) belongs to a board; the dashboard has none
    toolbar.element.hidden = route?.kind === 'home';
    const restoreFocus = boardContainer.contains(document.activeElement) ? rememberFocus() : null;
    const current = route;
    boardContainer.dataset.view =
      current?.kind === 'view' ? current.view : current?.kind === 'home' ? 'home' : 'not-found';
    // metrics and not-found hold no cards: keyboard card shortcuts must not treat them as a collection
    boardContainer.toggleAttribute(
      'data-shortcut-collection',
      current?.kind === 'view' && current.view !== 'metrics',
    );
    disposeMetrics?.();
    disposeMetrics = null;
    if (current === null) {
      boardContainer.replaceChildren();
    } else if (current.kind === 'home') {
      boardContainer.replaceChildren(
        HomePage({
          store,
          onOpenBoard: openBoard,
          onOpenCard: openCard,
          onNewBoard: () => newBoardDialog.open(),
        }),
      );
    } else if (current.kind === 'not-found') {
      boardContainer.replaceChildren(NotFoundPage({ homeHash: viewHash('board') }));
    } else if (current.view === 'metrics') {
      const metrics = MetricsPage({
        store,
        ...(metricsRange === undefined ? {} : { initialRange: metricsRange }),
        onRangeChange: (range) => {
          metricsRange = range;
        },
      });
      disposeMetrics = metrics.dispose;
      boardContainer.replaceChildren(metrics.element);
    } else if (current.view === 'list') {
      boardContainer.replaceChildren(ListPage({ store }));
    } else if (current.view === 'calendar') {
      const boardId = store.getActiveBoardId();
      if (calendarCursor === null || calendarBoardId !== boardId) {
        calendarCursor = createCalendarCursor(store.getReferenceDate());
        calendarBoardId = boardId;
      }
      boardContainer.replaceChildren(CalendarPage({ store, cursor: calendarCursor }));
    } else {
      boardContainer.replaceChildren(
        BoardPage({
          store,
          onEditTask: handleEdit,
          onDeleteTask: handleDelete,
        }),
      );
    }
    restoreFocus?.();
  };

  /** Moves focus to the page and announces it; the view switcher keeps focus for arrow-key navigation. */
  const announceArrival = (arrived: ResolvedRoute): void => {
    const title =
      arrived.kind === 'view'
        ? `Vista: ${VIEW_ROUTES[arrived.view].title}`
        : arrived.kind === 'home'
          ? 'Inicio'
          : 'Página no encontrada';
    announcer.announce(title);
    if (toolbar.element.querySelector('.view-switcher')?.contains(document.activeElement)) return;
    boardContainer.focus({ preventScroll: true });
  };

  /** Makes `boardId` the active board and shows it on the board view. */
  function openBoard(boardId: string): void {
    const result = store.switchBoard(boardId);
    if (!result.ok) {
      toast.show(result.error.message, 'error');
      return;
    }
    router.navigate('board');
  }

  /** Shows the card's board and opens the card's detail on top of it. */
  function openCard(boardId: string, taskId: string): void {
    openBoard(boardId);
    if (store.getActiveBoardId() === boardId) taskDetail.open(taskId);
  }

  // the url is the source of truth: the store's active view (and its per-board "last view") follows it
  const router = createRouter({
    onRoute: (next: ResolvedRoute, change: RouteChange) => {
      route = next;
      const before = renders;
      if (next.kind === 'view') store.setActiveView(next.view);
      if (renders === before) render();
      if (change !== 'initial') announceArrival(next);
    },
  });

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
  const unbindShortcuts = bindShortcuts(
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
  const unsubscribeStore = store.subscribe((next) => {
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
    // store-driven view changes (saved view, board switch) travel through the router
    if (next.activeView !== previous.activeView && !showsView(next.activeView) && route?.kind !== 'home') {
      router.navigate(next.activeView);
      return;
    }
    render();
  });
  router.start();

  const startupWarning = store.getStartupWarning();
  if (startupWarning !== undefined) {
    toast.show(startupWarning, 'error');
  }

  return {
    element: shell,
    setAccountEmail: (email) => accountMenu?.setEmail(email),
    dispose() {
      unbindShortcuts();
      unsubscribeStore();
      bulkBar.dispose();
      labelManager.dispose();
      columnEditor.dispose();
      boardManager.dispose();
      router.dispose();
      disposeMetrics?.();
      disposeMetrics = null;
    },
  };
}
