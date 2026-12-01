import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommandPalette } from '../../../../src/components/command-palette/index.ts';
import type { PaletteCommand } from '../../../../src/components/command-palette/index.ts';
import { installDialogPolyfill } from '../../../support/dialog.ts';

installDialogPolyfill();

function setup(commands?: PaletteCommand[]) {
  const run = vi.fn();
  const list: PaletteCommand[] = commands ?? [
    { id: 'a', title: 'Nueva tarjeta', group: 'Acciones', run: () => run('a') },
    { id: 'b', title: 'Ir a Tablero Personal', group: 'Tableros', run: () => run('b') },
    { id: 'c', title: 'Revisar informe', group: 'Tarjetas', hint: 'Por hacer', run: () => run('c') },
  ];
  const getCommands = vi.fn(() => list);
  const onClose = vi.fn();
  const palette = createCommandPalette({ getCommands, onClose });
  document.body.replaceChildren(palette.element);
  const input = palette.element.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('missing input');
  const options = () => Array.from(palette.element.querySelectorAll<HTMLElement>('[role="option"]'));
  const key = (k: string) =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const type = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { palette, input, options, key, type, run, getCommands, onClose, list };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('CommandPalette', () => {
  it('uses the ARIA combobox pattern', () => {
    const { palette, input, options } = setup();
    palette.open();
    const listbox = palette.element.querySelector('[role="listbox"]');
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(listbox?.id);
    expect(options()).toHaveLength(3);
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true');
  });

  it('renders group headings that are not options', () => {
    const { palette } = setup();
    palette.open();
    const headings = Array.from(palette.element.querySelectorAll('[role="presentation"]')).map((h) => h.textContent);
    expect(headings).toEqual(['Acciones', 'Tableros', 'Tarjetas']);
  });

  it('moves with arrows, wraps, Home and End', () => {
    const { palette, input, options, key } = setup();
    palette.open();
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
    key('ArrowUp');
    key('ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2]?.id);
    key('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
    key('End');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2]?.id);
    key('Home');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
  });

  it('runs the active command on Enter and closes', () => {
    const { palette, run, key, onClose } = setup();
    palette.open();
    key('ArrowDown');
    key('Enter');
    expect(run).toHaveBeenCalledExactlyOnceWith('b');
    expect(palette.element.open).toBe(false);
    expect(onClose).toHaveBeenCalled();
  });

  it('runs on click and sets active on hover', () => {
    const { palette, input, options, run } = setup();
    palette.open();
    options()[2]?.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2]?.id);
    options()[1]?.click();
    expect(run).toHaveBeenCalledExactlyOnceWith('b');
    expect(palette.element.open).toBe(false);
  });

  it('filters, highlights with <mark> and announces the count', () => {
    const { palette, options, type } = setup();
    palette.open();
    type('nt');
    expect(options()).toHaveLength(1);
    const marks = Array.from(options()[0]?.querySelectorAll('mark') ?? []).map((m) => m.textContent);
    expect(marks.join('')).toBe('Nt');
    const live = palette.element.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('1 resultado');
    type('t');
    expect(live?.textContent).toMatch(/^\d+ resultados$/);
  });

  it('shows an empty state and Enter does nothing', () => {
    const { palette, input, options, type, key, run } = setup();
    palette.open();
    type('zzzz');
    expect(options()).toHaveLength(0);
    expect(palette.element.textContent).toContain('Sin resultados');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key('Enter');
    expect(run).not.toHaveBeenCalled();
    expect(palette.element.open).toBe(true);
  });

  it('never injects command titles as HTML', () => {
    const { palette, options } = setup([
      { id: 'x', title: '<img src=x onerror=alert(1)>', group: 'Acciones', run: () => undefined },
    ]);
    palette.open();
    expect(palette.element.querySelector('img')).toBeNull();
    expect(options()[0]?.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('re-reads commands on every open and resets the query', () => {
    const { palette, input, getCommands, type, options } = setup();
    palette.open();
    type('nt');
    palette.close();
    palette.open();
    expect(getCommands).toHaveBeenCalledTimes(2);
    expect(input.value).toBe('');
    expect(options()).toHaveLength(3);
  });

  it('restores focus to the previously focused element on close', () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    const { palette } = setup();
    document.body.append(trigger);
    trigger.focus();
    palette.open();
    palette.close();
    expect(document.activeElement).toBe(trigger);
  });
});
