import type { BoardEvent } from '../../domain/events.ts';

export interface ActivityLookup {
  /** Resolves a column id to its current title, or `undefined` when the column no longer exists. */
  readonly columnTitle: (columnId: string) => string | undefined;
}

const DELETED_COLUMN = 'una columna eliminada';

const FIELD_LABELS: Readonly<Record<string, string>> = {
  title: 'título',
  description: 'descripción',
  priority: 'prioridad',
  dueDate: 'fecha límite',
  startDate: 'fecha de inicio',
  estimate: 'estimación',
  labelIds: 'etiquetas',
  subtasks: 'subtareas',
};

function column(lookup: ActivityLookup, columnId: string): string {
  return lookup.columnTitle(columnId) ?? DELETED_COLUMN;
}

function quoted(text: string): string {
  return `«${text}»`;
}

function describeBase(event: BoardEvent, lookup: ActivityLookup): string {
  switch (event.type) {
    case 'board.created':
      return 'Tablero creado';
    case 'board.archived':
      return 'Tablero archivado';
    case 'board.restored':
      return 'Tablero restaurado';
    case 'board.deleted':
      return 'Tablero eliminado';
    case 'board.renamed':
      return `Tablero renombrado de ${quoted(event.from)} a ${quoted(event.to)}`;
    case 'column.added':
      return `Columna ${quoted(event.title)} añadida`;
    case 'column.removed':
      return `Columna ${quoted(event.title)} eliminada`;
    case 'column.renamed':
      return `Columna renombrada de ${quoted(event.from)} a ${quoted(event.to)}`;
    case 'column.doneChanged':
      return `Columna de completado cambiada de ${quoted(column(lookup, event.from))} a ${quoted(column(lookup, event.to))}`;
    case 'task.created':
      return `Creada en ${column(lookup, event.columnId)}`;
    case 'task.deleted':
      return 'Eliminada';
    case 'task.moved':
      return `Movida de ${column(lookup, event.from)} a ${column(lookup, event.to)}`;
    case 'task.updated':
      return `Editada: ${event.fields.map((field) => FIELD_LABELS[field] ?? field).join(', ')}`;
    case 'task.blocked':
      return `Bloqueada: ${quoted(event.reason)}`;
    case 'task.unblocked':
      return 'Desbloqueada';
    case 'task.archived':
      return 'Archivada';
    case 'task.restored':
      return 'Restaurada';
    case 'task.commented':
      return 'Comentario añadido';
    case 'task.commentEdited':
      return 'Comentario editado';
    case 'task.commentDeleted':
      return 'Comentario eliminado';
    default: {
      const unreachable: never = event;
      throw new Error(`Unhandled event: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Short Spanish sentence for an event; the origin adds a suffix (undo/redo/import) or replaces it (migration). */
export function describeEvent(event: BoardEvent, lookup: ActivityLookup): string {
  if (event.origin === 'migration') {
    return 'Importada al migrar datos';
  }
  const base = describeBase(event, lookup);
  switch (event.origin) {
    case 'undo':
      return `${base} (deshecho)`;
    case 'redo':
      return `${base} (rehecho)`;
    case 'import':
      return `${base} (importado)`;
    case 'user':
      return base;
    default: {
      const unreachable: never = event.origin;
      throw new Error(`Unhandled origin: ${String(unreachable)}`);
    }
  }
}

export interface ActivityGroup {
  readonly label: string;
  readonly items: readonly BoardEvent[];
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDate(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function dayKey(date: Date): number {
  return Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);
}

function dayLabel(date: Date, reference: Date): string {
  const diff = Math.round(
    (new Date(reference.getFullYear(), reference.getMonth(), reference.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000,
  );
  if (diff === 0) {
    return 'Hoy';
  }
  return diff === 1 ? 'Ayer' : formatDate(date);
}

/** Groups events by local calendar day, newest first. Events with an invalid date go last as "Sin fecha". */
export function groupActivityByDay(
  events: readonly BoardEvent[],
  referenceDate: Date,
): readonly ActivityGroup[] {
  const dated = events.map((event) => ({ event, time: new Date(event.at).getTime() }));
  dated.sort((a, b) => {
    const left = Number.isNaN(a.time) ? -Infinity : a.time;
    const right = Number.isNaN(b.time) ? -Infinity : b.time;
    return right - left;
  });
  const groups: { label: string; key: number; items: BoardEvent[] }[] = [];
  for (const { event, time } of dated) {
    const valid = !Number.isNaN(time);
    const date = new Date(time);
    const key = valid ? dayKey(date) : Number.NaN;
    const last = groups[groups.length - 1];
    if (last !== undefined && Object.is(last.key, key)) {
      last.items.push(event);
    } else {
      groups.push({ label: valid ? dayLabel(date, referenceDate) : 'Sin fecha', key, items: [event] });
    }
  }
  return groups.map(({ label, items }) => ({ label, items }));
}

/** Compact Spanish relative time ("hace 5 min"); older than a week falls back to dd/mm/aaaa. */
export function relativeTime(at: string, now: Date | string): string {
  const then = new Date(at);
  const reference = new Date(now);
  if (Number.isNaN(then.getTime()) || Number.isNaN(reference.getTime())) {
    return '';
  }
  const seconds = (reference.getTime() - then.getTime()) / 1000;
  if (seconds < 45) {
    return 'hace un momento';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `hace ${Math.max(minutes, 1)} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `hace ${hours} h`;
  }
  const days = Math.floor(hours / 24);
  return days < 7 ? `hace ${days} d` : formatDate(then);
}
