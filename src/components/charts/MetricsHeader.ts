import { html } from '../../lib/html.ts';
import type { Template } from '../../lib/html.ts';
import { RANGE_OPTIONS } from './map.ts';

/** Title and period picker of the metrics view; the page wires the picker, the loading state shows it inert. */
export function MetricsHeader(): Template {
  return html`
    <div class="metrics-head">
      <h2 class="metrics-title">Métricas de flujo</h2>
      <label class="metrics-range" for="metrics-range">
        <span>Periodo</span>
        <select name="range" id="metrics-range" data-action="change-range">
          ${RANGE_OPTIONS.map((option) => html`<option value="${option.value}">${option.label}</option>`)}
        </select>
      </label>
    </div>
  `;
}
