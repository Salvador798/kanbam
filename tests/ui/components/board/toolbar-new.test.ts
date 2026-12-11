import { describe, expect, it } from 'vitest';
import { Toolbar } from '../../../../src/components/board/Toolbar.ts';
import { createTestStore } from '../../../support/store.ts';

describe('Toolbar primary action', () => {
  it('keeps the new-task action with an accessible name, a glyph and a text label', () => {
    const toolbar = Toolbar({
      store: createTestStore().store,
      onNewTask: () => undefined,
      getView: () => 'board',
      onSelectView: () => undefined,
      onNotify: () => undefined,
      onManageBoards: () => undefined,
      onOpenColumns: () => undefined,
      onOpenLabels: () => undefined,
      onOpenArchive: () => undefined,
      onOpenTemplates: () => undefined,
    });
    const button = toolbar.element.querySelector<HTMLButtonElement>('[data-action="new-task"]');
    expect(button?.getAttribute('aria-label')).toBe('Nueva tarjeta');
    expect(button?.querySelector('svg.toolbar-new-icon')).not.toBeNull();
    expect(button?.querySelector('.toolbar-new-label')?.textContent).toBe('Nueva tarjeta');
  });
});
