import { describe, expect, it } from 'vitest';
import { getDueDateEvaluation } from '../../../src/domain/index.ts';

describe('getDueDateEvaluation without an implicit clock', () => {
  it('returns none for an invalid Date reference', () => {
    expect(getDueDateEvaluation('2026-11-30', new Date('nope')).status).toBe('none');
  });

  it('returns none for an unparseable string reference', () => {
    expect(getDueDateEvaluation('2026-11-30', 'garbage').status).toBe('none');
  });

  it('still evaluates valid references', () => {
    expect(getDueDateEvaluation('2026-11-30', '2026-11-27').status).toBe('due_soon');
  });
});
