import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Label, LabelColor } from '../../domain/index.ts';
import { el } from '../../lib/utils/dom.ts';
import { createManagerDialog, pluralize } from '../ui/manager-dialog.ts';
import type { ConfirmModalHandle } from '../task/TaskModal.ts';
import type { ToastType } from '../ui/Toast.ts';

export interface LabelManagerProps {
  store: BoardStore;
  confirm: ConfirmModalHandle['open'];
  onNotify: (message: string, type?: ToastType) => void;
}

export interface LabelManagerHandle {
  element: HTMLDialogElement;
  open: () => void;
  close: () => void;
}

export const LABEL_COLOR_NAMES: Readonly<Record<LabelColor, string>> = {
  red: 'Rojo',
  orange: 'Naranja',
  yellow: 'Amarillo',
  green: 'Verde',
  teal: 'Turquesa',
  blue: 'Azul',
  purple: 'Morado',
  gray: 'Gris',
};

export function LabelManager({ store, confirm, onNotify }: LabelManagerProps): LabelManagerHandle {
  const shell = createManagerDialog(
    'label-manager',
    'Etiquetas',
    'label-error',
    'Las etiquetas pertenecen al tablero activo.',
  );
  let newColor: LabelColor = store.getLabelColors()[0] ?? 'gray';
  let newName = '';

  const run = (result: StoreResult, success?: string): boolean => {
    if (result.ok) {
      shell.setError(null);
      if (success !== undefined) onNotify(success, 'success');
    } else {
      shell.setError(result.error.message);
    }
    return result.ok;
  };

  /** Radio swatches: the accessible name is the Spanish color name, never the color alone. */
  const swatches = (groupName: string, selected: LabelColor, onPick: (color: LabelColor) => void, focusKey: string) =>
    el(
      'div',
      { className: 'swatches', attrs: { role: 'radiogroup', 'aria-label': 'Color' } },
      ...store.getLabelColors().map((color) => {
        const radio = el('input', {
          className: 'swatch-input',
          attrs: { type: 'radio', name: groupName, value: color, 'data-focus-key': `${focusKey}:${color}` },
        });
        radio.checked = color === selected;
        radio.addEventListener('change', () => {
          if (radio.checked) onPick(color);
        });
        return el(
          'label',
          { className: 'swatch' },
          radio,
          el('span', { className: `swatch-dot swatch-${color}`, attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'visually-hidden', text: LABEL_COLOR_NAMES[color] }),
        );
      }),
    );

  const cardCount = (labelId: string) =>
    store.getBoard().tasks.filter((task) => task.labelIds.includes(labelId)).length;

  const row = (label: Label) => {
    const name = el('input', {
      className: 'input',
      attrs: {
        type: 'text',
        'data-role': 'label-name',
        'data-focus-key': `${label.id}:name`,
        'aria-label': `Nombre de la etiqueta ${label.name}`,
        autocomplete: 'off',
      },
    });
    name.value = label.name;
    name.addEventListener('change', () => {
      if (run(store.updateLabel(label.id, { name: name.value }), 'Etiqueta renombrada.')) return;
      name.value = label.name;
    });
    const remove = el('button', {
      className: 'btn btn-ghost btn-sm btn-danger-text',
      text: 'Eliminar',
      attrs: {
        type: 'button',
        'data-action': 'remove',
        'data-focus-key': `${label.id}:remove`,
        'aria-label': `Eliminar etiqueta ${label.name}`,
      },
    });
    remove.addEventListener('click', () => {
      const count = cardCount(label.id);
      confirm({
        title: 'Eliminar etiqueta',
        message: `Se quitará de ${pluralize(count, 'tarjeta', 'tarjetas')}. La etiqueta "${label.name}" dejará de existir.`,
        confirmText: 'Eliminar',
        onConfirm: () => void run(store.removeLabel(label.id), 'Etiqueta eliminada.'),
      });
    });
    return el(
      'li',
      { className: 'manager-row label-row', attrs: { 'data-label-id': label.id } },
      el('span', { className: `label-chip label-${label.color}`, text: label.name }),
      name,
      swatches(
        `label-color-${label.id}`,
        label.color,
        (color) => void run(store.updateLabel(label.id, { color }), 'Color actualizado.'),
        label.id,
      ),
      remove,
    );
  };

  const addForm = () => {
    const input = el('input', {
      className: 'input',
      attrs: { type: 'text', id: 'new-label-name', 'data-role': 'new-label-name', autocomplete: 'off', placeholder: 'Nueva etiqueta' },
    });
    input.value = newName;
    input.addEventListener('input', () => {
      newName = input.value;
    });
    const form = el(
      'form',
      { className: 'label-new', attrs: { 'data-role': 'new-label-form', novalidate: '' } },
      el('label', { className: 'visually-hidden', text: 'Nombre de la nueva etiqueta', attrs: { for: 'new-label-name' } }),
      input,
      swatches('label-color-new', newColor, (color) => (newColor = color), 'new'),
      el('button', { className: 'btn btn-sm btn-primary', text: 'Añadir etiqueta', attrs: { type: 'submit' } }),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      newName = input.value;
      if (run(store.addLabel(input.value, newColor), `Etiqueta «${input.value.trim()}» añadida.`)) {
        newName = '';
        input.value = '';
      }
      input.focus();
    });
    return form;
  };

  function render(): void {
    const restoreFocus = shell.captureFocus();
    const labels = store.getLabels();
    shell.body.replaceChildren(
      labels.length === 0
        ? el('p', { className: 'field-hint', text: 'Este tablero aún no tiene etiquetas.' })
        : el('ul', { className: 'manager-list', attrs: { 'aria-label': 'Etiquetas del tablero' } }, ...labels.map(row)),
      addForm(),
    );
    restoreFocus();
  }

  store.subscribe(() => {
    if (shell.isOpen()) render();
  });

  return { element: shell.element, open: () => shell.open(render), close: shell.close };
}
