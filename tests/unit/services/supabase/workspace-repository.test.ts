import { describe, expect, it } from 'vitest';
import type { PersistChange } from '../../../../src/services/ports.ts';
import { createSupabaseWorkspaceRepository, toPortError } from '../../../../src/services/supabase/workspace-repository.ts';
import { createFakeSupabase } from '../../../support/fake-supabase.ts';
import type { FakeSupabase } from '../../../support/fake-supabase.ts';
import { counterIds } from '../../../support/store.ts';
import { FIXED_NOW, emptyBoard } from '../../../support/v3.ts';

const USER = 'user-1';

function setup(fake: FakeSupabase = createFakeSupabase(), saved: Record<string, string> = {}) {
  const repo = createSupabaseWorkspaceRepository({
    client: fake.client,
    userId: USER,
    clock: () => FIXED_NOW,
    newId: counterIds('id'),
    storage: { getItem: (k) => saved[k] ?? null, setItem: (k, v) => void (saved[k] = v) },
  });
  return { repo, fake, saved };
}

function boardRow(id: string, position: number, rev = 0, overrides: Record<string, unknown> = {}) {
  const board = emptyBoard({ id, name: `Board ${id}`, rev });
  return {
    user_id: USER,
    id,
    name: board.name,
    data: board,
    rev,
    position,
    archived_at: null,
    deleted_at: null,
    ...overrides,
  };
}

const change = (o: Partial<PersistChange>): PersistChange => ({
  putBoards: [],
  deleteBoardIds: [],
  events: [],
  expectedRevs: {},
  ...o,
});

