import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { run, SQUARES } from './ground/layer-golden.mjs';
import { fnv } from './ground/golden.mjs';
import { groundSquare } from './ground/square.mjs';
import { layerSquare, NEAR, PATH_NEAR, SIDE } from './ground/layer-square.mjs';
import {
  GROUND_WAYS, LAND_CLEAR_WATERS, LAND_GROUNDS, LAND_PAINTER_VERSION, LAND_PATHS, LAND_WATERS, landCarries, landSquareKey, paintLandSquare, type LandSquareInput, type PaintedGround,
} from './index.js';

const golden = JSON.parse(readFileSync(new URL('./ground/data/layer-golden.json', import.meta.url), 'utf8')) as Readonly<Record<string, string>>;
const same = (a: ArrayBufferView, b: ArrayBufferView): boolean => Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0;

/** The whole square again, 512 x 512 px. */
function unpack({ pieces, width, data }: PaintedGround): Uint8ClampedArray {
  const all = new Uint8ClampedArray(512 * 512 * 4);
  for (const piece of pieces) for (let j = 0; j < piece.h * 32; j++) {
    const from = ((piece.sheetY * 32 + j) * width + piece.sheetX * 32) * 4;
    all.set(data.subarray(from, from + piece.w * 128), ((piece.y * 32 + j) * 512 + piece.x * 32) * 4);
  }
  return all;
}

/** A paved place at the edge of the snow, with a pond and a stream. */
const town: LandSquareInput = {
  x0: 0, y0: 0,
  ground: (x, y) => x + (y >> 2) % 3 > 9 ? 'snow' : y > 12 ? 'beach' : 'grass',
  water: (x, y) => y > 14 ? 'sea' : x > 12 && y > 9 && y < 12 ? 'cold' : null,
  path: (x, y) => x < 8 && y > 1 && y < 9 ? 'green.cobble' : y === 5 ? 'snow.trodden' : null,
};

