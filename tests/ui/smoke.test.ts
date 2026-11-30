import { describe, expect, it } from 'vitest';

describe('dom project smoke test', () => {
  it('provides a DOM environment', () => {
    const element = document.createElement('div');
    element.textContent = 'kanbam';
    document.body.append(element);

    expect(document.body.querySelector('div')?.textContent).toBe('kanbam');
  });
});
