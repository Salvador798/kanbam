import { describe, expect, it } from 'vitest';
import { matchPositions, normalize, rankCommands, scoreMatch } from '../../../../src/components/command-palette/search.ts';
import type { PaletteCommand, PaletteGroup } from '../../../../src/components/command-palette/types.ts';

function cmd(id: string, title: string, group: PaletteGroup = 'Acciones', keywords?: string[]): PaletteCommand {
  return { id, title, group, ...(keywords ? { keywords } : {}), run: () => undefined };
}

describe('normalize', () => {
  it('lowercases and strips accents keeping the length', () => {
    expect(normalize('ÁRBOL Canción')).toBe('arbol cancion');
    expect(normalize('Ñandú').length).toBe('Ñandú'.length);
  });
});

describe('scoreMatch', () => {
  it('returns null when the query is not a subsequence', () => {
    expect(scoreMatch('xyz', 'Nueva tarjeta')).toBeNull();
    expect(scoreMatch('ba', 'ab')).toBeNull();
  });
  it('ignores case and accents', () => {
    expect(scoreMatch('tabl', 'Cambiar a Tablero')).not.toBeNull();
    expect(scoreMatch('cancion', 'Canción')).not.toBeNull();
  });
  it('favors prefix over word start over scattered matches', () => {
    const prefix = scoreMatch('nue', 'Nueva tarjeta');
    const wordStart = scoreMatch('nue', 'Una nueva tarjeta');
    const scattered = scoreMatch('nue', 'Anotar un evento');
    expect(prefix).not.toBeNull();
    expect(wordStart).not.toBeNull();
    expect(scattered).not.toBeNull();
    expect(prefix ?? 0).toBeGreaterThan(wordStart ?? 0);
    expect(wordStart ?? 0).toBeGreaterThan(scattered ?? 0);
  });
  it('favors contiguous matches', () => {
    expect((scoreMatch('abc', 'xabcx') ?? 0)).toBeGreaterThan(scoreMatch('abc', 'xaxbxcx') ?? 0);
  });
});

describe('matchPositions', () => {
  it('returns the indices of the matched characters', () => {
    expect(matchPositions('tj', 'Tarjeta')).toEqual([0, 3]);
    expect(matchPositions('zz', 'Tarjeta')).toBeNull();
    expect(matchPositions('', 'Tarjeta')).toEqual([]);
  });
});

describe('rankCommands', () => {
  const commands = [
    cmd('1', 'Nueva tarjeta'),
    cmd('2', 'Ir a Tablero Personal', 'Tableros'),
    cmd('3', 'Revisar informe', 'Tarjetas', ['nuevo']),
    cmd('4', 'Vista urgentes', 'Vistas'),
    cmd('5', 'Crear tablero', 'Acciones'),
  ];

  it('keeps given order grouped by group on empty query', () => {
    expect(rankCommands('', commands).map((r) => r.command.id)).toEqual(['1', '5', '2', '3', '4']);
  });
  it('filters and ranks, matching keywords too', () => {
    const ids = rankCommands('nue', commands).map((r) => r.command.id);
    expect(ids).toEqual(['1', '3']);
  });
  it('is stable for equal scores', () => {
    const same = [cmd('a', 'Tarea uno'), cmd('b', 'Tarea dos'), cmd('c', 'Tarea tres')];
    expect(rankCommands('tarea', same).map((r) => r.command.id)).toEqual(['a', 'b', 'c']);
  });
  it('honours the limit', () => {
    const many = Array.from({ length: 50 }, (_, i) => cmd(String(i), `Tarjeta ${i}`));
    expect(rankCommands('tar', many)).toHaveLength(20);
    expect(rankCommands('tar', many, 5)).toHaveLength(5);
    expect(rankCommands('', many, 7)).toHaveLength(7);
  });
  it('exposes title positions for highlighting', () => {
    const [first] = rankCommands('nt', [cmd('1', 'Nueva tarjeta')]);
    expect(first?.positions).toEqual([0, 6]);
  });
  it('ranks 5k commands under 250 ms', () => {
    const many = Array.from({ length: 5000 }, (_, i) => cmd(String(i), `Tarjeta número ${i} del tablero`));
    const start = performance.now();
    rankCommands('tnum', many);
    expect(performance.now() - start).toBeLessThan(250);
  });
});
