import { describe, expect, it } from 'vitest';
import { falling, RIVERS, rampOf } from './cliffs/falling.mjs';
import { wallSquare, type WallFall } from './cliffs/square.mjs';
import { WATERS } from './sea/fresh.mjs';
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
      expect(piece).toMatchObject({ w: 1, level: piece.y < 5 ? 3 : 2, frames: FRAMES });
      // The river above the edge lies on the hill and shares no piece with the water that falls.
      if (piece.y < 5) expect(piece.y + piece.h).toBeLessThanOrEqual(5);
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

describe('a fall is a part of its river', () => {
  type Colour = readonly number[];
  /** One moment of a fall by itself: colour of each px, by row and column. */
  const moment = (one: WallFall, frame = 0, room?: number): Map<number, Map<number, Colour>> => {
    const rows = new Map<number, Map<number, Colour>>();
    falling((x, y, colour, share) => { if (share < 1) return; const row = rows.get(y) ?? new Map<number, Colour>(); row.set(x, colour); rows.set(y, row); }, one, frame, () => true, () => true, room);
    return rows;
  };
  const place = (one: WallFall): { readonly lip: number; readonly foot: number; readonly wide: number; readonly left: number } => ({ lip: (one.y - one.from) * 32 + 10, foot: (one.y + 1 - one.to) * 32 + 1, wide: one.w * 32 - 8, left: one.x * 32 + 4 });
  /** How much of a row between the banks is not the river of the map. */
  const share = (rows: Map<number, Map<number, Colour>>, { left, wide }: { readonly left: number; readonly wide: number }, from: number, to: number): number => {
    let sum = 0;
    for (let y = from; y < to; y++) for (const x of rows.get(y)?.keys() ?? []) if (x >= left && x < left + wide) sum++;
    return sum / wide / (to - from);
  };
  const sizes = [1, 2, 3, 5, 8].flatMap(w => [1, 2, 4].map((drop): WallFall => ({ x: 40, y: 30, w, from: drop, to: 0 })));

  it('takes its colours from the painted rivers', () => {
    for (const name of ['temperate', 'cold', 'warm', 'swamp'] as const) expect(RIVERS[name], name).toEqual([...WATERS[name].c, WATERS[name].glint]);
    // Dark to light, and no step is white: the brightest foam still has the colour of the water.
    for (const water of ['fresh', 'cold', 'bog', 'oasis', 'hot']) {
      const light = rampOf(water).map(([r, g, b]) => r! * 3 + g! * 6 + b!);
      expect([...light].sort((a, b) => a - b), water).toEqual(light);
      expect(Math.min(...rampOf(water).at(-1)!), water).toBeLessThan(245);
    }
  });

  it('is mostly the colour of the river, and foam only in part', () => {
    const rows = moment(fall), { lip, foot } = place(fall), ramp = rampOf('fresh').map(String), count = new Array<number>(ramp.length).fill(0);
    for (let y = lip + 4; y < foot - 8; y++) for (const colour of rows.get(y)!.values()) count[ramp.indexOf(String(colour))]!++;
    const all = count.reduce((a, b) => a + b, 0);
    expect((count[7]! + count[8]!) / all).toBeLessThan(.35);
    expect((count[2]! + count[3]! + count[4]! + count[5]!) / all).toBeGreaterThan(.45);
  });

  it('covers the two pixels beside each rock right up to the lip (BUG-235)', () => {
    const river = { x: 723, y: 485, w: 2, from: 3, to: 1 };
    const { left, wide } = place(river);
    for (let frame = 0; frame < FRAMES; frame++) {
      const rows = moment(river, frame);
      for (const x of [left - 5, left - 4, left + wide + 4, left + wide + 5]) {
        const top = Math.min(...[...rows].filter(([, row]) => row.has(x)).map(([y]) => y));
        expect(top).toBeLessThan(place(river).lip - 6);
        for (let dy = 0; dy < 9; dy++) expect(rows.get(top + dy)?.get(x)).toEqual(rampOf('fresh')[1]);
      }
    }
  });

  it('has no line above the lip and none below the foot, whatever its width and height', () => {
    for (const one of sizes) {
      const at = place(one), rows = moment(one), name = `${one.w} wide, ${one.from} high`;
      const above = [76, 60, 44, 28, 14].map(d => share(rows, at, at.lip - d, at.lip - d + 12)), below = [6, 30, 54, 78, 98].map(d => share(rows, at, at.foot + d, at.foot + d + 12));
      expect(above[0], name).toBeLessThan(.2); expect(above.at(-1), name).toBeGreaterThan(.8);
      expect(below[0], name).toBeGreaterThan(.8); expect(below.at(-1), name).toBeLessThan(.15);
      // It grows and thins out in steps: nowhere does most of it begin at once.
      for (const list of [above, [...below].reverse()]) for (let i = 1; i < list.length; i++) { expect(list[i]! - list[i - 1]!, name).toBeLessThan(one.w < 3 ? .95 : .85); expect(list[i]! - list[i - 1]!, name).toBeGreaterThan(-.12); }
      // The wall itself is covered from bank to bank.
      expect(share(rows, at, at.lip + 6, at.foot - 6), name).toBeGreaterThan(.97);
    }
  });

  it('closes on itself and moves a little with every moment', () => {
    const print = (frame: number): string => JSON.stringify([...moment(fall, frame)].map(([y, row]) => [y, [...row]]).sort((a, b) => (a[0] as number) - (b[0] as number)));
    const seen = Array.from({ length: FRAMES }, (_, frame) => print(frame));
    expect(new Set(seen).size).toBe(FRAMES);
    expect(print(FRAMES)).toBe(seen[0]);
  });

  it('ends before the water of the next fall below it', () => {
    const lower: WallFall = { x: 5, y: 10, w: 3, from: 1, to: 0 }, upper: WallFall = { x: 5, y: 7, w: 3, from: 2, to: 1 }, steps: WallSquareInput = { ...hill, level: (_x, y) => y < 8 ? 2 : y < 11 ? 1 : 0 };
    const { cells } = wallSquare({ ...steps, falls: [upper, lower] });
    // The lip of the lower one lies in screen row 9: no foam of the upper one falls over it.
    expect(cells.filter(cell => cell.layer === 'fall' && cell.level === 2).map(cell => cell.y).sort((a, b) => a - b).at(-1)).toBeLessThan(9);
    expect(cells.some(cell => cell.layer === 'fall' && cell.level === 1 && cell.y === 9)).toBe(true);
  });

  it('stays in the river: where the ground below lies on another height there is no foam', () => {
    const narrow: WallSquareInput = { ...hill, level: (x, y) => y < 8 ? 2 : x < 5 || x > 7 ? 1 : 0, falls: [fall] };
    for (const cell of wallSquare(narrow).cells) if (cell.layer === 'fall' && cell.y > 9) expect(cell.x).toBeGreaterThan(4);
  });
});
