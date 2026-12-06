import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabelManager } from '../../../../src/components/management/LabelManager.ts';
import { createFakeConfirm, installDialogPolyfill } from '../../../support/dialog.ts';
import { createTestStore } from '../../../support/store.ts';

beforeAll(installDialogPolyfill);
beforeEach(() => document.body.replaceChildren());

function mount() {
  const { store } = createTestStore([
    { title: 'A', tags: ['Bug'] },
    { title: 'B', tags: ['Bug', 'UI'] },
  ]);
  const { confirm, requests } = createFakeConfirm();
  const onNotify = vi.fn();
  const manager = LabelManager({ store, confirm, onNotify });
  document.body.append(manager.element);
  manager.open();
  return { store, requests, onNotify, root: manager.element };
}

const q = <T extends Element>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};

describe('LabelManager', () => {
  it('lists labels with a chip preview colored by the label token class', () => {
    const { store, root } = mount();
    const bug = store.getLabels().find((l) => l.name === 'Bug');
    const chip = q<HTMLElement>(root, `[data-label-id="${bug?.id}"] .label-chip`);
    expect(chip.textContent).toBe('Bug');
    expect(chip.className).toContain(`label-${bug?.color}`);
  });

  it('exposes colors as radios with Spanish accessible names', () => {
    const { store, root } = mount();
    const bug = store.getLabels()[0];
    const group = q<HTMLElement>(root, `[data-label-id="${bug?.id}"] [role="radiogroup"]`);
    const names = Array.from(group.querySelectorAll('label')).map((l) => l.textContent?.trim());
    expect(names).toEqual(['Rojo', 'Naranja', 'Amarillo', 'Verde', 'Turquesa', 'Azul', 'Morado', 'Gris']);
    expect(group.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1);
  });

  it('renames a label and shows validation errors', () => {
    const { store, root } = mount();
    const bug = store.getLabels().find((l) => l.name === 'Bug');
    const input = q<HTMLInputElement>(root, `[data-label-id="${bug?.id}"] [data-role="label-name"]`);
    input.value = 'Fallo';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.getLabels().map((l) => l.name)).toContain('Fallo');

    const again = q<HTMLInputElement>(root, `[data-label-id="${bug?.id}"] [data-role="label-name"]`);
    again.value = '';
    again.dispatchEvent(new Event('change', { bubbles: true }));
    expect(q<HTMLElement>(root, '[data-role="label-error"]').hidden).toBe(false);
  });

  it('changes the color through the radio swatches', () => {
    const { store, root } = mount();
    const bug = store.getLabels().find((l) => l.name === 'Bug');
    const radio = q<HTMLInputElement>(root, `[data-label-id="${bug?.id}"] input[value="purple"]`);
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.getLabels().find((l) => l.id === bug?.id)?.color).toBe('purple');
  });

  it('adds a label with the chosen color', () => {
    const { store, root } = mount();
    q<HTMLInputElement>(root, '[data-role="new-label-name"]').value = 'Idea';
    const radio = q<HTMLInputElement>(root, 'form[data-role="new-label-form"] input[value="teal"]');
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    q<HTMLFormElement>(root, 'form[data-role="new-label-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(store.getLabels().find((l) => l.name === 'Idea')?.color).toBe('teal');
  });

  it('confirms removal stating how many cards lose the label', () => {
    const { store, root, requests } = mount();
    const bug = store.getLabels().find((l) => l.name === 'Bug');
    q<HTMLButtonElement>(root, `[data-label-id="${bug?.id}"] [data-action="remove"]`).click();

    expect(requests[0]?.message).toContain('Se quitará de 2 tarjetas');
    expect(store.getLabels().map((l) => l.name)).toContain('Bug');
    requests[0]?.onConfirm();
    expect(store.getLabels().map((l) => l.name)).not.toContain('Bug');
  });
});
