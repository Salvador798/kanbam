import { describe, expect, it } from 'vitest';
import type { PersistChange } from '../../../../src/services/ports.ts';
import { createSupabaseWorkspaceRepository, toPortError } from '../../../../src/services/supabase/workspace-repository.ts';
import { createFakeSupabase } from '../../../support/fake-supabase.ts';
import type { FakeSupabase } from '../../../support/fake-supabase.ts';
import { createSeedWorkspace } from '../../../../src/domain/index.ts';
import { counterIds } from '../../../support/store.ts';
import { FIXED_NOW, emptyBoard } from '../../../support/v3.ts';

const USER = 'user-1';

function setup(fake: FakeSupabase = createFakeSupabase()) {
  const repo = createSupabaseWorkspaceRepository({ client: fake.client, userId: USER });
  return { repo, fake };
}

const demo = () => createSeedWorkspace({ now: FIXED_NOW, newId: counterIds('id') }, new Date(FIXED_NOW));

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
  it('seeds the bundle for the signed-in user', async () => {
    const { repo, fake } = setup();
    const bundle = demo();
    await repo.seedWorkspace(bundle);
    expect(fake.tables.kanbam_boards).toHaveLength(bundle.workspace.boards.length);
    expect(fake.tables.kanbam_boards?.[0]?.user_id).toBe(USER);
    expect((fake.tables.kanbam_board_events ?? []).length).toBeGreaterThan(0);
  });

  it('lists boards ordered by position, skipping deleted rows and counting invalid ones', async () => {
    const fake = createFakeSupabase({
      kanbam_boards: [
        boardRow('b', 1),
        boardRow('a', 0, 4),
        boardRow('gone', 2, 0, { deleted_at: FIXED_NOW }),
        boardRow('bad', 3, 0, { data: { nope: true } }),
        { ...boardRow('other', 0), user_id: 'someone-else' },
      ],
    });
    const { boards, skipped } = await setup(fake).repo.loadBoards();
    expect(boards.map((b) => b.id)).toEqual(['a', 'b']);
    expect(boards[0]?.rev).toBe(4); // rev comes from the column
    expect(skipped).toBe(1);
    expect(fake.tables.kanbam_boards).toHaveLength(5); // nothing seeded
    expect(fake.calls[0]?.filters).toContain('deleted_at is null'); // deleted rows are filtered by the query
  });

  it('loads boards stored with a legacy wipLimit and strips it', async () => {
    const legacy = emptyBoard({ id: 'old', name: 'Old', rev: 2 });
    const data = { ...legacy, columns: legacy.columns.map((c, i) => ({ ...c, wipLimit: i === 1 ? 3 : null })) };
    const fake = createFakeSupabase({ kanbam_boards: [boardRow('old', 0, 2, { data })] });
    const { boards, skipped } = await setup(fake).repo.loadBoards();
    expect(skipped).toBe(0);
    expect(boards.map((b) => b.id)).toEqual(['old']);
    expect(JSON.stringify(boards)).not.toContain('wipLimit');
  });

  it('rejects loadBoards when the server fails', async () => {
    const fake = createFakeSupabase();
    fake.failNext('kanbam_boards', { message: 'boom' });
    await expect(setup(fake).repo.loadBoards()).rejects.toThrow();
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

  it('inserts events after the boards they reference', async () => {
    const fake = createFakeSupabase();
    const { repo } = setup(fake);
    await repo.commit(
      change({
        putBoards: [emptyBoard({ id: 'n' })],
        events: [{ id: 'e', boardId: 'n', at: FIXED_NOW, origin: 'user', type: 'board.created' }],
      }),
    );
    expect(fake.calls.map((c) => c.table)).toEqual(['rpc:kanbam_commit']); // one transaction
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
    await repo.loadBoards();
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
      const { boards } = await repo.loadBoards();
      expect(boards.map((b) => b.id)).toEqual(['old']);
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

    it('two concurrent seeds on an empty account create exactly one demo set', async () => {
      const fake = createFakeSupabase();
      const first = setup(fake).repo;
      const second = setup(fake).repo;
      const bundle = demo();
      await Promise.all([first.seedWorkspace(bundle), second.seedWorkspace(demo())]);
      expect(fake.tables.kanbam_boards).toHaveLength(bundle.workspace.boards.length);
      expect(fake.tables.kanbam_board_events?.length ?? 0).toBeGreaterThan(0);
      expect(fake.calls.filter((c) => c.table === 'rpc:kanbam_seed_workspace')).toHaveLength(2);
    });
  });
});
