import { describe, expect, it } from 'vitest';
import { findRowViolation } from '../../../src/domain/persistence-rules.ts';
import { FIXED_NOW, emptyBoard } from '../../support/v3.ts';

const base = { id: 'e', boardId: 'a', at: FIXED_NOW, origin: 'user' as const };

describe('findRowViolation', () => {
  it('accepts well-formed boards and events', () => {
    const events = [{ ...base, type: 'board.created' as const }];
    expect(findRowViolation([emptyBoard({ id: 'a' })], events)).toBeNull();
  });

  it('flags an oversized board as TOO_LARGE', () => {
    const huge = emptyBoard({ id: 'big' });
    const bloated = { ...huge, labels: [{ id: 'l', name: 'y'.repeat(2_200_000), color: 'red' as const }] };
    expect(findRowViolation([bloated], [])).toBe('TOO_LARGE');
  });

  it('flags an oversized event payload as TOO_LARGE', () => {
    const event = { ...base, type: 'task.blocked' as const, taskId: 't', reason: 'r'.repeat(17_000) };
    expect(findRowViolation([], [event])).toBe('TOO_LARGE');
  });

  it('flags long ids, unknown origins and empty board names as INVALID', () => {
    expect(findRowViolation([], [{ ...base, id: 'i'.repeat(101), type: 'board.created' }])).toBe('INVALID');
    expect(findRowViolation([], [{ ...base, origin: 'robot' as never, type: 'board.created' }])).toBe('INVALID');
    expect(findRowViolation([emptyBoard({ id: 'a', name: '' })], [])).toBe('INVALID');
    expect(findRowViolation([emptyBoard({ id: 'a', name: 'n'.repeat(81) })], [])).toBe('INVALID');
  });
});
