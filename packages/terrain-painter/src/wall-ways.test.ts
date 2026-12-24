import { describe, expect, it } from 'vitest';
import { wallSquare, type WallSquare, type WallSquareInput, type WallStair, type WallWay } from './cliffs/square.mjs';
import { WALL_KINDS, wallSquareKey } from './index.js';

/** Colours of one tile of the painter as text; empty where it has none. */
const tile = ({ cells, data }: WallSquare, x: number, y: number, layer: string, level: number): string => cells
  .filter(cell => cell.x === x && cell.y === y && cell.layer === layer && cell.level === level)
  .map(({ at }) => Array.from({ length: 32 }, (_, row) => { const from = ((at >> 4) * 32 + row) * 2048 + at % 16 * 128; return Buffer.from(data.subarray(from, from + 128)).toString('hex'); }).join('')).join();
/** Every px of the wall's own tiles that lets something through, from the row under the lip to the foot. */
const holes = (square: WallSquare, x: number, from: number, to: number): number => {
  const solid = new Uint8Array(32 * 32 * 16);
  for (const { x: column, y, at, layer } of square.cells) if (column === x && layer !== 'stand') {
    for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) if (square.data[(((at >> 4) * 32 + j) * 512 + at % 16 * 32 + i) * 4 + 3] === 255) solid[(y * 32 + j) * 32 + i] = 1;
  }
  return solid.subarray(from * 1024, to * 1024).reduce((sum, one) => sum + 1 - one, 0);
};
const wall = (steps: number, kind = 'layers'): WallSquareInput => ({ x0: 0, y0: 0, level: (_x, y) => y < 12 ? steps : 0, kind: () => kind });

describe('walls of many steps', () => {
  it.each([2, 3, 4, 5, 6, 7, 8])('paints a sheer wall of %i steps without a hole', steps => {
    const square = wallSquare(wall(steps));
    // Its edge lies in map row 11, on the screen in row 11 - steps.
    for (const x of [0, 5, 10, 15]) {
      expect(holes(square, x, 12 - steps, 12)).toBe(0);
      expect(square.cells.filter(cell => cell.x === x && cell.layer === 'face').map(cell => cell.level).sort()).toEqual(expect.arrayContaining(Array.from({ length: steps }, (_, step) => step + 1)));
    }
  });

  it.each(WALL_KINDS.map(kind => [kind]))('paints %s five steps high', kind => {
    expect(holes(wallSquare(wall(5, kind)), 7, 7, 12)).toBe(0);
  });

  it('goes on from square to square', () => {
    const map = { level: (x: number, y: number) => y < 12 ? x < 9 ? 5 : x < 17 ? 3 : 1 : 0, kind: () => 'mountain' };
    const left = wallSquare({ ...map, x0: 0, y0: 0 }), shifted = wallSquare({ ...map, x0: 8, y0: 4 });
    let compared = 0;
    for (const { x, y, layer, level } of left.cells) if (x >= 8 && y >= 4 && layer === 'face') { compared++; expect(tile(shifted, x - 8, y - 4, layer, level), `${x},${y}`).toBe(tile(left, x, y, layer, level)); }
    expect(compared).toBeGreaterThan(10);
  });
});

/** A ramp of so many steps in a wall whose foot lies in map row 12: the way is a notch, the first step furthest south. */
const rampMap = (steps: number, wide: 1 | 2): WallSquareInput => {
  const inside = (x: number) => x >= 6 && x < 6 + wide;
  const stairs: WallStair[] = Array.from({ length: steps }, (_, step) => Array.from({ length: wide }, (__, i): WallStair => ({ level: step + 1, x: 6 + i, y: 12 - step, look: 'ramp' }))).flat();
  return { x0: 0, y0: 0, level: (x, y) => y > 11 ? 0 : inside(x) && y > 12 - steps ? 12 - y : steps, kind: () => 'mountain', stairs };
};
const RAMPS = [1, 2, 3, 4, 5, 6].flatMap(steps => ([1, 2] as const).map(wide => [steps, wide] as const));

