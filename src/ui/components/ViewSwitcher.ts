import type { BoardStore, ViewMode } from '../../application/index.ts';
import { el } from '../utils/dom.ts';

export interface ViewSwitcherHandle {
  readonly element: HTMLElement;
  sync: () => void;
}

const OPTIONS: readonly { readonly view: ViewMode; readonly label: string }[] = [
  { view: 'board', label: 'Tablero' },
  { view: 'list', label: 'Lista' },
  { view: 'calendar', label: 'Calendario' },
  { view: 'metrics', label: 'Métricas' },
];

/** Segmented control (radio group): arrow keys move and select, Tab leaves the group. */
export function ViewSwitcher({ store }: { readonly store: BoardStore }): ViewSwitcherHandle {
  const group = el('div', {
    className: 'view-switcher',
    attrs: { role: 'radiogroup', 'aria-label': 'Vista' },
  });
  const buttons = OPTIONS.map(({ view, label }) => {
    const button = el('button', {
      className: 'view-option',
      text: label,
      attrs: { type: 'button', role: 'radio' },
    });
    button.dataset.view = view;
    button.addEventListener('click', () => store.setActiveView(view));
    return button;
  });
  group.append(...buttons);

  group.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const current = Math.max(0, OPTIONS.findIndex((option) => option.view === store.getActiveView()));
    const next = OPTIONS[(current + step + OPTIONS.length) % OPTIONS.length];
    if (next === undefined) return;
    store.setActiveView(next.view);
    sync();
    buttons.find((button) => button.dataset.view === next.view)?.focus();
  });

  const sync = (): void => {
    const active = store.getActiveView();
    for (const button of buttons) {
      const checked = button.dataset.view === active;
      button.setAttribute('aria-checked', String(checked));
      button.tabIndex = checked ? 0 : -1;
    }
  };
  sync();

  return { element: group, sync };
}
