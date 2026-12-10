import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '../../../src/domain/events.ts';
import type { Board, Task, Workspace } from '../../../src/domain/model.ts';
import {
  isBoard,
  isBoardEvent,
  isCardTemplate,
  isColumn,
  isComment,
  isLabel,
  isTask,
  isWorkspace,
  sanitizeEvent,
  sanitizeWorkspace,
  sanitizeBoard,
} from '../../../src/domain/guards.ts';
import { FIXED_NOW, emptyBoard } from '../../support/v3.ts';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Tarea',
    description: '',
    columnId: 'todo',
    order: 0,
    priority: 'medium',
    labelIds: [],
    dueDate: null,
    startDate: null,
    estimate: null,
    blocked: null,
    archivedAt: null,
    subtasks: [],
    comments: [],
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides,
  };
}

function board(overrides: Partial<Board> = {}): Board {
  return emptyBoard(overrides);
}

function workspace(boards: readonly Board[] = [board()], activeBoardId = 'board-test'): Workspace {
  return { boards, activeBoardId };
}

describe('v3 guards: accepted shapes', () => {
  it('accepts a minimal valid workspace', () => {
    expect(isWorkspace(workspace())).toBe(true);
  });

  it('accepts a rich board', () => {
    const rich = board({
      labels: [{ id: 'l1', name: 'Bug', color: 'red' }],
      templates: [
        { id: 'tp1', name: 'Plantilla', title: 'T', description: '', priority: 'low', labelIds: ['l1'], subtasks: ['a'] },
      ],
      tasks: [
        task({
          labelIds: ['l1'],
          dueDate: '2026-02-28',
          startDate: '2026-02-01',
          estimate: 5,
          blocked: { reason: 'Espera API', since: FIXED_NOW },
          subtasks: [{ id: 's1', title: 'Sub', completed: false }],
          comments: [{ id: 'c1', body: 'Hola', createdAt: FIXED_NOW, updatedAt: FIXED_NOW }],
        }),
        task({ id: 't2', order: 9, archivedAt: FIXED_NOW }),
      ],
    });
    expect(isBoard(rich)).toBe(true);
  });
});

describe('v3 guards: workspace invariants', () => {
  it('rejects a workspace without boards', () => {
    expect(isWorkspace({ boards: [], activeBoardId: 'x' })).toBe(false);
  });
  it('rejects an activeBoardId that does not exist', () => {
    expect(isWorkspace(workspace([board()], 'nope'))).toBe(false);
  });
  it('rejects an archived active board', () => {
    expect(isWorkspace(workspace([board({ archivedAt: FIXED_NOW })]))).toBe(false);
  });
  it('rejects duplicate board ids', () => {
    expect(isWorkspace(workspace([board(), board()]))).toBe(false);
  });
  it('rejects non-objects', () => {
    for (const value of [null, 1, 'x', [], undefined]) expect(isWorkspace(value)).toBe(false);
  });
});

describe('v3 guards: board invariants', () => {
  const cols = board().columns;
  it('rejects zero columns', () => expect(isBoard(board({ columns: [] }))).toBe(false));
  it('rejects more than 20 columns', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({
      id: `c${i}`,
      title: `C${i}`,
      isDone: i === 0,
    }));
    expect(isBoard(board({ columns: many }))).toBe(false);
  });
  it('accepts exactly 20 columns', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({
      id: `c${i}`,
      title: `C${i}`,
      isDone: i === 19,
    }));
    expect(isBoard(board({ columns: twenty }))).toBe(true);
  });
  it('rejects zero or two done columns', () => {
    expect(isBoard(board({ columns: cols.map((c) => ({ ...c, isDone: false })) }))).toBe(false);
    expect(isBoard(board({ columns: cols.map((c) => ({ ...c, isDone: true })) }))).toBe(false);
  });
  it('rejects duplicate column ids', () => {
    const dup = [cols[0], { ...cols[1], id: 'todo' }, ...cols.slice(2)].filter(
      (c): c is (typeof cols)[number] => c !== undefined,
    );
    expect(isBoard(board({ columns: dup }))).toBe(false);
  });
  it('rejects empty ids', () => {
    expect(isBoard(board({ id: '' }))).toBe(false);
    expect(isColumn({ id: '', title: 'x', isDone: false })).toBe(false);
  });
  it('rejects bad names, rev, and timestamps', () => {
    expect(isBoard(board({ name: '   ' }))).toBe(false);
    expect(isBoard(board({ name: 'x'.repeat(61) }))).toBe(false);
    expect(isBoard(board({ rev: -1 }))).toBe(false);
    expect(isBoard(board({ rev: 1.5 }))).toBe(false);
    expect(isBoard(board({ createdAt: 'nope' }))).toBe(false);
    expect(isBoard(board({ archivedAt: 'nope' }))).toBe(false);
  });
  it('rejects invalid column fields', () => {
    expect(isColumn({ id: 'a', title: '', isDone: false })).toBe(false);
    expect(isColumn({ id: 'a', title: 'x'.repeat(41), isDone: false })).toBe(false);
    expect(isColumn({ id: 'a', title: 'x', isDone: 'no' })).toBe(false);
  });
  it('tolerates a legacy wipLimit of any value and sanitizeBoard drops it', () => {
    for (const wipLimit of [null, 3, 0, 1.5, 'x']) {
      expect(isColumn({ id: 'a', title: 'x', wipLimit, isDone: false })).toBe(true);
    }
    const legacy = board({ columns: cols.map((c) => ({ ...c, wipLimit: 2 })) });
    expect(isBoard(legacy)).toBe(true);
    const clean = sanitizeBoard(legacy);
    expect(clean.columns.every((c) => !('wipLimit' in c))).toBe(true);
    expect(JSON.stringify(clean)).not.toContain('wipLimit');
  });
});