describe('thin ramps', () => {
  it.each(RAMPS)('over %i steps, %i wide, lie over every wall they cross', (steps, wide) => {
    const { cells } = wallSquare(rampMap(steps, wide)), ramp = cells.filter(cell => cell.layer === 'stair');
    // From the tile of the edge above down to the foot, without a gap.
    for (let x = 6; x < 6 + wide; x++) for (let y = 12 - steps; y <= 12; y++) expect(ramp.some(cell => cell.x === x && cell.y === y), `${x},${y}`).toBe(true);
    for (const { x, y, level, at } of ramp) {
      const last = cells.findIndex(cell => cell.at === at);
      for (const [place, cell] of cells.entries()) if (cell.x === x && cell.y === y && cell.layer !== 'stand' && cell.layer !== 'stair') {
        expect(cell.level, `${cell.layer} at ${x},${y}`).toBeLessThanOrEqual(level);
        expect(place, `${cell.layer} at ${x},${y}`).toBeLessThan(last);
      }
      // The game draws ground without an edge itself, over the walls below it. So there is always a piece of the wall under the ramp.
      expect(cells.some(cell => cell.x === x && cell.y === y && ['foot', 'cap', 'face'].includes(cell.layer)), `ground at ${x},${y}`).toBe(true);
      // One tile of the picture is one place for the game: never two pieces of the ramp in it.
      expect(ramp.filter(cell => cell.x === x && cell.y === y)).toHaveLength(1);
    }
  });

  it('are another picture than steps, and no two of them are alike', () => {
    const map = rampMap(1, 2), steps = { ...map, stairs: map.stairs!.map(({ level, x, y }) => ({ level, x, y })) };
    expect(wallSquareKey(steps)).not.toBe(wallSquareKey(map));
    const twice = wallSquare({ ...map, stairs: [1, 10].map(x => ({ level: 1, x, y: 12, look: 'ramp' as const })) });
    expect(tile(twice, 1, 11, 'stair', 1)).not.toBe(tile(twice, 10, 11, 'stair', 1));
  });
});

describe('slopes along a wall', () => {
  const way: WallWay = { kind: 'side', x: 8, y: 11, deep: 3, level: 1, dir: 1, long: 4 };
  const terrace: WallSquareInput = { x0: 0, y0: 0, level: (x, y) => y > 11 ? 0 : y > 8 ? x < 8 ? 1 : 2 : 5, kind: () => 'layers' };
  const mirrored: WallSquareInput = { ...terrace, level: (x, y) => terrace.level(15 - x, y) };
  const shut = (map: WallSquareInput, columns: readonly number[]): number => wallSquare(map).solid.filter(one => columns.includes(one.x) && one.y > 8 && one.y < 11).reduce((sum, { rows }) => sum + rows.join('').split('#').length - 1, 0);

  it.each([['to the right', terrace, way, [7, 8]], ['to the left', mirrored, { ...way, dir: -1 as const }, [7, 8]]] as const)('open the step between two terraces, %s', (_name, map, one, columns) => {
    expect(shut(map, columns)).toBeGreaterThan(8);
    expect(shut({ ...map, ways: [one] }, columns)).toBe(0);
  });

  it('are part of the name of the picture, each value of them', () => {
    const changes: readonly Partial<WallWay>[] = [{}, { x: 9 }, { y: 10 }, { deep: 2 }, { level: 0 }, { dir: -1 }, { long: 6 }, { plain: true }];
    expect(new Set([wallSquareKey(terrace), ...changes.map(change => wallSquareKey({ ...terrace, ways: [{ ...way, ...change }] }))]).size).toBe(changes.length + 1);
  });

  it('carry no stones or bushes one would have to walk through', () => {
    // Where stones lie follows from the place on the map, so look at a few places.
    const standing = (ways: readonly WallWay[]): number => [0, 160, 320, 480, 640, 800].reduce((sum, x0) => sum + wallSquare({ ...terrace, x0, level: (x, y) => terrace.level(x - x0, y), ways: ways.map(one => ({ ...one, x: one.x + x0 })) })
      .cells.filter(({ layer, x, y, level }) => layer === 'stand' && level < 3 && x >= 6 && x <= 9 && y >= 7 && y <= 10).length, 0);
    expect(standing([])).toBeGreaterThan(0);
    expect(standing([way])).toBe(0);
  });

  it('leave a square alone that lies away from them', () => {
    expect(wallSquareKey({ ...terrace, ways: [{ ...way, x: 60 }] })).toBe(wallSquareKey(terrace));
  });

  it('are open on ground that lies below zero too', () => {
    const low: WallSquareInput = { ...terrace, level: (x, y) => terrace.level(x, y) - 3 };
    expect(shut(low, [7, 8])).toBeGreaterThan(8);
    expect(shut({ ...low, ways: [{ ...way, level: way.level - 3 }] }, [7, 8])).toBe(0);
  });
});
