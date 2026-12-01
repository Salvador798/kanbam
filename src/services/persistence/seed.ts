// v3 demo workspace, built as literals (no dependency on domain functions).
import type { BoardEvent } from '../../domain/events.ts';
import type { Board, Column, Ctx, Label, LabelColor, Priority, Task, Workspace } from '../../domain/model.ts';

const MS_PER_DAY = 86_400_000;

interface SeedLabelSpec {
  readonly name: string;
  readonly color: LabelColor;
}

const SEED_LABELS: readonly SeedLabelSpec[] = [
  { name: 'UI', color: 'purple' },
  { name: 'Docs', color: 'blue' },
  { name: 'Feature', color: 'green' },
  { name: 'Bug', color: 'red' },
  { name: 'Testing', color: 'teal' },
  { name: 'Refactor', color: 'gray' },
];

interface SeedTaskSpec {
  readonly title: string;
  readonly description: string;
  readonly columnIndex: number;
  readonly priority: Priority;
  readonly labels: readonly string[];
  readonly dueInDays: number | null;
  readonly subtasks: readonly (readonly [title: string, completed: boolean])[];
  readonly blockedReason?: string;
}

const SEED_TASK_SPECS: readonly SeedTaskSpec[] = [
  {
    title: 'Diseñar el flujo de bienvenida',
    description: 'Definir los pasos que verá una persona al abrir el tablero por primera vez.',
    columnIndex: 0,
    priority: 'medium',
    labels: ['UI', 'Docs'],
    dueInDays: 10,
    subtasks: [],
  },
  {
    title: 'Documentar la arquitectura por capas',
    description: 'Explicar la separación entre dominio, infraestructura y presentación.',
    columnIndex: 0,
    priority: 'low',
    labels: ['Docs'],
    dueInDays: null,
    subtasks: [],
  },
  {
    title: 'Implementar arrastrar y soltar',
    description: 'Permitir mover tarjetas entre columnas con ratón, teclado y pantalla táctil.',
    columnIndex: 1,
    priority: 'high',
    labels: ['Feature', 'UI'],
    dueInDays: 2,
    subtasks: [
      ['Soportar eventos de puntero', true],
      ['Añadir alternativa con teclado', false],
      ['Anunciar el movimiento a lectores de pantalla', false],
    ],
  },
  {
    title: 'Corregir el desbordamiento en columnas largas',
    description: 'Las columnas con muchas tarjetas pierden el desplazamiento vertical.',
    columnIndex: 1,
    priority: 'medium',
    labels: ['Bug'],
    dueInDays: -2,
    subtasks: [],
    blockedReason: 'Pendiente de la decisión de diseño sobre el desplazamiento',
  },
  {
    title: 'Revisar las pruebas del repositorio local',
    description: 'Validar la migración de esquemas y la recuperación ante datos corruptos.',
    columnIndex: 2,
    priority: 'high',
    labels: ['Testing'],
    dueInDays: 7,
    subtasks: [
      ['Cubrir migraciones desde versiones anteriores', true],
      ['Simular cuota de almacenamiento agotada', false],
    ],
  },
  {
    title: 'Configurar el entorno de desarrollo',
    description: 'Dejar listo el proyecto con TypeScript estricto y pruebas automatizadas.',
    columnIndex: 3,
    priority: 'low',
    labels: ['Refactor'],
    dueInDays: -5,
    subtasks: [['Activar el modo estricto', true]],
  },
  {
    title: 'Definir el modelo de dominio del tablero',
    description: 'Modelar columnas, límites WIP, subtareas y fechas límite.',
    columnIndex: 3,
    priority: 'medium',
    labels: ['Feature', 'Docs'],
    dueInDays: 14,
    subtasks: [],
  },
];

const SEED_COLUMN_SPECS: readonly Omit<Column, 'id'>[] = [
  { title: 'Por hacer', wipLimit: null, isDone: false },
  { title: 'En progreso', wipLimit: 3, isDone: false },
  { title: 'En revisión', wipLimit: 2, isDone: false },
  { title: 'Completado', wipLimit: null, isDone: true },
];

function formatDueDate(referenceDate: Date, offsetDays: number): string {
  const utcMidnight = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
  );
  return new Date(utcMidnight + offsetDays * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Demo workspace plus its `task.created` history; ids come from `ctx.newId`, dates from `referenceDate`. */
export function createSeedWorkspace(
  ctx: Ctx,
  referenceDate: Date,
): { readonly workspace: Workspace; readonly events: readonly BoardEvent[] } {
  const boardId = ctx.newId();
  const columns: readonly Column[] = SEED_COLUMN_SPECS.map((spec) => ({ id: ctx.newId(), ...spec }));
  const labels: readonly Label[] = SEED_LABELS.map((spec) => ({ id: ctx.newId(), ...spec }));
  const labelIdByName = new Map(labels.map((label) => [label.name, label.id]));
  const nextOrder = new Map<number, number>();

  const tasks: readonly Task[] = SEED_TASK_SPECS.map((spec) => {
    const column = columns[spec.columnIndex];
    if (column === undefined) {
      throw new Error('seed column index out of range');
    }
    const order = nextOrder.get(spec.columnIndex) ?? 0;
    nextOrder.set(spec.columnIndex, order + 1);
    const id = ctx.newId();
    return {
      id,
      title: spec.title,
      description: spec.description,
      columnId: column.id,
      order,
      priority: spec.priority,
      labelIds: spec.labels.flatMap((name) => labelIdByName.get(name) ?? []),
      dueDate: spec.dueInDays === null ? null : formatDueDate(referenceDate, spec.dueInDays),
      startDate: null,
      estimate: null,
      blocked:
        spec.blockedReason === undefined ? null : { reason: spec.blockedReason, since: ctx.now },
      archivedAt: null,
      subtasks: spec.subtasks.map(([title, completed]) => ({ id: ctx.newId(), title, completed })),
      comments: [],
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
  });

  const board: Board = {
    id: boardId,
    name: 'Mi tablero',
    rev: 0,
    columns,
    labels,
    tasks,
    templates: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    archivedAt: null,
  };

  const events: readonly BoardEvent[] = [
    { id: ctx.newId(), boardId, at: ctx.now, origin: 'user', type: 'board.created' },
    ...tasks.map(
      (task): BoardEvent => ({
        id: ctx.newId(),
        boardId,
        at: ctx.now,
        origin: 'user',
        type: 'task.created',
        taskId: task.id,
        columnId: task.columnId,
        title: task.title,
      }),
    ),
  ];

  return { workspace: { boards: [board], activeBoardId: boardId }, events };
}
