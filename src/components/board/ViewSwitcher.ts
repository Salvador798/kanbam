import type { ViewMode } from '../../services/ports.ts';
import { el } from '../../lib/utils/dom.ts';

export interface ViewSwitcherProps {
  /** Shown view, or null when none is (e.g. the not-found page): nothing is checked then. */
  readonly getView: () => ViewMode | null;
  /** Asks the router to show a view; the url is the source of truth. */
  readonly onSelect: (view: ViewMode) => void;
}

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
export function ViewSwitcher({ getView, onSelect }: ViewSwitcherProps): ViewSwitcherHandle {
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
    button.addEventListener('click', () => onSelect(view));
    return button;
  });
  group.append(...buttons);

  group.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const current = Math.max(0, OPTIONS.findIndex((option) => option.view === getView()));
    const next = OPTIONS[(current + step + OPTIONS.length) % OPTIONS.length];
    if (next === undefined) return;
    onSelect(next.view);
    sync();
    buttons.find((button) => button.dataset.view === next.view)?.focus();
  });

  const sync = (): void => {
    const active = getView();
    for (const [index, button] of buttons.entries()) {
      const checked = button.dataset.view === active;
      button.setAttribute('aria-checked', String(checked));
      // with nothing checked the group stays reachable through its first option
      button.tabIndex = checked || (active === null && index === 0) ? 0 : -1;
    }
  };
  sync();

  return { element: group, sync };
}
