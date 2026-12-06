import type { BoardStore, StoreResult } from '../../stores/index.ts';
import type { Label, LabelColor } from '../../domain/index.ts';
import { html, on, render, renderFragment, type Template } from '../../lib/html.ts';
import { requireElement } from '../../lib/utils/dom.ts';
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
  /** Stops listening to the store; call once when the owner is torn down. */
  dispose: () => void;
}

const LABEL_COLOR_NAMES: Readonly<Record<LabelColor, string>> = {
  red: 'Rojo',
  orange: 'Naranja',
  yellow: 'Amarillo',
  green: 'Verde',
  teal: 'Turquesa',
  blue: 'Azul',
  purple: 'Morado',
  gray: 'Gris',
};

/** Radio swatches: the accessible name is the Spanish color name, never the color alone. */
function swatchesTemplate(
  colors: readonly LabelColor[],
  groupName: string,
  focusKey: string,
): Template {
  return html`
    <div class="swatches" role="radiogroup" aria-label="Color">
      ${colors.map(
        (color) => html`
          <label class="swatch">
            <input
              type="radio"
              class="swatch-input"
              name="${groupName}"
              value="${color}"
              data-action="pick-color"
              data-focus-key="${focusKey}:${color}"
            />
            <span class="swatch-dot swatch-${color}" aria-hidden="true"></span>
            <span class="visually-hidden">${LABEL_COLOR_NAMES[color]}</span>
          </label>
        `,
      )}
    </div>
  `;
}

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

  const swatches = (groupName: string, focusKey: string): Template =>
    swatchesTemplate(store.getLabelColors(), groupName, focusKey);

  const checkSwatch = (root: HTMLElement, selected: LabelColor): void => {
    for (const radio of root.querySelectorAll<HTMLInputElement>('.swatch-input')) {
      radio.checked = radio.value === selected;
    }
  };

  const cardCount = (labelId: string): number =>
    store.getBoard().tasks.filter((task) => task.labelIds.includes(labelId)).length;

  const labelRowTemplate = (label: Label): Template => html`
    <li class="manager-row label-row" data-label-id="${label.id}">
      <span class="label-chip label-${label.color}">${label.name}</span>
      <input
        type="text"
        class="input"
        data-role="label-name"
        data-action="rename-label"
        data-focus-key="${label.id}:name"
        aria-label="Nombre de la etiqueta ${label.name}"
        autocomplete="off"
      />
      ${swatches(`label-color-${label.id}`, label.id)}
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-danger-text"
        data-action="remove"
        data-focus-key="${label.id}:remove"
        aria-label="Eliminar etiqueta ${label.name}"
      >Eliminar</button>
    </li>
  `;

  const renderRow = (label: Label): HTMLElement => {
    const row = render(labelRowTemplate(label));
    requireElement<HTMLInputElement>(row, '[data-role="label-name"]').value = label.name;
    checkSwatch(row, label.color);
    return row;
  };

  const renderAddForm = (): HTMLElement => {
    const form = render(html`
      <form class="label-new" data-role="new-label-form" data-action="add-label" novalidate>
        <label class="visually-hidden" for="new-label-name">Nombre de la nueva etiqueta</label>
        <input
          type="text"
          class="input"
          id="new-label-name"
          data-role="new-label-name"
          data-action="draft-name"
          autocomplete="off"
          placeholder="Nueva etiqueta"
        />
        ${swatches('label-color-new', 'new')}
        <button type="submit" class="btn btn-sm btn-primary">Añadir etiqueta</button>
      </form>
    `);
    requireElement<HTMLInputElement>(form, '[data-role="new-label-name"]').value = newName;
    checkSwatch(form, newColor);
    return form;
  };

  function renderBody(): void {
    const restoreFocus = shell.captureFocus();
    const labels = store.getLabels();
    const fragment = renderFragment(
      labels.length === 0
        ? html`<p class="field-hint">Este tablero aún no tiene etiquetas.</p>`
        : html`<ul class="manager-list" aria-label="Etiquetas del tablero"></ul>`,
    );
    fragment.querySelector('ul')?.append(...labels.map(renderRow));
    fragment.append(renderAddForm());
    shell.body.replaceChildren(fragment);
    restoreFocus();
  }

  const labelOf = (element: HTMLElement): Label | undefined => {
    const id = element.closest<HTMLElement>('[data-label-id]')?.dataset.labelId;
    return store.getLabels().find((label) => label.id === id);
  };

  const pickColor = (radio: HTMLElement): void => {
    if (!(radio instanceof HTMLInputElement) || !radio.checked) return;
    const color = store.getLabelColors().find((candidate) => candidate === radio.value);
    if (color === undefined) return;
    const label = labelOf(radio);
    if (label === undefined) newColor = color;
    else void run(store.updateLabel(label.id, { color }), 'Color actualizado.');
  };

  const renameLabel = (input: HTMLElement): void => {
    const label = labelOf(input);
    if (label === undefined || !(input instanceof HTMLInputElement)) return;
    if (!run(store.updateLabel(label.id, { name: input.value }), 'Etiqueta renombrada.')) input.value = label.name;
  };

  const removeLabel = (button: HTMLElement): void => {
    const label = labelOf(button);
    if (label === undefined) return;
    confirm({
      title: 'Eliminar etiqueta',
      message: `Se quitará de ${pluralize(cardCount(label.id), 'tarjeta', 'tarjetas')}. La etiqueta "${label.name}" dejará de existir.`,
      confirmText: 'Eliminar',
      onConfirm: () => void run(store.removeLabel(label.id), 'Etiqueta eliminada.'),
    });
  };

  const addLabel = (form: HTMLElement, event: Event): void => {
    event.preventDefault();
    const input = requireElement<HTMLInputElement>(form, '[data-role="new-label-name"]');
    newName = input.value;
    if (run(store.addLabel(input.value, newColor), `Etiqueta «${input.value.trim()}» añadida.`)) {
      newName = '';
      input.value = '';
    }
    input.focus();
  };

  on(shell.body, { remove: removeLabel });
  on(
    shell.body,
    { 'rename-label': renameLabel, 'pick-color': pickColor },
    'change',
  );
  on(
    shell.body,
    {
      'draft-name': (input) => {
        if (input instanceof HTMLInputElement) newName = input.value;
      },
    },
    'input',
  );
  on(shell.body, { 'add-label': addLabel }, 'submit');

  const unsubscribe = store.subscribe(() => {
    if (shell.isOpen()) renderBody();
  });

  return { element: shell.element, open: () => shell.open(renderBody), close: shell.close, dispose: unsubscribe };
}