describe('v3 guards: labels', () => {
  it('rejects case-insensitive duplicate names', () => {
    const labels = [
      { id: 'l1', name: 'Bug', color: 'red' as const },
      { id: 'l2', name: 'bug', color: 'blue' as const },
    ];
    expect(isBoard(board({ labels }))).toBe(false);
  });
  it('rejects duplicate label ids', () => {
    const labels = [
      { id: 'l1', name: 'A', color: 'red' as const },
      { id: 'l1', name: 'B', color: 'blue' as const },
    ];
    expect(isBoard(board({ labels }))).toBe(false);
  });
  it('rejects invalid color, empty name and names over 32 chars', () => {
    expect(isLabel({ id: 'l', name: 'A', color: 'magenta' })).toBe(false);
    expect(isLabel({ id: 'l', name: ' ', color: 'red' })).toBe(false);
    expect(isLabel({ id: 'l', name: 'x'.repeat(33), color: 'red' })).toBe(false);
    expect(isLabel({ id: 'l', name: 'x'.repeat(32), color: 'red' })).toBe(true);
  });
});

describe('v3 guards: tasks', () => {
  it('rejects tasks in unknown columns', () => {
    expect(isBoard(board({ tasks: [task({ columnId: 'ghost' })] }))).toBe(false);
  });
  it('accepts an archived task whose column no longer exists and keeps its order out of contiguity', () => {
    expect(
      isBoard(board({ tasks: [task({ columnId: 'gone', order: 7, archivedAt: FIXED_NOW })] })),
    ).toBe(true);
  });
  it('rejects duplicate task ids', () => {
    expect(isBoard(board({ tasks: [task(), task({ order: 1 })] }))).toBe(false);
  });
  it('rejects non-contiguous or duplicate order among active tasks', () => {
    expect(isBoard(board({ tasks: [task({ order: 1 })] }))).toBe(false);
    expect(isBoard(board({ tasks: [task(), task({ id: 't2', order: 0 })] }))).toBe(false);
    expect(isBoard(board({ tasks: [task(), task({ id: 't2', order: 2 })] }))).toBe(false);
  });
  it('ignores archived tasks when checking order', () => {
    expect(
      isBoard(board({ tasks: [task(), task({ id: 't2', order: 0, archivedAt: FIXED_NOW })] })),
    ).toBe(true);
  });
  it('rejects labelIds that do not exist on the board or repeat', () => {
    expect(isBoard(board({ tasks: [task({ labelIds: ['missing'] })] }))).toBe(false);
    const labels = [{ id: 'l1', name: 'A', color: 'red' as const }];
    expect(isBoard(board({ labels, tasks: [task({ labelIds: ['l1', 'l1'] })] }))).toBe(false);
  });
  it.each([
    ['empty title', { title: '' }],
    ['long title', { title: 'x'.repeat(121) }],
    ['long description', { description: 'x'.repeat(2001) }],
    ['bad priority', { priority: 'urgent' }],
    ['bad due date', { dueDate: '2026-02-30' }],
    ['bad start date', { startDate: '01/02/2026' }],
    ['zero estimate', { estimate: 0 }],
    ['huge estimate', { estimate: 1000 }],
    ['negative order', { order: -1 }],
    ['empty block reason', { blocked: { reason: '', since: FIXED_NOW } }],
    ['bad block since', { blocked: { reason: 'x', since: 'nope' } }],
    ['bad archivedAt', { archivedAt: 'nope' }],
    ['dup subtask ids', { subtasks: [{ id: 's', title: 'a', completed: false }, { id: 's', title: 'b', completed: true }] }],
    ['empty subtask title', { subtasks: [{ id: 's', title: ' ', completed: false }] }],
    ['dup comment ids', { comments: [
      { id: 'c', body: 'a', createdAt: FIXED_NOW, updatedAt: FIXED_NOW },
      { id: 'c', body: 'b', createdAt: FIXED_NOW, updatedAt: FIXED_NOW },
    ] }],
  ])('rejects a task with %s', (_name, patch) => {
    expect(isTask({ ...task(), ...patch })).toBe(false);
  });
  it('rejects a v2 style task with tags', () => {
    const { labelIds: _ignored, ...rest } = task();
    expect(isTask({ ...rest, tags: [] })).toBe(false);
  });
  it('validates comments', () => {
    expect(isComment({ id: 'c', body: '', createdAt: FIXED_NOW, updatedAt: FIXED_NOW })).toBe(false);
    expect(isComment({ id: 'c', body: 'x'.repeat(2001), createdAt: FIXED_NOW, updatedAt: FIXED_NOW })).toBe(false);
    expect(isComment({ id: 'c', body: 'ok', createdAt: 'no', updatedAt: FIXED_NOW })).toBe(false);
  });
});

