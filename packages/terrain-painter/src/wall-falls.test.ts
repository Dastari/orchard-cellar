import { describe, expect, it } from 'vitest';
import { wallSquare, type WallFall } from './cliffs/square.mjs';
import { paintWallSquare, WALL_KINDS, wallSquareKey, type WallSquareInput } from './index.js';

/** A hill two steps high whose edge lies in map row 7. */
const hill: WallSquareInput = { x0: 0, y0: 0, level: (_x, y) => y < 8 ? 2 : 0, kind: () => 'layers' };
/** So many moments the water has. */
const FRAMES = 6;
const fall: WallFall = { x: 5, y: 7, w: 3, from: 2, to: 0 };
const withFall = { ...hill, falls: [fall] };

describe('water that falls over a wall', () => {
  it('hands over moving pieces one tile wide, in front of the wall and behind what stands', () => {
    const { pieces, width, height, data } = paintWallSquare(withFall)!;
    const falls = pieces.filter(piece => piece.layer === 'fall');
    expect(falls.length).toBeGreaterThan(0);
    for (const piece of falls) {
      expect(piece).toMatchObject({ w: 1, level: 2, frames: FRAMES });
      expect(piece.solid).toBeUndefined();
      expect((piece.sheetX + piece.frames!) * 32).toBeLessThanOrEqual(width);
      expect((piece.sheetY + piece.h) * 32).toBeLessThanOrEqual(height);
    }
    const layers = pieces.map(piece => piece.layer);
    expect(layers.lastIndexOf('face')).toBeLessThan(layers.indexOf('fall'));
    expect(layers.lastIndexOf('fall')).toBeLessThan(layers.indexOf('stand'));
    // Every moment shows water in the middle of the wall, and no moment is like the one before, from the last to the first either.
    const middle = falls.find(piece => piece.x === 6)!, moment = (frame: number): string => {
      const rows: string[] = [];
      for (let y = 0; y < middle.h * 32; y++) {
        const at = ((middle.sheetY * 32 + y) * width + (middle.sheetX + frame) * 32) * 4;
        rows.push(Buffer.from(data.subarray(at, at + 128)).toString('hex'));
      }
      return rows.join('');
    };
    const moments = Array.from({ length: FRAMES }, (_, frame) => moment(frame));
    expect(new Set(moments).size).toBe(FRAMES);
    for (const one of moments) expect(one).toContain('ff');
  });

  it('covers the whole wall between its banks in every moment', () => {
    const { cells, data } = wallSquare(withFall);
    // The wall is two tiles high: screen rows 6 and 7 under the edge in row 5.
    for (const y of [6, 7]) {
      const cell = cells.find(one => one.layer === 'fall' && one.x === 6 && one.y === y)!;
      for (let frame = 0; frame < cell.frames!; frame++) {
        const place = cell.at + frame;
        for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) if (!data[(((place >> 4) * 32 + j) * 512 + place % 16 * 32 + i) * 4 + 3]) throw new Error(`hole ${y} ${frame} ${i},${j}`);
      }
    }
  });

  it('leaves everything away from the water as it was', () => {
    const plain = wallSquare(hill), wet = wallSquare(withFall);
    const far = (square: typeof plain) => square.cells.filter(cell => cell.layer !== 'stand' && (cell.x < 3 || cell.x > 9)).map(cell => {
      const rows: string[] = [];
      for (let j = 0; j < 32; j++) { const at = (((cell.at >> 4) * 32 + j) * 512 + cell.at % 16 * 32) * 4; rows.push(Buffer.from(square.data.subarray(at, at + 128)).toString('hex')); }
      return `${cell.x},${cell.y},${cell.layer},${cell.level},${rows.join('')}`;
    });
    expect(far(wet)).toEqual(far(plain));
  });

  it('puts place, height and water of a fall into the name of the picture, and only near falls', () => {
    const names = [hill, withFall, ...[{ x: 6 }, { w: 2 }, { water: 'bog' }].map(change => ({ ...hill, falls: [{ ...fall, ...change }] }))].map(wallSquareKey);
    expect(new Set(names).size).toBe(names.length);
    expect(wallSquareKey({ ...hill, falls: [{ ...fall, water: 'fresh' }] })).toBe(names[1]);
    expect(wallSquareKey({ ...hill, falls: [{ ...fall, x: 60 }] })).toBe(names[0]);
  });

  it('closes the ground under the water', () => {
    const { solid } = wallSquare(withFall), rows = solid.find(tile => tile.x === 6 && tile.y === 7)!.rows;
    expect(rows[3]).toBe('####');
  });

  it('falls over every rock, and beside another square it goes on', () => {
    for (const kind of WALL_KINDS) expect(wallSquare({ ...withFall, kind: () => kind }).cells.some(cell => cell.layer === 'fall'), kind).toBe(true);
    const beside = wallSquare({ ...withFall, x0: 6 }), here = wallSquare(withFall);
    const print = (square: typeof here, x: number, y: number): string => {
      const { at } = square.cells.find(cell => cell.layer === 'fall' && cell.x === x && cell.y === y)!, rows: string[] = [];
      for (let j = 0; j < 32; j++) { const from = (((at >> 4) * 32 + j) * 512 + at % 16 * 32) * 4; rows.push(Buffer.from(square.data.subarray(from, from + 128)).toString('hex')); }
      return rows.join('');
    };
    expect(print(beside, 1, 6)).toBe(print(here, 7, 6));
  });
});
