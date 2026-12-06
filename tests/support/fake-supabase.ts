// Minimal in-memory stand-in for the Supabase query builder (only the chains the app uses).
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export interface FakeCall {
  readonly table: string;
  readonly op: 'select' | 'insert' | 'update' | 'delete';
  readonly filters: readonly string[];
}

export interface DbError {
  readonly message: string;
  readonly code?: string;
}

export interface FakeSupabaseOptions {
  /** Plays `auth.uid()` for the rpc functions. */
  readonly userId?: string;
}

export interface FakeSupabase {
  /** Makes an insert performed INSIDE an rpc transaction fail (once) when `match` accepts the row. */
  failInsertInRpc(table: string, error: DbError, match?: (row: Row) => boolean): void;
  readonly client: SupabaseClient;
  readonly tables: Record<string, Row[]>;
  readonly calls: FakeCall[];
  /** Makes the next operation on `table` fail with this error. */
  failNext(table: string, error: { message: string; code?: string }): void;
}

const UNIQUE_KEYS: Record<string, readonly string[]> = {
  kanbam_boards: ['user_id', 'id'],
  kanbam_board_events: ['user_id', 'id'],
};

export function createFakeSupabase(
  initial: Record<string, Row[]> = {},
  options: FakeSupabaseOptions = {},
): FakeSupabase {
  const uid = options.userId ?? 'user-1';
  const tables: Record<string, Row[]> = {
    kanbam_boards: [],
    kanbam_board_events: [],
    ...Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, v.map((r) => ({ ...r }))])),
  };
  const calls: FakeCall[] = [];
  const failures = new Map<string, { message: string; code?: string }>();

  function builder(table: string) {
    let op: FakeCall['op'] = 'select';
    let payload: unknown;
    let selecting = false;
    const filters: Filter[] = [];
    const described: string[] = [];
    const orderBy: { column: string; ascending: boolean }[] = [];

    const execute = (): { data: Row[] | null; error: { message: string; code?: string } | null } => {
      calls.push({ table, op, filters: [...described] });
      const failure = failures.get(table);
      if (failure !== undefined) {
        failures.delete(table);
        return { data: null, error: failure };
      }
      const rows = tables[table] ?? (tables[table] = []);
      const matches = (row: Row): boolean => filters.every((filter) => filter(row));
      if (op === 'insert') {
        const incoming = (Array.isArray(payload) ? payload : [payload]) as Row[];
        const keys = UNIQUE_KEYS[table] ?? [];
        for (const row of incoming) {
          const clash = rows.some((r) => keys.length > 0 && keys.every((k) => r[k] === row[k]));
          if (clash) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
        }
        incoming.forEach((row) => rows.push({ deleted_at: null, position: 0, ...row }));
        return { data: incoming, error: null };
      }
      if (op === 'update') {
        const hit = rows.filter(matches);
        hit.forEach((row) => Object.assign(row, payload as Row));
        return { data: selecting ? hit.map((r) => ({ ...r })) : null, error: null };
      }
      if (op === 'delete') {
        const hit = rows.filter(matches);
        tables[table] = rows.filter((row) => !hit.includes(row));
        if (table === 'kanbam_boards') {
          // FK cascade: events disappear with their board
          const gone = new Set(hit.map((r) => `${String(r.user_id)}/${String(r.id)}`));
          tables.kanbam_board_events = (tables.kanbam_board_events ?? []).filter(
            (e) => !gone.has(`${String(e.user_id)}/${String(e.board_id)}`),
          );
        }
        return { data: selecting ? hit.map((r) => ({ ...r })) : null, error: null };
      }
      const out = rows.filter(matches).map((r) => ({ ...r }));
      out.sort((a, b) => {
        for (const { column, ascending } of orderBy) {
          const left = a[column] as string | number;
          const right = b[column] as string | number;
          const order = left < right ? -1 : left > right ? 1 : 0;
          if (order !== 0) return ascending ? order : -order;
        }
        return 0;
      });
      return { data: out, error: null };
    };

    const api = {
      select() {
        selecting = true;
        return api;
      },
      insert(rows: unknown) {
        op = 'insert';
        payload = rows;
        return api;
      },
      update(values: unknown) {
        op = 'update';
        payload = values;
        return api;
      },
      delete() {
        op = 'delete';
        return api;
      },
      eq(column: string, value: unknown) {
        described.push(`${column}=${String(value)}`);
        filters.push((row) => row[column] === value);
        return api;
      },
      is(column: string, value: unknown) {
        described.push(`${column} is ${String(value)}`);
        filters.push((row) => (row[column] ?? null) === value);
        return api;
      },
      order(column: string, options?: { ascending?: boolean }) {
        orderBy.push({ column, ascending: options?.ascending ?? true });
        return api;
      },
      then(resolve: (value: ReturnType<typeof execute>) => unknown, reject?: (reason: unknown) => unknown) {
        try {
          return Promise.resolve(execute()).then(resolve, reject);
        } catch (cause) {
          return Promise.reject(cause).then(resolve, reject);
        }
      },
    };
    return api;
  }

  // ---- rpc: stateful, transactional (applied on a copy, committed only on success) ----
  const insertFailures: { table: string; error: DbError; match: (row: Row) => boolean }[] = [];

  class Violation extends Error {
    readonly code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  }

  const sizeOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;
  const str = (v: unknown): string => String(v);

  function insertRow(table: string, row: Row): void {
    const failure = insertFailures.findIndex((f) => f.table === table && f.match(row));
    if (failure >= 0) {
      const [hit] = insertFailures.splice(failure, 1);
      throw new Violation(hit?.error.message ?? 'insert failed', hit?.error.code ?? 'XX000');
    }
    const rows = tables[table] ?? (tables[table] = []);
    if (rows.some((r) => r.user_id === row.user_id && r.id === row.id)) {
      throw new Violation('duplicate key value', '23505');
    }
    if (table === 'kanbam_boards') {
      const name = str(row.name);
      if (name.length < 1 || name.length > 80 || sizeOf(row.data) > 2_097_152) {
        throw new Violation('check constraint violated', '23514');
      }
    } else {
      if (sizeOf(row.data) > 16_384 || !['user', 'undo', 'redo', 'migration', 'import'].includes(str(row.origin))) {
        throw new Violation('check constraint violated', '23514');
      }
      const parent = (tables.kanbam_boards ?? []).some((b) => b.user_id === row.user_id && b.id === row.board_id);
      if (!parent) throw new Violation('foreign key violation', '23503');
    }
    rows.push({ deleted_at: null, ...row });
  }

  const insertBoards = (boards: Row[], first: number): void =>
    boards.forEach((b, index) =>
      insertRow('kanbam_boards', {
        user_id: uid, id: b.id, name: b.name, data: b.data, rev: b.rev, archived_at: b.archived_at ?? null,
        position: first + index,
      }),
    );
  const insertEvents = (events: Row[]): void =>
    events.forEach((e) => insertRow('kanbam_board_events', { user_id: uid, ...e }));
  const deleteBoards = (match: (row: Row) => boolean): void => {
    const gone = (tables.kanbam_boards ?? []).filter(match);
    tables.kanbam_boards = (tables.kanbam_boards ?? []).filter((r) => !gone.includes(r));
    const keys = new Set(gone.map((r) => `${str(r.user_id)}/${str(r.id)}`));
    tables.kanbam_board_events = (tables.kanbam_board_events ?? []).filter(
      (e) => !keys.has(`${str(e.user_id)}/${str(e.board_id)}`),
    );
  };
  const mine = (): Row[] => (tables.kanbam_boards ?? []).filter((b) => b.user_id === uid && b.deleted_at === null);
  const nextPosition = (): number => mine().reduce((max, b) => Math.max(max, Number(b.position)), -1) + 1;

  const functions: Record<string, (args: Record<string, unknown>) => unknown> = {
    kanbam_commit(args) {
      const change = args.p_change as { put?: Row[]; delete?: Row[]; events?: Row[] };
      const puts = change.put ?? [];
      const deletes = change.delete ?? [];
      for (const item of [...puts, ...deletes]) {
        if (item.expected === null || item.expected === undefined) continue;
        const board = mine().find((b) => b.id === item.id);
        if (board === undefined || board.rev !== item.expected) throw new Violation('stale write', 'P0409');
      }
      for (const item of puts) {
        if ((item.expected ?? null) === null && (tables.kanbam_boards ?? []).some((b) => b.user_id === uid && b.id === item.id)) {
          throw new Violation('board already exists', 'P0409');
        }
      }
      const deletedIds = deletes.map((d) => d.id);
      deleteBoards((b) => b.user_id === uid && deletedIds.includes(b.id));
      for (const item of puts.filter((p) => (p.expected ?? null) !== null)) {
        const board = (tables.kanbam_boards ?? []).find((b) => b.user_id === uid && b.id === item.id);
        if (board !== undefined) {
          Object.assign(board, { name: item.name, data: item.data, rev: item.rev, archived_at: item.archived_at ?? null });
          if (str(board.name).length > 80 || sizeOf(board.data) > 2_097_152) {
            throw new Violation('check constraint violated', '23514');
          }
        }
      }
      insertBoards(puts.filter((p) => (p.expected ?? null) === null), nextPosition());
      insertEvents((change.events ?? []).filter((e) => !deletedIds.includes(e.board_id)));
      return null;
    },
    kanbam_replace_workspace(args) {
      deleteBoards((b) => b.user_id === uid);
      insertBoards(args.p_boards as Row[], 0);
      insertEvents(args.p_events as Row[]);
      return null;
    },
    kanbam_seed_workspace(args) {
      // single-threaded JS plays the advisory lock: the check and the inserts cannot interleave
      if (mine().length > 0) return false;
      insertBoards(args.p_boards as Row[], 0);
      insertEvents(args.p_events as Row[]);
      return true;
    },
  };

  function rpc(name: string, args: Record<string, unknown> = {}) {
    const run = (): { data: unknown; error: DbError | null } => {
      calls.push({ table: `rpc:${name}`, op: 'insert', filters: [] });
      const failure = failures.get(`rpc:${name}`);
      if (failure !== undefined) {
        failures.delete(`rpc:${name}`);
        return { data: null, error: failure };
      }
      const fn = functions[name];
      if (fn === undefined) return { data: null, error: { message: `unknown function ${name}`, code: '42883' } };
      const snapshot = structuredClone(tables);
      try {
        return { data: fn(args), error: null };
      } catch (cause) {
        for (const key of Object.keys(tables)) delete tables[key];
        Object.assign(tables, snapshot);
        if (cause instanceof Violation) return { data: null, error: { message: cause.message, code: cause.code } };
        throw cause;
      }
    };
    return {
      then(resolve: (value: ReturnType<typeof run>) => unknown, reject?: (reason: unknown) => unknown) {
        try {
          return Promise.resolve(run()).then(resolve, reject);
        } catch (cause) {
          return Promise.reject(cause).then(resolve, reject);
        }
      },
    };
  }

  const client = { from: (table: string) => builder(table), rpc } as unknown as SupabaseClient;
  return {
    failInsertInRpc: (table, error, match = () => true) => {
      insertFailures.push({ table, error, match });
    },
    client,
    tables,
    calls,
    failNext: (table, error) => {
      failures.set(table, error);
    },
  };
}