describe('land painter', () => {
  it.each(SQUARES.map(square => [square.name, square] as const))('paints %s to the pixel as before', (name, square) => {
    expect(run([square])).toEqual([golden[name]]);
  });

  it('shows every ground, path and water in those squares', () => {
    const seen = new Set<string | null | undefined>();
    for (const square of SQUARES) for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const wet = square.water?.(square.x0 + x, square.y0 + y);
      seen.add(wet ?? square.ground(square.x0 + x, square.y0 + y)).add(square.path?.(square.x0 + x, square.y0 + y));
    }
    // The made ways lie over the finished ground, see `volcano/ways.test.ts`.
    const made = new Set(GROUND_WAYS.map(name => `volcanic.${name}`));
    expect([...LAND_GROUNDS, ...LAND_PATHS, ...LAND_WATERS].filter(name => !seen.has(name) && !made.has(name))).toEqual([]);
  });

  it('uses no function that browsers round in their own way', () => {
    const seen = new Set<string>(), open = ['./ground/layer-square.mjs', './ground/sunk.mjs'].map(file => new URL(file, import.meta.url).href);
    while (open.length > 0) {
      const file = open.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const text = readFileSync(new URL(file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), file).toBeNull();
      for (const [, next] of text.matchAll(/from '([^']+)'/g)) open.push(new URL(next!, file).href);
    }
    expect(seen.size).toBeGreaterThan(8);
  });

  it.each([['a town', town], ['many waters', SQUARES.find(square => square.name === 'every water')!], ['lava', SQUARES.find(square => square.name === 'lava runs into the sea')!], ['boards', SQUARES.find(square => square.name.startsWith('boards'))!]] as const)('paints %s the same whatever lies further away than it says it reads', (_name, square) => {
    const within = (margin: number) => (x: number, y: number): boolean =>
      x >= square.x0 - margin && y >= square.y0 - margin && x < square.x0 + SIDE + margin && y < square.y0 + SIDE + margin;
    const near = within(NEAR), paved = within(PATH_NEAR);
    const other = layerSquare({
      ground: (x, y) => near(x, y) ? square.ground(x, y) : 'ash', over: (x, y) => near(x, y) ? 0 : 1,
      water: (x, y) => near(x, y) ? square.water!(x, y) : (x + y) % 3 === 0 ? 'lava' : x % 3 === 0 ? 'bog' : null,
      path: (x, y) => paved(x, y) ? square.path?.(x, y) ?? null : 'swamp.brick',
    }, square.x0, square.y0);
    expect(same(layerSquare(square, square.x0, square.y0), other)).toBe(true);
  });

  it('names a square by all that it reads, and by nothing else', () => {
    const name = landSquareKey(town), edge = SIDE + NEAR - 1, far = SIDE + PATH_NEAR - 1;
    const dot = <V>(atX: number, atY: number, value: V, rest: (x: number, y: number) => V) => (x: number, y: number): V => x === atX && y === atY ? value : rest(x, y);
    expect(name).toMatch(/^[0-9a-f]{16}$/);
    expect(landSquareKey({ ...town })).toBe(name);
    expect(landSquareKey({ ...town, over: () => 0, quiet: () => false, level: () => 4 })).toBe(name);
    expect(landSquareKey({ ...town, x0: 16 })).not.toBe(name);
    expect(landSquareKey(town, LAND_PAINTER_VERSION)).toBe(name);
    expect(landSquareKey(town, LAND_PAINTER_VERSION - 1)).not.toBe(name);
    expect(landSquareKey({ ...town, ground: dot(edge, 4, 'ash', town.ground) })).not.toBe(name);
    expect(landSquareKey({ ...town, ground: dot(edge + 1, 4, 'ash', town.ground) })).toBe(name);
    expect(landSquareKey({ ...town, over: dot(edge, 4, 1, () => 0) })).not.toBe(name);
    expect(landSquareKey({ ...town, water: dot(edge, 4, 'bog', town.water!) })).not.toBe(name);
    expect(landSquareKey({ ...town, quiet: dot(edge, 4, true, () => false) })).not.toBe(name);
    expect(landSquareKey({ ...town, path: dot(far, 0, 'green.dirt', town.path!) })).not.toBe(name);
    expect(landSquareKey({ ...town, path: dot(far + 1, 0, 'green.dirt', town.path!) })).toBe(name);
  });

  it('lays shade on the floor of a hollow, deeper with every step, and on nothing else', () => {
    const level = (x: number, y: number): number => x >= 3 && x < 13 && y >= 3 && y < 13 ? x >= 7 && x < 10 && y >= 7 && y < 10 ? -2 : -1 : 0;
    const flat: LandSquareInput = { x0: 0, y0: 0, ground: () => 'grass', water: (x, y) => x > 4 && x < 7 && y === 5 ? 'fresh' : null };
    const plain = unpack(paintLandSquare({ ...flat, level: (x, y) => level(x, y) === 0 ? 0 : 1 })!), sunk = unpack(paintLandSquare({ ...flat, level })!);
    const light = (data: Uint8ClampedArray, x: number, y: number): number => {
      let sum = 0;
      for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { const at = ((y * 32 + j) * 512 + x * 32 + i) * 4; sum += data[at]! + data[at + 1]! + data[at + 2]!; }
      return sum;
    };
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      if (level(x, y) === 0) expect(light(sunk, x, y), `${x},${y}`).toBe(light(plain, x, y));
      else if (flat.water!(x, y) === null) expect(light(sunk, x, y) / light(plain, x, y), `${x},${y}`).toBeLessThan(0.95);
    }
    expect(fnv(sunk)).toBe('2311d600b13ef51c');
    const part = (x: number, y: number): number => light(sunk, x, y) / light(plain, x, y);
    expect(part(8, 8)).toBeLessThan(part(11, 6)); // a step deeper
    expect(part(8, 12)).toBeLessThan(part(8, 4)); // the near rim against the far wall
    expect(part(3, 10)).toBeLessThan(part(12, 10)); // the left wall against the right one
  });

  it('names a hollow by its levels, and shades open water too', () => {
    const hollow: LandSquareInput = { x0: 0, y0: 0, ground: () => 'grass', level: (_x, y) => y > 4 && y < 9 ? -1 : 0 }, name = landSquareKey(hollow);
    expect(landSquareKey({ ...hollow, level: (x, y) => hollow.level!(x, y) * 2 })).not.toBe(name);
    expect(landSquareKey({ ...hollow, level: (x, y) => x === 20 && y === 25 ? 3 : hollow.level!(x, y) })).toBe(name);
    const lake: LandSquareInput = { ...hollow, water: () => 'fresh', level: () => -1 };
    expect(landSquareKey(lake)).not.toBeNull();
    const seen = unpack(paintLandSquare(lake)!);
    expect(seen.every((value, i) => i % 4 !== 3 || value > 0 && value < 128)).toBe(true);
  });

  it('leaves no hole on land, and paints nothing on open water', () => {
    const data = layerSquare({ ...town, water: () => null }, 0, 0);
    expect(data.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true);
    const sea: LandSquareInput = { x0: 0, y0: 0, ground: () => 'grass', water: x => x < -1 ? null : 'sea' };
    expect(landSquareKey(sea)).toBeNull();
    expect(paintLandSquare(sea)).toBeNull();
    expect(layerSquare(sea, 0, 0).some(value => value !== 0)).toBe(false);
    expect(landSquareKey({ ...sea, water: () => 'bog' })).not.toBeNull();
    expect(LAND_CLEAR_WATERS).toEqual(['sea', 'fresh']);
  });

  it('lays boards over open water, and only there does water carry', () => {
    const pier: LandSquareInput = { x0: 0, y0: 0, ground: () => 'grass', water: () => 'sea', path: (x, y) => y === 7 || y === 8 ? 'green.boards' : null };
    expect(landSquareKey(pier)).not.toBeNull();
    expect(paintLandSquare(pier)!.pieces.length).toBeGreaterThan(0);
    const seen = layerSquare(pier, 0, 0), alpha = (x: number, y: number): number => seen[(y * 512 + x) * 4 + 3]!;
    for (let x = 0; x < 512; x++) for (let y = 7 * 32 + 6; y < 9 * 32 - 12; y++) expect(alpha(x, y)).toBe(255);
    expect(alpha(200, 9 * 32 + 4)).toBeGreaterThan(0); // its shade, laid on the game's own water
    expect(alpha(200, 9 * 32 + 4)).toBeLessThan(255);
    expect(alpha(200, 40)).toBe(0);
    expect(landSquareKey({ ...pier, path: (_x, y) => y === SIDE ? 'green.boards' : null })).not.toBeNull();
    expect(landSquareKey({ ...pier, path: (_x, y) => y === SIDE + 1 ? 'green.boards' : null })).toBeNull();
    expect(landSquareKey({ ...pier, path: () => 'green.cobble' })).toBeNull();
    expect([['sea', 'green.boards'], ['sea', 'green.cobble'], ['bog', null], [null, null]].map(([water, path]) => landCarries({ water: water!, path: path! }))).toEqual([true, false, false, true]);
  });

  it.each(['grass', 'lush', 'dry', 'forest', 'desert'])('gives open %s the same things in the same places as the painter of today', name => {
    const now = groundSquare(() => name, 320, 480), next = layerSquare({ ground: () => name }, 320, 480);
    let other = 0;
    for (let i = 0; i < now.length; i += 4) if (now[i] !== next[i] || now[i + 1] !== next[i + 1] || now[i + 2] !== next[i + 2]) other++;
    expect(other / (now.length / 4)).toBeLessThan(.002);
  });

  it('refuses names it does not know', () => {
    expect(() => landSquareKey({ ...town, ground: () => 'marble' })).toThrow('unknown_ground:marble');
    expect(() => landSquareKey({ ...town, water: () => 'thin' })).toThrow('unknown_water:thin');
    expect(() => landSquareKey({ ...town, path: () => 'green.gold' })).toThrow('unknown_path:green.gold');
  });

  it('keeps ground, water and path of one height off the other', () => {
    const level = (x: number, y: number): number => x >= 5 && x < 11 && y >= 5 && y < 11 ? 1 : 0;
    const low: LandSquareInput = { x0: 0, y0: 0, ground: () => 'desert' }, high: LandSquareInput = { ...low, ground: () => 'snow' };
    const hill = paintLandSquare({ ...low, ground: (x, y) => level(x, y) ? 'snow' : 'desert', level })!;
    const [sand, snow] = [paintLandSquare(low)!, paintLandSquare(high)!];
    const tile = (painted: PaintedGround, x: number, y: number): Buffer => {
      const piece = painted.pieces.find(one => x >= one.x && y >= one.y && x < one.x + one.w && y < one.y + one.h)!;
      const left = (piece.sheetX + x - piece.x) * 32, top = (piece.sheetY + y - piece.y) * 32;
      return Buffer.concat(Array.from({ length: 32 }, (_, j) => Buffer.from(painted.data.buffer, ((top + j) * painted.width + left) * 4, 128)));
    };
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) expect(tile(hill, x, y).equals(tile(level(x, y) ? snow : sand, x, y)), `${x},${y}`).toBe(true);
  });
});