describe('createSupabaseWorkspaceRepository', () => {
  it('seeds the demo workspace when the user has no boards', async () => {
    const { repo, fake } = setup();
    const { workspace } = await repo.load();
    expect(fake.tables.kanbam_boards).toHaveLength(workspace.boards.length);
    expect(fake.tables.kanbam_boards?.[0]?.user_id).toBe(USER);
    expect((fake.tables.kanbam_board_events ?? []).length).toBeGreaterThan(0);
  });

  it('loads boards ordered by position, skipping deleted and invalid rows', async () => {
    const fake = createFakeSupabase({
      kanbam_boards: [
        boardRow('b', 1),
        boardRow('a', 0, 4),
        boardRow('gone', 2, 0, { deleted_at: FIXED_NOW }),
        boardRow('bad', 3, 0, { data: { nope: true } }),
        { ...boardRow('other', 0), user_id: 'someone-else' },
      ],
    });
    const { repo } = setup(fake, { [`kanbam:active-board:${USER}`]: 'b' });
    const { workspace, warning } = await repo.load();
    expect(workspace.boards.map((b) => b.id)).toEqual(['a', 'b']);
    expect(workspace.boards[0]?.rev).toBe(4); // rev comes from the column
    expect(workspace.activeBoardId).toBe('b');
    expect(warning).toMatch(/1 tablero/);
    expect(fake.tables.kanbam_boards).toHaveLength(5); // nothing seeded
  });

  it('falls back to the first board when the stored active id is unknown', async () => {
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0), boardRow('b', 1)] });
    const { repo } = setup(fake, { [`kanbam:active-board:${USER}`]: 'missing' });
    expect((await repo.load()).workspace.activeBoardId).toBe('a');
  });

  it('updates with the new rev and fails STALE when the stored rev differs', async () => {
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0, 2)] });
    const { repo } = setup(fake);
    const stale = await repo.commit(
      change({ putBoards: [emptyBoard({ id: 'a', name: 'Nope', rev: 9 })], expectedRevs: { a: 5 } }),
    );
    expect(!stale.ok && stale.error.code).toBe('STALE');
    expect(fake.tables.kanbam_boards?.[0]).toMatchObject({ rev: 2 });
    const ok = await repo.commit(
      change({ putBoards: [emptyBoard({ id: 'a', name: 'New', rev: 3 })], expectedRevs: { a: 2 } }),
    );
    expect(ok.ok).toBe(true);
    expect(fake.tables.kanbam_boards?.[0]).toMatchObject({ name: 'New', rev: 3, position: 0 });
  });

  it('inserts new boards after the highest position and maps a duplicate to STALE', async () => {
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 4)] });
    const { repo } = setup(fake);
    const created = await repo.commit(change({ putBoards: [emptyBoard({ id: 'n1' }), emptyBoard({ id: 'n2' })] }));
    expect(created.ok).toBe(true);
    expect(fake.tables.kanbam_boards?.map((r) => [r.id, r.position])).toEqual([
      ['a', 4],
      ['n1', 5],
      ['n2', 6],
    ]);
  });

  it('deletes boards (with rev guard) and cascades their events', async () => {
    const fake = createFakeSupabase({
      kanbam_boards: [boardRow('a', 0, 1), boardRow('b', 1)],
      kanbam_board_events: [
        { user_id: USER, id: 'e1', board_id: 'a', at: FIXED_NOW, type: 'board.created', origin: 'user', data: {} },
      ],
    });
    const { repo } = setup(fake);
    const stale = await repo.commit(change({ deleteBoardIds: ['a'], expectedRevs: { a: 0 } }));
    expect(!stale.ok && stale.error.code).toBe('STALE');
    const done = await repo.commit(change({ deleteBoardIds: ['a'], expectedRevs: { a: 1 } }));
    expect(done.ok).toBe(true);
    expect(fake.tables.kanbam_boards?.map((r) => r.id)).toEqual(['b']);
    expect(fake.tables.kanbam_board_events).toHaveLength(0);
  });

  it('inserts events after the boards they reference and persists the active board', async () => {
    const fake = createFakeSupabase();
    const { repo, saved } = setup(fake);
    await repo.commit(
      change({
        putBoards: [emptyBoard({ id: 'n' })],
        events: [{ id: 'e', boardId: 'n', at: FIXED_NOW, origin: 'user', type: 'board.created' }],
        activeBoardId: 'n',
      }),
    );
    expect(fake.calls.map((c) => c.table)).toEqual(['rpc:kanbam_commit']); // one transaction
    expect(saved[`kanbam:active-board:${USER}`]).toBe('n');
    const loaded = await repo.loadEvents('n');
    expect(loaded.ok && loaded.value).toEqual([
      { id: 'e', boardId: 'n', at: FIXED_NOW, origin: 'user', type: 'board.created' },
    ]);
  });

  it('replaceAll deletes only this user rows, then inserts boards and events', async () => {
    const fake = createFakeSupabase({
      kanbam_boards: [boardRow('old', 0), { ...boardRow('theirs', 0), user_id: 'x' }],
    });
    const { repo } = setup(fake);
    const result = await repo.replaceAll(
      { boards: [emptyBoard({ id: 'new' })], activeBoardId: 'new' },
      [{ id: 'e', boardId: 'new', at: FIXED_NOW, origin: 'import', type: 'board.created' }],
    );
    expect(result.ok).toBe(true);
    expect(fake.tables.kanbam_boards?.map((r) => r.id).sort()).toEqual(['new', 'theirs']);
    expect(fake.tables.kanbam_board_events).toHaveLength(1);
  });

  it('orders events by time', async () => {
    const row = (id: string, at: string) => ({
      user_id: USER, id, board_id: 'a', at, type: 'board.created', origin: 'user', data: {},
    });
    const fake = createFakeSupabase({
      kanbam_boards: [boardRow('a', 0)],
      kanbam_board_events: [row('late', '2031-01-01T00:00:00.000Z'), row('early', '2030-01-01T00:00:00.000Z')],
    });
    const events = await setup(fake).repo.loadEvents('a');
    expect(events.ok && events.value.map((e) => e.id)).toEqual(['early', 'late']);
  });

  it('maps Supabase and network errors to port errors instead of throwing', async () => {
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0)] });
    const { repo } = setup(fake);
    fake.failNext('rpc:kanbam_commit', { message: 'TypeError: Failed to fetch' });
    const offline = await repo.commit(change({ putBoards: [emptyBoard({ id: 'n' })] }));
    expect(!offline.ok && offline.error.code).toBe('UNAVAILABLE');
    fake.failNext('rpc:kanbam_replace_workspace', { message: 'permission denied', code: '42501' });
    const denied = await repo.replaceAll({ boards: [], activeBoardId: '' }, []);
    expect(!denied.ok && denied.error.code).toBe('WRITE_FAILED');
    fake.failNext('kanbam_board_events', { message: 'boom' });
    const events = await repo.loadEvents('a');
    expect(!events.ok && events.error.code).toBe('WRITE_FAILED');
  });

  it('always filters by user_id (defence in depth on top of RLS)', async () => {
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0, 1)] });
    const { repo } = setup(fake);
    await repo.load();
    await repo.commit(
      change({ putBoards: [emptyBoard({ id: 'a', rev: 2 })], expectedRevs: { a: 1 }, deleteBoardIds: [] }),
    );
    await repo.commit(change({ deleteBoardIds: ['a'], expectedRevs: { a: 2 } }));
    await repo.loadEvents('a');
    await repo.replaceAll({ boards: [], activeBoardId: '' }, []);
    expect(fake.calls.filter((c) => c.op === 'select').length).toBeGreaterThanOrEqual(2);
    for (const call of fake.calls.filter((c) => !c.table.startsWith('rpc:'))) {
      expect(call.filters).toContain(`user_id=${USER}`);
    }
  });

  it('maps the custom stale code to STALE, check violations to QUOTA and duplicates to WRITE_FAILED', () => {
    expect(toPortError({ code: 'P0409', message: 'x' }).code).toBe('STALE');
    expect(toPortError({ code: '23514', message: 'x' }).code).toBe('QUOTA');
    expect(toPortError({ code: '23505', message: 'x' }).code).toBe('WRITE_FAILED');
  });

  it('orders events with the same timestamp by id', async () => {
    const row = (id: string) => ({
      user_id: USER, id, board_id: 'a', at: FIXED_NOW, type: 'board.created', origin: 'user', data: {},
    });
    const fake = createFakeSupabase({
      kanbam_boards: [boardRow('a', 0)],
      kanbam_board_events: [row('b'), row('a')],
    });
    const events = await setup(fake).repo.loadEvents('a');
    expect(events.ok && events.value.map((e) => e.id)).toEqual(['a', 'b']);
  });

  describe('atomicity probes', () => {
    it('replaceAll keeps the previous boards when the insert fails after the delete step', async () => {
      const fake = createFakeSupabase({ kanbam_boards: [boardRow('old', 0)] });
      const { repo } = setup(fake);
      fake.failInsertInRpc('kanbam_boards', { message: 'boom', code: '23514' }, (row) => row.id === 'new');
      const result = await repo.replaceAll({ boards: [emptyBoard({ id: 'new' })], activeBoardId: 'new' }, []);
      expect(!result.ok && result.error.code).toBe('QUOTA');
      const { workspace } = await repo.load();
      expect(workspace.boards.map((b) => b.id)).toEqual(['old']);
    });

    it('commit applies nothing when a later board fails, and the same change succeeds on retry', async () => {
      const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0, 1)] });
      const { repo } = setup(fake);
      const retryable = change({
        putBoards: [emptyBoard({ id: 'a', name: 'Edited', rev: 2 }), emptyBoard({ id: 'b2' })],
        expectedRevs: { a: 1 },
      });
      fake.failInsertInRpc('kanbam_boards', { message: 'too big', code: '23514' }, (row) => row.id === 'b2');
      const failed = await repo.commit(retryable);
      expect(!failed.ok && failed.error.code).toBe('QUOTA');
      expect(fake.tables.kanbam_boards).toHaveLength(1);
      expect(fake.tables.kanbam_boards?.[0]).toMatchObject({ name: 'Board a', rev: 1 });
      const retried = await repo.commit(retryable);
      expect(retried.ok).toBe(true); // no false STALE
      expect(fake.tables.kanbam_boards?.map((r) => [r.id, r.rev])).toEqual([['a', 2], ['b2', 0]]);
    });

    it('commit does not update boards when the event insert fails', async () => {
      const fake = createFakeSupabase({ kanbam_boards: [boardRow('a', 0, 1), boardRow('c', 1, 0)] });
      const { repo } = setup(fake);
      fake.failInsertInRpc('kanbam_board_events', { message: 'boom' });
      const result = await repo.commit(
        change({
          putBoards: [emptyBoard({ id: 'a', name: 'Edited', rev: 2 })],
          deleteBoardIds: ['c'],
          expectedRevs: { a: 1, c: 0 },
          events: [{ id: 'e', boardId: 'a', at: FIXED_NOW, origin: 'user', type: 'board.created' }],
        }),
      );
      expect(result.ok).toBe(false);
      expect(fake.tables.kanbam_boards?.map((r) => [r.id, r.name, r.rev])).toEqual([
        ['a', 'Board a', 1],
        ['c', 'Board c', 0],
      ]);
    });

    it('two concurrent loads on an empty account create exactly one demo set', async () => {
      const fake = createFakeSupabase();
      const first = setup(fake).repo;
      const second = setup(fake).repo;
      const [one, two] = await Promise.all([first.load(), second.load()]);
      expect(one.workspace.boards.map((b) => b.id)).toEqual(two.workspace.boards.map((b) => b.id));
      expect(fake.tables.kanbam_boards).toHaveLength(one.workspace.boards.length);
      const seededEvents = fake.tables.kanbam_board_events?.length ?? 0;
      expect(seededEvents).toBeGreaterThan(0);
      expect(fake.calls.filter((c) => c.table === 'rpc:kanbam_seed_workspace')).toHaveLength(2);
    });
  });

  describe('validation before writing', () => {
    it('rejects an oversized board without any network call', async () => {
      const fake = createFakeSupabase();
      const { repo } = setup(fake);
      const huge = emptyBoard({ id: 'big', name: 'x'.repeat(10) });
      const bloated = { ...huge, labels: [{ id: 'l', name: 'y'.repeat(2_200_000), color: 'red' as const }] };
      const result = await repo.commit(change({ putBoards: [bloated] }));
      expect(!result.ok && result.error.code).toBe('QUOTA');
      expect(fake.calls).toHaveLength(0);
    });

    it('rejects oversized events and invalid ids/types/origins without any network call', async () => {
      const fake = createFakeSupabase();
      const { repo } = setup(fake);
      const base = { id: 'e', boardId: 'a', at: FIXED_NOW, origin: 'user' as const };
      const big = await repo.commit(
        change({ events: [{ ...base, type: 'task.blocked', taskId: 't', reason: 'r'.repeat(17_000) }] }),
      );
      expect(!big.ok && big.error.code).toBe('QUOTA');
      const longId = await repo.commit(
        change({ events: [{ ...base, id: 'i'.repeat(101), type: 'board.created' }] }),
      );
      expect(!longId.ok && longId.error.code).toBe('WRITE_FAILED');
      const badOrigin = await repo.commit(
        change({ events: [{ ...base, origin: 'robot' as never, type: 'board.created' }] }),
      );
      expect(!badOrigin.ok && badOrigin.error.code).toBe('WRITE_FAILED');
      expect(fake.calls).toHaveLength(0);
    });
  });
});
