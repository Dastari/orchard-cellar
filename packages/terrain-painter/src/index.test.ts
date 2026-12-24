import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { run, input, type GoldenSquare } from './cliffs/golden.mjs';
import { fnv, wallSquare, type WallSquareInput } from './cliffs/square.mjs';
import { packSquare, paintWallSquare, WALL_KINDS, wallSquareKey, type PackedSquare } from './index.js';

const golden = JSON.parse(readFileSync(new URL('./cliffs/data/golden.json', import.meta.url), 'utf8')) as readonly GoldenSquare[];
const at = (sheet: { readonly data: Uint8ClampedArray }, x: number, y: number): readonly number[] =>
  [...sheet.data.subarray((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)];

/** A hill two steps high, in the middle of flat land. */
const hill = (raise: (x: number, y: number) => number = () => 0): Omit<WallSquareInput, 'x0' | 'y0'> => ({
  level: (x, y) => (x > 4 && x < 13 && y > 4 && y < 13 ? 1 : 0) + (x > 7 && x < 11 && y > 6 && y < 10 ? 1 : 0) + raise(x, y),
  kind: () => 'layers',
});

describe('wall painter', () => {
  it.each(golden.map(square => [square.name, square] as const))('paints %s to the pixel as before', (_name, square) => {
    expect(run([square])).toEqual([{ key: square.key, hash: square.hash }]);
  });

  it('uses no function that browsers round in their own way', () => {
    const seen = new Set<string>(), open = [new URL('./cliffs/square.mjs', import.meta.url).href];
    while (open.length > 0) {
      const file = open.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const text = readFileSync(new URL(file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), file).toBeNull();
      for (const [, next] of text.matchAll(/from '([^']+)'/g)) open.push(new URL(next!, file).href);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('names a square by all that it reads', () => {
    const square = { x0: 0, y0: 0, ...hill() };
    const name = wallSquareKey(square);
    expect(name).toMatch(/^[0-9a-f]{16}$/);
    expect(wallSquareKey({ x0: 0, y0: 0, ...hill() })).toBe(name);
    expect(wallSquareKey({ ...square, kind: () => 'crag' })).not.toBe(name);
    expect(wallSquareKey({ ...square, stairs: [{ level: 1, x: 6, y: 13 }] })).not.toBe(name);
    expect(wallSquareKey({ ...square, ...hill((x, y) => (x === 6 && y === 6 ? 1 : 0)) })).not.toBe(name);
  });

  it('leaves squares alone that lie away from a painted tile', () => {
    const near = { x0: 0, y0: 0 }, changed = hill((x, y) => (x === 40 && y === 6 ? 1 : 0));
    expect(wallSquareKey({ ...near, ...changed })).toBe(wallSquareKey({ ...near, ...hill() }));
  });

  it('paints nothing on flat land', () => {
    expect(wallSquareKey({ x0: 0, y0: 0, level: () => 3, kind: () => 'layers' })).toBeNull();
    expect(paintWallSquare({ x0: 0, y0: 0, level: () => 3, kind: () => 'layers' })).toBeNull();
  });

  it('knows its rocks by name', () => {
    expect(WALL_KINDS).toEqual(expect.arrayContaining(['layers', 'crag', 'forest', 'mountain', 'desert', 'basalt', 'sea', 'cave']));
  });
});

describe('packed picture', () => {
  const square = input(golden.find(entry => entry.name === 'green hill with stairs')!);
  const painted = wallSquare(square), packed = packSquare(painted.cells, painted.data);
  const covered = (sheet: PackedSquare): number => sheet.pieces.reduce((sum, piece) => sum + piece.w * piece.h, 0);

  it('holds every tile of the painter once, at its place and to the pixel', () => {
    expect(covered(packed)).toBe(painted.cells.length);
    const group = (piece: { layer: string; level: number; foot?: number | undefined }): string => `${piece.layer}/${piece.level}/${piece.foot ?? ''}`;
    for (const cell of painted.cells) {
      const piece = packed.pieces.find(entry => group(entry) === group(cell)
        && cell.x >= entry.x && cell.x < entry.x + entry.w && cell.y >= entry.y && cell.y < entry.y + entry.h)!;
      const sheetX = (piece.sheetX + cell.x - piece.x) * 32, sheetY = (piece.sheetY + cell.y - piece.y) * 32;
      for (const [dx, dy] of [[0, 0], [31, 0], [13, 17], [31, 31]] as const) {
        expect(at(packed, sheetX + dx, sheetY + dy)).toEqual(at(painted, cell.at % 16 * 32 + dx, Math.floor(cell.at / 16) * 32 + dy));
      }
    }
  });

  it('never lets two pieces share a place in the picture', () => {
    const taken = new Set<string>();
    for (const piece of packed.pieces) for (let y = 0; y < piece.h; y++) for (let x = 0; x < piece.w; x++) {
      const tile = `${piece.sheetX + x},${piece.sheetY + y}`;
      expect(taken.has(tile), tile).toBe(false);
      taken.add(tile);
    }
  });

  it('needs far fewer pieces, and keeps walls and rows of stairs apart', () => {
    expect(packed.pieces.length).toBeLessThan(painted.cells.length * 0.7);
    for (const piece of packed.pieces) {
      if (piece.layer === 'face') expect([piece.w, piece.h]).toEqual([1, 1]);
      if (piece.layer === 'stair') expect(piece.h).toBe(1);
    }
  });

  it('calls a piece solid only when each of its pixels is', () => {
    expect(packed.pieces.some(piece => piece.solid)).toBe(true);
    expect(packed.pieces.some(piece => !piece.solid)).toBe(true);
    for (const piece of packed.pieces) {
      let least = 255;
      for (let y = 0; y < piece.h * 32; y++) for (let x = 0; x < piece.w * 32; x++) {
        least = Math.min(least, packed.data[((piece.sheetY * 32 + y) * 512 + piece.sheetX * 32 + x) * 4 + 3]!);
      }
      expect(piece.solid === true).toBe(least === 255);
    }
  });

  it('gives the same picture each time', () => {
    const again = paintWallSquare(square)!;
    expect(again.pieces).toEqual(packed.pieces);
    expect(fnv(again.data)).toBe(fnv(packed.data));
  });

  it('refuses a painter that gives one tile twice', () => {
    const cell = { x: 1, y: 1, layer: 'cap', level: 1, at: 0 };
    expect(() => packSquare([cell, cell], new Uint8ClampedArray(512 * 32 * 4))).toThrow('painted_tile_twice');
  });
});
