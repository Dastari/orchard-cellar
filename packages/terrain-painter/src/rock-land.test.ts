import { describe, expect, it } from 'vitest';
import { MEETINGS, PAIRS } from './cliffs/meet-proof.mjs';
import { mixer, type MeetingLand } from './cliffs/mix.mjs';
import { wallSquare } from './cliffs/square.mjs';
import { LAND_NAMES, LAND_TABLE, meetLands, paintWallSquare, settledLand, tileLand, WALL_KINDS, wallSquareKey, type WallSquareInput } from './index.js';

const rockOf = (land: string): string => LAND_TABLE[land]!.rocks[0]!;
/** What a map with several lands tells the wall painter: the shares of the ground, and the rock of each land. */
const rocks = (land: (x: number, y: number) => string): WallSquareInput['kind'] => {
  const met = meetLands({ land });
  return (x, y) => met.mix(x, y).map(one => ({ ...one, rock: rockOf(one.land) }));
};
const ridges = (_x: number, y: number): number => (y % 5 + 5) % 5 < 3 ? 1 : 0;
const square = { x0: 0, y0: 0, level: ridges };

describe('rock where lands meet', () => {
  it('tries every pair of rocks', () => {
    expect(PAIRS).toBe(WALL_KINDS.length * (WALL_KINDS.length - 1) / 2);
    expect(new Set(MEETINGS.slice(0, PAIRS).map(names => names.join())).size).toBe(PAIRS);
  });

  it('knows the rock of every land in the table', () => {
    // A draft may name a rock that is still to be painted; it can not stop being a draft before that.
    for (const land of LAND_NAMES) if (!LAND_TABLE[land]!.draft) for (const rock of LAND_TABLE[land]!.rocks) expect(WALL_KINDS, `${land}:${rock}`).toContain(rock);
  });

  it('shows at the rim the land the ground shows there, though land and rock have other names', () => {
    const side = 40, met = meetLands({ land: x => x < 14 ? 'green' : x < 27 ? 'volcanic' : 'mushroom' });
    const kinds = Array.from({ length: side * side }, (_, i): readonly MeetingLand[] => met.mix(i % side, Math.floor(i / side)).map(one => ({ ...one, rock: rockOf(one.land) })));
    const mix = mixer(kinds, side, side, [0, 0])!, shown = (x: number, y: number): string => settledLand(met.mix, x, y);
    let inside = 0, across = 0;
    for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) {
      const land = shown(x, y);
      expect(land).toBe(met.tile(x, y).land);
      if (land !== (x < 14 ? 'green' : x < 27 ? 'volcanic' : 'mushroom')) across++;
      // the edge of a patch is wavy, so only tiles with their own land all round are sure
      if (![-1, 0, 1].every(b => [-1, 0, 1].every(a => shown(x + a, y + b) === land))) continue;
      inside++;
      expect(mix.names[mix.at(x * 32 + 16, y * 32 + 16, 'patch').i], `${x},${y}`).toBe(rockOf(land));
    }
    expect(inside).toBeGreaterThan(900);
    expect(across).toBeGreaterThan(20);
  });

  it('agrees with the ground on single tiles too, at every height', () => {
    // The border runs across the heights, so what lies beside a tile on the picture is often not beside it on the map.
    const met = meetLands({ land: (x, y) => (x + y * 2) % 56 < 28 ? 'green' : 'snow', belt: () => 8 });
    const kind: WallSquareInput['kind'] = (x, y) => met.mix(x, y).map(one => ({ ...one, rock: rockOf(one.land) }));
    const level = (x: number, y: number): number => ((x * 7 + (y >> 2) * 5) % 11 < 6 ? 1 : 0) + (y % 9 < 4 ? 2 : 0);
    let sure = 0, single = 0;
    for (const y0 of [0, 16, 32, 48, 64, 80]) {
      const { cells, data } = wallSquare({ x0: 16, y0, level, kind });
      for (const cell of cells) {
        if (cell.layer !== 'cap') continue;
        const x = 16 + cell.x, y = y0 + cell.y + cell.level, land = met.tile(x, y).land;
        const alone = tileLand(met.mix(x, y), x, y) !== land;
        // Single tiles are the point. Of the others only those count that have their own land all round, because patches have a wavy edge.
        if (!alone && ![-1, 0, 1].every(b => [-1, 0, 1].every(a => met.tile(x + a, y + b).land === land))) continue;
        let painted = 0, blue = 0;
        for (let j = 10; j < 22; j++) for (let i = 10; i < 22; i++) {
          const at = (((cell.at >> 4) * 32 + j) * 512 + cell.at % 16 * 32 + i) * 4;
          if (data[at + 3]) painted++;
          if (data[at + 3] && data[at + 2]! > data[at + 1]!) blue++;
        }
        // One tile wide, or behind something: rock shows in the middle, not turf.
        if (painted < 144 || level(x - 1, y) < cell.level && level(x + 1, y) < cell.level) continue;
        if (alone) single++; else sure++;
        expect(blue > 72 ? 'snow' : 'green', `${x},${y} on ${cell.level}${alone ? ', single' : ''}`).toBe(land);
      }
    }
    expect(single).toBeGreaterThan(5);
    expect(sure).toBeGreaterThan(300);
  });

  it('puts lands, rocks and shares into the name of the picture', () => {
    const share = (green: number, rock = 'layers'): WallSquareInput => ({ ...square, kind: () => [{ land: 'green', share: green, rock }, { land: 'snow', share: 1 - green }] });
    const names = [share(0.5), share(0.6), share(0.5, 'crag'), { ...square, kind: () => 'layers' }].map(wallSquareKey);
    expect(new Set(names).size).toBe(4);
    expect(wallSquareKey(share(0.5))).toBe(names[0]);
  });

  it('paints one land the same, whether it is given as a name or as its whole share', () => {
    const plain = paintWallSquare({ ...square, kind: () => 'layers' })!, whole = paintWallSquare({ ...square, kind: () => [{ land: 'green', share: 1, rock: 'layers' }] })!;
    expect(whole.pieces).toEqual(plain.pieces);
    expect(Buffer.compare(Buffer.from(whole.data), Buffer.from(plain.data))).toBe(0);
  });

  it('changes nothing far from a border', () => {
    const near = paintWallSquare({ ...square, kind: rocks(x => x < 40 ? 'green' : 'snow') })!, plain = paintWallSquare({ ...square, kind: () => 'layers' })!;
    expect(Buffer.compare(Buffer.from(near.data), Buffer.from(plain.data))).toBe(0);
  });

  it('leaves out the ground of a terrace that ends behind a higher one', () => {
    // Two edges run north to south-east, one three rows of the map behind the other: on the screen they fall into one.
    const level = (x: number, y: number): number => {
      const edge = (x - 2) * 2;
      if (x < 2 || x > 12 || y > 22) return 0;
      return y >= edge + 8 ? 5 : y >= edge + 5 ? 2 : 0;
    };
    const painted = paintWallSquare({ x0: 0, y0: 0, level, kind: () => 'mountain' })!;
    // Here the higher edge bends away. The terrace behind it (map row 17) lies in the same row of the screen and would show as a whole tile.
    const x = 8, row = 15;
    expect([level(x, row + 5), level(x, row + 2), level(x, row)]).toEqual([5, 2, 0]);
    const caps = painted.pieces.filter(one => one.layer === 'cap' && one.x <= x && one.x + one.w > x && one.y <= row && one.y + one.h > row).map(one => one.level);
    expect(caps.sort()).toEqual([2, 5]);
  });

  it('refuses a rock it does not know', () => {
    expect(() => paintWallSquare({ ...square, kind: () => [{ land: 'green', share: 1 }] })).toThrow('no rock green');
  });
});
