import { el } from '../../lib/utils/dom.ts';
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

function highlighted(text: string, positions: readonly number[]): Node[] {
  if (positions.length === 0) return [document.createTextNode(text)];
  const marked = new Set(positions);
  const nodes: Node[] = [];
  let buffer = '';
  let inMark = false;
  const flush = () => {
    if (buffer === '') return;
    nodes.push(inMark ? el('mark', { text: buffer }) : document.createTextNode(buffer));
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
  return nodes;
}

function countLabel(count: number): string {
  return count === 1 ? '1 resultado' : `${count} resultados`;
}

export function createCommandPalette({ getCommands, onClose }: CommandPaletteOptions): CommandPalette {
  const uid = `palette-${++instance}`;
  const listId = `${uid}-list`;
  const input = el('input', {
    className: 'palette-input',
    attrs: {
      type: 'text',
      role: 'combobox',
      'aria-expanded': 'false',
      'aria-controls': listId,
      'aria-autocomplete': 'list',
      'aria-label': 'Buscar comandos, tableros y tarjetas',
      placeholder: 'Buscar comandos, tableros y tarjetas…',
      autocomplete: 'off',
      spellcheck: 'false',
    },
  });
  const list = el('div', { className: 'palette-list', attrs: { id: listId, role: 'listbox', 'aria-label': 'Resultados' } });
  const empty = el('p', { className: 'palette-empty', text: 'Sin resultados', attrs: { hidden: '' } });
  const live = el('div', {
    className: 'visually-hidden',
    attrs: { 'aria-live': 'polite', 'aria-atomic': 'true', role: 'status' },
  });
  const dialog = el(
    'dialog',
    { className: 'palette', attrs: { 'aria-label': 'Paleta de comandos' } },
    el('div', { className: 'palette-body' }, input, list, empty, live),
  );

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

  const render = () => {
    results = rankCommands(input.value, commands);
    list.replaceChildren();
    optionEls = [];
    let n = 0;
    for (const section of groupRanked(results)) {
      const headingId = `${uid}-group-${section.group}`;
      list.append(el('div', { className: 'palette-group', text: section.group, attrs: { role: 'presentation', id: headingId } }));
      for (const item of section.items) {
        const index = n++;
        const title = el('span', { className: 'palette-title' }, ...highlighted(item.command.title, item.positions));
        const option = el('div', { className: 'palette-option', attrs: { role: 'option', id: `${uid}-opt-${index}`, 'aria-selected': 'false' } }, title);
        if (item.command.hint !== undefined) option.append(el('span', { className: 'palette-hint', text: item.command.hint }));
        option.addEventListener('mousemove', () => {
          if (active !== index) setActive(index, false);
        });
        option.addEventListener('click', () => runAt(index));
        optionEls.push(option);
        list.append(option);
      }
    }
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

  input.addEventListener('input', render);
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
      render();
      input.focus();
    },
    close,
  };
}
