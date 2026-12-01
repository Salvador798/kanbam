import { describe, expect, it } from 'vitest';
import {
  describeEvent,
  groupActivityByDay,
  relativeTime,
} from '../../../../src/stores/selectors/activity.ts';
import type { ActivityLookup } from '../../../../src/stores/selectors/activity.ts';
import type { BoardEvent } from '../../../../src/domain/events.ts';

const titles: Record<string, string> = { todo: 'Por hacer', doing: 'En progreso', done: 'Completado' };
const lookup: ActivityLookup = { columnTitle: (id) => titles[id] };

let seq = 0;
function ev(body: Record<string, unknown>, extra: Partial<Pick<BoardEvent, 'at' | 'origin'>> = {}): BoardEvent {
  seq += 1;
  return { id: `e${seq}`, boardId: 'b', at: '2026-11-30T10:00:00.000Z', origin: 'user', ...extra, ...body } as BoardEvent;
}

describe('describeEvent', () => {
  it.each([
    [{ type: 'board.created' }, 'Tablero creado'],
    [{ type: 'board.archived' }, 'Tablero archivado'],
    [{ type: 'board.restored' }, 'Tablero restaurado'],
    [{ type: 'board.deleted' }, 'Tablero eliminado'],
    [{ type: 'board.renamed', from: 'A', to: 'B' }, 'Tablero renombrado de «A» a «B»'],
    [{ type: 'column.added', columnId: 'qa', title: 'QA' }, 'Columna «QA» añadida'],
    [{ type: 'column.removed', columnId: 'qa', title: 'QA' }, 'Columna «QA» eliminada'],
    [{ type: 'column.renamed', columnId: 'todo', from: 'X', to: 'Y' }, 'Columna renombrada de «X» a «Y»'],
    [
      { type: 'column.doneChanged', from: 'done', to: 'doing' },
      'Columna de completado cambiada de «Completado» a «En progreso»',
    ],
    [{ type: 'task.created', taskId: 't', columnId: 'todo', title: 'T' }, 'Creada en Por hacer'],
    [{ type: 'task.deleted', taskId: 't', columnId: 'todo', title: 'T' }, 'Eliminada'],
    [{ type: 'task.moved', taskId: 't', from: 'doing', to: 'done' }, 'Movida de En progreso a Completado'],
    [{ type: 'task.updated', taskId: 't', fields: ['title', 'labelIds'] }, 'Editada: título, etiquetas'],
    [{ type: 'task.updated', taskId: 't', fields: ['zzz'] }, 'Editada: zzz'],
    [{ type: 'task.blocked', taskId: 't', reason: 'falta API' }, 'Bloqueada: «falta API»'],
    [{ type: 'task.unblocked', taskId: 't' }, 'Desbloqueada'],
    [{ type: 'task.archived', taskId: 't', columnId: 'todo' }, 'Archivada'],
    [{ type: 'task.restored', taskId: 't', columnId: 'todo' }, 'Restaurada'],
    [{ type: 'task.commented', taskId: 't', commentId: 'c' }, 'Comentario añadido'],
    [{ type: 'task.commentEdited', taskId: 't', commentId: 'c' }, 'Comentario editado'],
    [{ type: 'task.commentDeleted', taskId: 't', commentId: 'c' }, 'Comentario eliminado'],
  ])('describes %j', (body, expected) => {
    expect(describeEvent(ev(body), lookup)).toBe(expected);
  });

  it('falls back for deleted columns', () => {
    expect(describeEvent(ev({ type: 'task.moved', taskId: 't', from: 'gone', to: 'done' }), lookup)).toBe(
      'Movida de una columna eliminada a Completado',
    );
    expect(describeEvent(ev({ type: 'task.created', taskId: 't', columnId: 'gone', title: 'x' }), lookup)).toBe(
      'Creada en una columna eliminada',
    );
  });

  it('suffixes origins', () => {
    const body = { type: 'task.archived', taskId: 't', columnId: 'todo' };
    expect(describeEvent(ev(body, { origin: 'undo' }), lookup)).toBe('Archivada (deshecho)');
    expect(describeEvent(ev(body, { origin: 'redo' }), lookup)).toBe('Archivada (rehecho)');
    expect(describeEvent(ev(body, { origin: 'migration' }), lookup)).toBe('Importada al migrar datos');
    expect(describeEvent(ev(body, { origin: 'import' }), lookup)).toBe('Archivada (importado)');
  });
});

describe('groupActivityByDay', () => {
  const reference = new Date(2026, 10, 30, 15, 0, 0);
  const at = (y: number, m: number, d: number, h: number): string => new Date(y, m, d, h).toISOString();

  it('groups newest first with Hoy, Ayer and dd/mm/aaaa labels', () => {
    const a = ev({ type: 'board.created' }, { at: at(2026, 10, 30, 9) });
    const b = ev({ type: 'board.created' }, { at: at(2026, 10, 30, 14) });
    const c = ev({ type: 'board.created' }, { at: at(2026, 10, 29, 23) });
    const d = ev({ type: 'board.created' }, { at: at(2026, 9, 5, 8) });
    const groups = groupActivityByDay([a, d, c, b], reference);
    expect(groups.map((g) => g.label)).toEqual(['Hoy', 'Ayer', '05/10/2026']);
    expect(groups[0]?.items).toEqual([b, a]);
    expect(groups[1]?.items).toEqual([c]);
    expect(groups[2]?.items).toEqual([d]);
  });

  it('returns no groups for no events', () => {
    expect(groupActivityByDay([], reference)).toEqual([]);
  });
});

describe('relativeTime', () => {
  const now = new Date(2026, 10, 30, 12, 0, 0);
  const ago = (ms: number): string => new Date(now.getTime() - ms).toISOString();
  it.each([
    [10_000, 'hace un momento'],
    [5 * 60_000, 'hace 5 min'],
    [3 * 3_600_000, 'hace 3 h'],
    [2 * 86_400_000, 'hace 2 d'],
    [30 * 86_400_000, '31/10/2026'],
  ])('%i ms ago -> %s', (ms, expected) => {
    expect(relativeTime(ago(ms), now)).toBe(expected);
  });

  it('handles future and invalid timestamps', () => {
    expect(relativeTime(ago(-60_000), now)).toBe('hace un momento');
    expect(relativeTime('nope', now)).toBe('');
  });
});
