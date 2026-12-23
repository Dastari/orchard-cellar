import { describe, expect, it } from 'vitest';
import { wallSquare } from './cliffs/square.mjs';
import { shade } from './ground/sunk.mjs';
import { LAND_GROUNDS, LAND_WATERS, paintLandSquare, wallSquareKey, type LandSquareInput, type PaintedGround } from './index.js';

/** What the wall painter may take from the ground painter, and what a map must do so that both show the same shade. */
const unpack = ({ pieces, data }: PaintedGround): Uint8ClampedArray => {
  const flat = new Uint8ClampedArray(512 * 512 * 4);
  for (const { x, y, w, h, sheetX, sheetY } of pieces) for (let row = 0; row < h * 32; row++) {
    const from = ((sheetY * 32 + row) * 512 + sheetX * 32) * 4;
    flat.set(data.subarray(from, from + w * 128), ((y * 32 + row) * 512 + x * 32) * 4);
  }
  return flat;
};

/** A number from 0 to 1 that belongs to a place. */
const hash = (x: number, y: number, salt: number): number => {
  const mixed = Math.imul(Math.imul(x + 311, 0x1b873593) ^ Math.imul(y + 77, 0x2f6b1d35) ^ Math.imul(salt + 5, 0x6d2b79f5), 0x5bd1e995);
  return ((mixed ^ mixed >>> 15) >>> 0) / 0x100000000;
};

describe('walls and floor of a hollow', () => {
  it.each([1, 2])('leaves land fully solid and lets only water through, however deep, %i', seed => {
    const chance = (x: number, y: number, size: number, salt: number): number => hash(Math.floor(x / size) + seed * 97, Math.floor(y / size) + seed * 31, salt);
    const one = (names: readonly string[], part: number): string => names[Math.floor(part * names.length)]!;
    const water = (x: number, y: number): string | null => chance(x, y, 3, 1) < 0.3 ? chance(x, y, 5, 2) < 0.5 ? 'fresh' : one(LAND_WATERS, chance(x, y, 5, 6)) : null;
    const flat = unpack(paintLandSquare({
      x0: 0, y0: 0, water, ground: (x, y) => one(LAND_GROUNDS, chance(x, y, 2, 3)), level: (x, y) => 1 - Math.floor(chance(x, y, 5, 4) * 5),
    })!);
    const thin = new Set<string>();
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (flat[(y * 512 + x) * 4 + 3] !== 255) thin.add(water(x >> 5, y >> 5) ?? 'land');
    expect(thin.has('land')).toBe(false);
    expect(thin.size).toBeGreaterThan(0);
  });

  it('gives the pieces at a rim the floor with its shade, when the walls get the finished ground', () => {
    const map: LandSquareInput = { x0: 0, y0: 0, ground: () => 'grass', level: (x, y) => x > 5 && x < 10 && y > 5 && y < 10 ? -2 : x > 1 && x < 14 && y > 1 && y < 14 ? -1 : 0 };
    const sunk = unpack(paintLandSquare(map)!), plain = unpack(paintLandSquare({ x0: 0, y0: 0, ground: map.ground })!);
    const ground = (x: number, y: number): readonly number[] => {
      const at = (Math.max(0, Math.min(511, y)) * 512 + Math.max(0, Math.min(511, x))) * 4;
      return [sunk[at]!, sunk[at + 1]!, sunk[at + 2]!];
    };
    const walls = { x0: 0, y0: 0, level: map.level!, kind: () => 'layers' };
    // Painted once more over a colour of its own, to know which pixels are bare ground.
    const { cells, data } = wallSquare({ ...walls, ground }), marked = wallSquare({ ...walls, ground: () => [255, 0, 255] });
    let bare = 0, light = 0;
    cells.forEach((cell, at) => {
      // The rim of the inner pit: a whole tile of the outer floor, which lies in shade itself.
      const row = cell.y + cell.level, mark = marked.cells[at]!;
      if (cell.layer !== 'cap' || cell.level !== -1) return;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
        const place = (sheet: number): number => (((sheet >> 4) * 32 + y) * 512 + sheet % 16 * 32 + x) * 4;
        const from = place(cell.at), over = place(mark.at), to = ((row * 32 + y) * 512 + cell.x * 32 + x) * 4;
        if (marked.data[over] !== 255 || marked.data[over + 1] !== 0 || marked.data[over + 2] !== 255) continue;
        bare++;
        expect([data[from], data[from + 1], data[from + 2]]).toEqual([sunk[to], sunk[to + 1], sunk[to + 2]]);
        if (data[from + 1]! >= plain[to + 1]!) light++;
      }
    });
    expect(bare).toBeGreaterThan(2000);
    expect(light).toBe(0);
  });

  it('gives a wall square another name whenever the shade under it changes', () => {
    const depths = (seed: number, more: readonly [number, number, number]) => (x: number, y: number): number => {
      if (x === more[0] && y === more[1]) return more[2];
      const part = hash(Math.floor(x / 4) + seed * 53, Math.floor(y / 4) + seed * 17, 1);
      return part < 0.55 ? -1 - Math.floor(part * 5.4) : part < 0.9 ? 0 : Math.floor(part * 60) - 52;
    };
    /** The shade alone, over every floor the square can show: map tiles -2..17 across and -6..25 down. */
    const under = (level: (x: number, y: number) => number): readonly Uint8ClampedArray[] => [[-2, -6], [2, -6], [-2, 10], [2, 10]].map(([x0, y0]) => {
      const seen = new Uint8ClampedArray(512 * 512 * 4);
      shade(seen, { level, land: () => 'green' }, x0!, y0!);
      // What lies too far south to be drawn in this square does not count.
      for (let ty = 0; ty < 16; ty++) for (let tx = 0; tx < 16; tx++) if (ty + y0! - level(tx + x0!, ty + y0!) > 17) {
        for (let y = ty * 32; y < ty * 32 + 32; y++) seen.fill(0, (y * 512 + tx * 32) * 4, (y * 512 + tx * 32 + 32) * 4);
      }
      return seen;
    });
    let changed = 0, kept = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const x = Math.floor(hash(seed, 1, 5) * 20) - 2, y = 14 + Math.floor(hash(seed, 2, 5) * 24), before = depths(seed, [99, 99, 0]), after = depths(seed, [x, y, 9]);
      const name = (level: (x: number, y: number) => number): string | null => wallSquareKey({ x0: 0, y0: 0, level, kind: () => 'layers' });
      const now = under(after), same = under(before).every((old, at) => Buffer.compare(Buffer.from(old), Buffer.from(now[at]!)) === 0);
      if (same) { kept++; continue; }
      changed++;
      expect(name(after), `seed ${seed}`).not.toBe(name(before));
    }
    expect(changed).toBeGreaterThan(1);
    expect(kept).toBeGreaterThan(0);
  });
});
