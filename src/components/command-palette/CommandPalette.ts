import { html, on, render, renderFragment } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
import { groupRanked, rankCommands } from './search.ts';
import type { RankedCommand } from './search.ts';
import type { CommandSource, PaletteCommand } from './types.ts';

export interface CommandPaletteOptions {
  readonly getCommands: CommandSource;
  readonly onClose?: () => void;
}

export interface CommandPalette {
  readonly element: HTMLDialogElement;
  open(): void;
  close(): void;
}

let instance = 0;

/** Splits `text` into plain and `<mark>` runs according to the matched character `positions`. */
function highlighted(text: string, positions: readonly number[]): Template {
  const marked = new Set(positions);
  const runs: Template[] = [];
  let buffer = '';
  let inMark = false;
  const flush = (): void => {
    if (buffer === '') return;
    runs.push(inMark ? html`<mark>${buffer}</mark>` : html`${buffer}`);
    buffer = '';
  };
  for (let i = 0; i < text.length; i++) {
    const isMarked = marked.has(i);
    if (isMarked !== inMark) {
      flush();
      inMark = isMarked;
    }
    buffer += text.charAt(i);
  }
  flush();
  return html`${runs}`;
}

function optionTemplate(item: RankedCommand, id: string, index: number): Template {
  const { title, hint } = item.command;
  return html`
    <div class="palette-option" role="option" id="${id}" aria-selected="false" data-index="${index}" data-action="run"
      ><span class="palette-title">${highlighted(title, item.positions)}</span>${hint === undefined ? null : html`<span class="palette-hint">${hint}</span>`}</div>
  `;
}

function countLabel(count: number): string {
  return count === 1 ? '1 resultado' : `${count} resultados`;
}

export function createCommandPalette({ getCommands, onClose }: CommandPaletteOptions): CommandPalette {
  const uid = `palette-${++instance}`;
  const listId = `${uid}-list`;
  const dialog = render<HTMLDialogElement>(html`
    <dialog class="palette" aria-label="Paleta de comandos">
      <div class="palette-body">
        <input
          type="text"
          class="palette-input"
          role="combobox"
          aria-expanded="false"
          aria-controls="${listId}"
          aria-autocomplete="list"
          aria-label="Buscar comandos, tableros y tarjetas"
          placeholder="Buscar comandos, tableros y tarjetas…"
          autocomplete="off"
          spellcheck="false"
          data-action="search"
        />
        <div class="palette-list" id="${listId}" role="listbox" aria-label="Resultados"></div>
        <p class="palette-empty" hidden>Sin resultados</p>
        <div class="visually-hidden" aria-live="polite" aria-atomic="true" role="status"></div>
      </div>
    </dialog>
  `);
  const input = requireElement<HTMLInputElement>(dialog, '.palette-input');
  const list = requireElement<HTMLElement>(dialog, '.palette-list');
  const empty = requireElement<HTMLElement>(dialog, '.palette-empty');
  const live = requireElement<HTMLElement>(dialog, '[role="status"]');

  let commands: readonly PaletteCommand[] = [];
  let results: readonly RankedCommand[] = [];
  let optionEls: HTMLElement[] = [];
  let active = -1;
  let restoreTarget: HTMLElement | null = null;
  let isOpen = false;

  const setActive = (index: number, scroll = true) => {
    active = index;
    optionEls.forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    const current = optionEls[index];
    if (current) {
      input.setAttribute('aria-activedescendant', current.id);
      if (scroll && typeof current.scrollIntoView === 'function') current.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const renderResults = (): void => {
    results = rankCommands(input.value, commands);
    let index = 0;
    list.replaceChildren(
      renderFragment(
        html`${groupRanked(results).map(
          (section) => html`
            <div class="palette-group" role="presentation" id="${uid}-group-${section.group}">${section.group}</div>
            ${section.items.map((item) => optionTemplate(item, `${uid}-opt-${index}`, index++))}
          `,
        )}`,
      ),
    );
    optionEls = Array.from(list.querySelectorAll<HTMLElement>('.palette-option'));
    empty.hidden = results.length > 0;
    list.hidden = results.length === 0;
    live.textContent = results.length === 0 ? 'Sin resultados' : countLabel(results.length);
    setActive(results.length > 0 ? 0 : -1, false);
  };

  const cleanup = () => {
    if (!isOpen) return;
    isOpen = false;
    input.setAttribute('aria-expanded', 'false');
    const target = restoreTarget;
    restoreTarget = null;
    if (target?.isConnected) target.focus();
    onClose?.();
  };

  const close = () => {
    if (dialog.open) dialog.close();
    cleanup();
  };

  function runAt(index: number): void {
    const item = results[index];
    if (!item) return;
    close();
    item.command.run();
  }

  const indexOf = (option: HTMLElement): number => Number(option.dataset.index);
  on(dialog, { search: renderResults }, 'input');
  on(dialog, { run: (option) => runAt(indexOf(option)) });
  on(
    dialog,
    {
      run: (option) => {
        const index = indexOf(option);
        if (active !== index) setActive(index, false);
      },
    },
    'mousemove',
  );
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const last = optionEls.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (last >= 0) setActive(active >= last ? 0 : active + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (last >= 0) setActive(active <= 0 ? last : active - 1);
        break;
      case 'Home':
        if (last >= 0) {
          event.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (last >= 0) {
          event.preventDefault();
          setActive(last);
        }
        break;
      case 'Enter':
        event.preventDefault();
        runAt(active);
        break;
      default:
    }
  });
  dialog.addEventListener('close', cleanup);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  return {
    element: dialog,
    open() {
      if (dialog.open) return;
      const active = document.activeElement;
      restoreTarget = active instanceof HTMLElement && active !== document.body ? active : null;
      commands = getCommands();
      input.value = '';
      dialog.showModal();
      isOpen = true;
      input.setAttribute('aria-expanded', 'true');
      renderResults();
      input.focus();
    },
    close,
  };
}