describe('v3 guards: templates', () => {
  const base = { id: 'tp', name: 'N', title: 'T', description: '', priority: 'low', labelIds: [], subtasks: [] };
  it('accepts a valid template and rejects broken ones', () => {
    expect(isCardTemplate(base)).toBe(true);
    expect(isCardTemplate({ ...base, name: '' })).toBe(false);
    expect(isCardTemplate({ ...base, priority: 'x' })).toBe(false);
    expect(isCardTemplate({ ...base, subtasks: [1] })).toBe(false);
  });
  it('rejects templates pointing at unknown labels or duplicate ids', () => {
    expect(isBoard(board({ templates: [{ ...base, priority: 'low', labelIds: ['ghost'] }] }))).toBe(false);
    const tpl = { ...base, priority: 'low' as const };
    expect(isBoard(board({ templates: [tpl, tpl] }))).toBe(false);
  });
});

describe('v3 guards: events', () => {
  const meta = { id: 'e1', boardId: 'b', at: FIXED_NOW, origin: 'user' };
  it.each([
    { type: 'board.created' },
    { type: 'board.renamed', from: 'a', to: 'b' },
    { type: 'column.added', columnId: 'c', title: 'T' },
    { type: 'column.renamed', columnId: 'c', from: 'a', to: 'b' },
    { type: 'column.doneChanged', from: 'a', to: 'b' },
    { type: 'task.created', taskId: 't', columnId: 'c', title: 'T' },
    { type: 'task.moved', taskId: 't', from: 'a', to: 'b' },
    { type: 'task.updated', taskId: 't', fields: ['title'] },
    { type: 'task.blocked', taskId: 't', reason: 'r' },
    { type: 'task.unblocked', taskId: 't' },
    { type: 'task.archived', taskId: 't', columnId: 'c' },
    { type: 'task.commentEdited', taskId: 't', commentId: 'c' },
  ])('accepts %j', (payload) => {
    expect(isBoardEvent({ ...meta, ...payload })).toBe(true);
  });
  it.each([
    { type: 'nope' },
    { type: 'task.moved', taskId: 't', from: 'a' },
    { type: 'task.updated', taskId: 't', fields: 'title' },
    { type: 'board.renamed', from: 1, to: 2 },
    { type: 'task.created', taskId: 't', columnId: 'c' },
  ])('rejects %j', (payload) => {
    expect(isBoardEvent({ ...meta, ...payload })).toBe(false);
  });
  it('rejects bad envelope fields', () => {
    expect(isBoardEvent({ ...meta, type: 'board.created', origin: 'robot' })).toBe(false);
    expect(isBoardEvent({ ...meta, type: 'board.created', at: 'nope' })).toBe(false);
    expect(isBoardEvent({ ...meta, type: 'board.created', id: '' })).toBe(false);
    expect(isBoardEvent({ ...meta, type: 'board.created', boardId: 1 })).toBe(false);
  });
});

describe('v3 sanitizers', () => {
  it('strips unknown properties from workspaces', () => {
    const dirty = {
      ...board({ tasks: [task({ comments: [{ id: 'c', body: 'x', createdAt: FIXED_NOW, updatedAt: FIXED_NOW }] })] }),
      extra: 1,
    };
    const clean = sanitizeWorkspace({ boards: [dirty], activeBoardId: 'board-test' });
    expect(Object.keys(clean.boards[0] ?? {}).sort()).toEqual(
      ['archivedAt', 'columns', 'createdAt', 'id', 'labels', 'name', 'rev', 'tasks', 'templates', 'updatedAt'],
    );
    expect(clean.boards[0]).toEqual(board({ tasks: [task({ comments: [{ id: 'c', body: 'x', createdAt: FIXED_NOW, updatedAt: FIXED_NOW }] })] }));
  });
  it('strips unknown properties from events', () => {
    const dirty = { id: 'e', boardId: 'b', at: FIXED_NOW, origin: 'user', type: 'task.moved', taskId: 't', from: 'a', to: 'b', junk: 1 };
    const clean = sanitizeEvent(dirty as unknown as BoardEvent);
    expect(clean).toEqual({ id: 'e', boardId: 'b', at: FIXED_NOW, origin: 'user', type: 'task.moved', taskId: 't', from: 'a', to: 'b' });
  });
});
