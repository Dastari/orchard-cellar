import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { trodden } from './cliffs/trodden.mjs';
import { TRODDEN } from './cliffs/trodden-ramps.mjs';
import { fnv } from './cliffs/square.mjs';
import { GROUND_KINDS, groundSquareKey, LAND_GROUNDS, paintGroundSquare, type GroundSquareInput } from './index.js';

const SIDE = 512;
const hash = (x: number, y: number, salt: number): number => {
  const mixed = Math.imul(Math.imul(x + 311, 0x1b873593) ^ Math.imul(y + 77, 0x2f6b1d35) ^ Math.imul(salt + 5, 0x6d2b79f5), 0x5bd1e995);
  return ((mixed ^ mixed >>> 15) >>> 0) / 0x100000000;
};
const flat = (colour: readonly number[] = [90, 140, 80, 255]): Uint8ClampedArray => { const data = new Uint8ClampedArray(SIDE * SIDE * 4); for (let at = 0; at < data.length; at += 4) data.set(colour, at); return data; };
/** Map tiles in which two pictures of the same square differ, as "x,y". */
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): ReadonlySet<string> => {
  const found = new Set<string>();
  for (let at = 0; at < a.length; at += 4) if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2] || a[at + 3] !== b[at + 3]) found.add(`${at / 4 % SIDE >> 5},${Math.floor(at / 4 / SIDE) >> 5}`);
  return found;
};
/** A trail from west to east with a bend, over meadow. */
const bend = (x: number, y: number): boolean => (y === 6 && x <= 8) || (x === 8 && y >= 6 && y <= 11) || (y === 11 && x >= 8);
const meadow: GroundSquareInput = { x0: 0, y0: 0, kind: () => 'grass' };

describe('trodden trails', () => {
  it('look the same whichever square paints them', () => {
    const map = { on: (x: number, y: number) => hash(x, y >> 1, 1) < 0.33 || hash(x >> 1, y, 2) < 0.2, ground: (x: number, y: number) => ['grass', 'snow', 'desert', 'peat', 'shroom'][Math.floor(hash(x >> 2, y >> 2, 3) * 5)]!, level: (x: number, y: number) => hash(x >> 3, y >> 3, 5) > 0.6 ? 2 + (hash(x >> 1, y, 6) > 0.8 ? 1 : 0) : 0 };
    const whole = trodden(flat(), { x0: 0, y0: 0, ...map });
    for (const [x0, y0] of [[7, 3], [-9, 5], [15, -6]] as const) {
      const other = trodden(flat(), { x0, y0, ...map });
      let wrong = 0;
      for (let y = Math.max(0, y0) * 32; y < Math.min(16, y0 + 16) * 32; y++) for (let x = Math.max(0, x0) * 32; x < Math.min(16, x0 + 16) * 32; x++) {
        const a = (y * SIDE + x) * 4, b = ((y - y0 * 32) * SIDE + x - x0 * 32) * 4;
        if (whole[a] !== other[b] || whole[a + 1] !== other[b + 1] || whole[a + 2] !== other[b + 2]) wrong++;
      }
      expect(wrong, `${x0},${y0}`).toBe(0);
    }
  });

  it('join over one step, and never run over a rim beside them', () => {
    const along = { x0: 0, y0: 0, on: (_x: number, y: number) => y === 5, ground: () => 'grass' };
    // A ledge between a higher terrace and a lower one; half way the ledge itself climbs one step.
    const tiles = changed(flat(), trodden(flat(), { ...along, level: (x, y) => y < 5 ? 6 : y > 5 ? 0 : x < 8 ? 2 : 3 }));
    expect([...tiles].filter(tile => !tile.endsWith(',5'))).toEqual([]);
    for (let x = 0; x < 16; x++) expect(tiles.has(`${x},5`), `${x}`).toBe(true);
    // Over one step it is one line. Over two it ends on both sides, a little before the border.
    const middle = (level: (x: number, y: number) => number): number => { const data = trodden(flat(), { ...along, level }); let count = 0; for (let y = 5 * 32; y < 6 * 32; y++) for (let x = 8 * 32 - 3; x < 8 * 32 + 3; x++) if (data[(y * SIDE + x) * 4] !== 90) count++; return count; };
    const joined = middle(x => x < 8 ? 2 : 3), apart = middle(x => x < 8 ? 2 : 4);
    expect(joined).toBeGreaterThan(60);
    expect(apart).toBeLessThan(joined);
  });

  it('leave water alone', () => {
    const water = flat([20, 60, 120, 90]);
    expect(changed(water, trodden(water.slice(), { x0: 0, y0: 0, on: () => true, ground: () => 'grass' })).size).toBe(0);
  });

  it('have colours for every ground of the layered painter', () => {
    expect(Object.keys(TRODDEN).sort()).toEqual(expect.arrayContaining([...LAND_GROUNDS].sort()));
    for (const [share, bare, stone] of Object.values(TRODDEN)) {
      expect(share).toBeGreaterThan(0);
      expect(bare).toMatch(/^([0-9a-f]{6} ){5}[0-9a-f]{6}$/);
      expect(stone).toMatch(/^([0-9a-f]{6} ){6}[0-9a-f]{6}$/);
    }
  });

  it('use no function that browsers round in their own way', () => {
    for (const file of ['trodden.mjs', 'trodden-ramps.mjs']) {
      const text = readFileSync(new URL(`./cliffs/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), file).toBeNull();
    }
  });
});

describe('ground with a trail', () => {
  it('keeps name and picture where no trail is near', () => {
    const name = groundSquareKey(meadow);
    expect(groundSquareKey({ ...meadow, trail: () => false })).toBe(name);
    expect(groundSquareKey({ ...meadow, trail: x => x === 40 })).toBe(name);
    expect(fnv(paintGroundSquare({ ...meadow, trail: x => x === 40 })!.data)).toBe(fnv(paintGroundSquare(meadow)!.data));
  });

  it('gets another name for each marked tile and each height near it', () => {
    const names = [meadow, { ...meadow, trail: bend }, { ...meadow, trail: (x: number, y: number) => bend(x, y) || (x === 3 && y === 3) }, { ...meadow, trail: bend, level: (x: number) => x > 8 ? 1 : 0 }].map(input => groundSquareKey(input));
    expect(new Set(names).size).toBe(4);
  });

  it('shows the trail on its tiles and close to them, and nothing further away', () => {
    const plain = paintGroundSquare(meadow)!, worn = paintGroundSquare({ ...meadow, trail: bend })!, tiles = changed(plain.data, worn.data);
    expect(worn.pieces).toEqual(plain.pieces);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (bend(x, y)) expect(tiles.has(`${x},${y}`), `${x},${y}`).toBe(true);
      const near = [-2, -1, 0, 1, 2].some(b => [-2, -1, 0, 1, 2].some(a => bend(x + a, y + b)));
      if (!near) expect(tiles.has(`${x},${y}`), `${x},${y}`).toBe(false);
    }
  });

  it('paints it on every ground a map may name', () => {
    for (const ground of GROUND_KINDS.filter(name => name !== 'sea' && name !== 'fresh')) {
      const on = (x: number, y: number) => bend(x, y);
      expect(changed(flat(), trodden(flat(), { x0: 0, y0: 0, on, ground: () => ground })).size, ground).toBeGreaterThan(20);
    }
  });
});
