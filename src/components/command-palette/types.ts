export type PaletteGroup = 'Acciones' | 'Tableros' | 'Tarjetas' | 'Vistas';

export interface PaletteCommand {
  readonly id: string;
  readonly title: string;
  readonly group: PaletteGroup;
  readonly keywords?: readonly string[];
  readonly hint?: string;
  run(): void;
}

/** Re-read on every open so the palette always reflects the current store. */
export type CommandSource = () => readonly PaletteCommand[];
