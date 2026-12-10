import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoBanner } from '../../../../src/components/account/DemoBanner.ts';

beforeEach(() => window.sessionStorage.clear());
afterEach(() => document.body.replaceChildren());

const mount = () => {
  const onSignIn = vi.fn();
  const onRestart = vi.fn();
  const banner = DemoBanner({ onSignIn, onRestart });
  document.body.append(banner.element);
  const click = (action: string) =>
    banner.element.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
  return { banner, onSignIn, onRestart, click };
};

describe('DemoBanner', () => {
  it('explains the demo and offers the two actions', () => {
    const { banner } = mount();
    expect(banner.element.textContent).toContain('Estás viendo una demo. Tus cambios son privados y solo se ven desde este navegador.');
    expect(banner.element.querySelector('[data-action="demo-sign-in"]')?.textContent).toBe('Iniciar sesión');
    expect(banner.element.querySelector('[data-action="demo-restart"]')?.textContent).toBe('Reiniciar demo');
  });

  it('forwards the sign-in and restart actions', () => {
    const { click, onSignIn, onRestart } = mount();
    click('demo-sign-in');
    click('demo-restart');
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it('is dismissed for the rest of the browser session', () => {
    const { banner, click } = mount();
    click('demo-dismiss');
    expect(banner.element.hidden).toBe(true);
    expect(DemoBanner({ onSignIn: vi.fn(), onRestart: vi.fn() }).element.hidden).toBe(true);
  });
});
