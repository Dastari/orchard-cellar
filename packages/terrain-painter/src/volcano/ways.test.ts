import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fnv } from '../ground/golden.mjs';
import { GROUND_WAYS, groundSquareKey, LAND_PATHS, landSquareKey, paintGroundSquare, paintLandSquare, waySample, type GroundSquareInput, type LandSquareInput } from '../index.js';
import { emberSquare } from './square.mjs';
import { overWays, WAYS } from './ways.mjs';

const SIDE = 512, T = 32;
type Way = (x: number, y: number) => string | null;
const flat = (): Uint8ClampedArray => { const data = new Uint8ClampedArray(SIDE * SIDE * 4); for (let at = 0; at < data.length; at += 4) data.set([64, 58, 60, 255], at); return data; };
/** A road from west to east that breaks up into a track, with a court in the south. */
const road: Way = (x, y) => y >= 10 && y <= 14 && x >= 3 && x <= 11 ? 'court' : (y === 5 || y === 6) ? (x < 6 ? 'oldroad' : 'ashway') : null;
/** Pixels of the map in which two pictures differ; the second one begins at tile x0, y0. */
function differ(a: Uint8ClampedArray, b: Uint8ClampedArray, x0: number, y0: number): number {
  let wrong = 0;
  for (let y = Math.max(0, y0) * T; y < Math.min(16, y0 + 16) * T; y++) for (let x = Math.max(0, x0) * T; x < Math.min(16, x0 + 16) * T; x++) {
    const p = (y * SIDE + x) * 4, q = ((y - y0 * T) * SIDE + x - x0 * T) * 4;
    if (a[p] !== b[q] || a[p + 1] !== b[q + 1] || a[p + 2] !== b[q + 2] || a[p + 3] !== b[q + 3]) wrong++;
  }
  return wrong;
}
/** Tiles that two pictures of one square do not share. */
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): ReadonlySet<string> => {
  const found = new Set<string>();
  for (let at = 0; at < a.length; at += 4) if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2]) found.add(`${at / 4 % SIDE >> 5},${Math.floor(at / 4 / SIDE) >> 5}`);
  return found;
};
const nearWay = (way: Way, x: number, y: number, reach: number): boolean => { for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) if (way(x + a, y + b) !== null) return true; return false; };
const river = (x: number, _y: number): string => x >= 6 && x <= 9 ? 'lava' : 'ash';

describe('ways of basalt and ash', () => {
  it('have one name in every list', () => {
    expect([...GROUND_WAYS]).toEqual([...WAYS]);
    expect(LAND_PATHS).toEqual(expect.arrayContaining(WAYS.map(name => `volcanic.${name}`)));
  });

  it('look the same whichever square paints them, over plain ground and over ash with lava', () => {
    const plain = overWays(flat(), 0, 0, road), bridge: Way = (x, y) => y >= 5 && y <= 7 ? 'court' : road(x, y), ember = emberSquare((x, y) => bridge(x, y) === null ? river(x, y) : 'ash', 0, 0, undefined, bridge);
    for (const [x0, y0] of [[7, 3], [-9, 5]] as const) {
      expect(differ(plain, overWays(flat(), x0, y0, road), x0, y0), `plain ${x0},${y0}`).toBe(0);
      expect(differ(ember, emberSquare((x, y) => bridge(x, y) === null ? river(x, y) : 'ash', x0, y0, undefined, bridge), x0, y0), `ember ${x0},${y0}`).toBe(0);
    }
  }, 120_000);

  it('show on each of their tiles and stay close to them', () => {
    const tiles = changed(flat(), overWays(flat(), 0, 0, road));
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (road(x, y) !== null) expect(tiles.has(`${x},${y}`), `${x},${y}`).toBe(true);
      if (!nearWay(road, x, y, 2)) expect(tiles.has(`${x},${y}`), `${x},${y}`).toBe(false);
    }
  });

  it('change neither name nor picture of a ground that has none', () => {
    const meadow: GroundSquareInput = { x0: 0, y0: 0, kind: () => 'grass' }, far: GroundSquareInput = { ...meadow, way: x => x === 40 ? 'court' : null };
    expect(groundSquareKey({ ...meadow, way: () => null })).toBe(groundSquareKey(meadow)); expect(groundSquareKey(far)).toBe(groundSquareKey(meadow));
    expect(fnv(paintGroundSquare(far)!.data)).toBe(fnv(paintGroundSquare(meadow)!.data));
    expect(new Set([meadow, ...WAYS.map((name): GroundSquareInput => ({ ...meadow, way: (_x, y) => y === 5 ? name : null }))].map(input => groundSquareKey(input))).size).toBe(4);
  });

  it('lie on every ground, and say so when a name is unknown', () => {
    const over = (kind: string, way?: Way) => paintGroundSquare({ x0: 0, y0: 0, kind: () => kind, ...(way === undefined ? {} : { way }) })!.data;
    for (const kind of ['grass', 'desert', 'ash']) expect(changed(over(kind), over(kind, road)).size, kind).toBeGreaterThan(20);
    expect(() => over('grass', () => 'gold')).toThrow(/unknown_way/u);
  });

  it('are laid by the painter of joined lands too', () => {
    const bare: LandSquareInput = { x0: 0, y0: 0, ground: () => 'ash' }, laid: LandSquareInput = { ...bare, path: (x, y) => { const name = road(x, y); return name === null ? null : `volcanic.${name}`; } };
    expect(landSquareKey(laid)).not.toBe(landSquareKey(bare));
    const tiles = changed(paintLandSquare(bare)!.data, paintLandSquare(laid)!.data);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (road(x, y) !== null) expect(tiles.has(`${x},${y}`), `${x},${y}`).toBe(true);
  });

  /** Mean lightness of the picture, 0 to 255. */
  const light = (data: Uint8ClampedArray): number => { let sum = 0; for (let at = 0; at < data.length; at += 4) sum += 0.2126 * data[at]! + 0.7152 * data[at + 1]! + 0.0722 * data[at + 2]!; return sum / (data.length / 4); };
  it('stay close to the ash in lightness', () => {
    const ash = light(emberSquare(() => 'ash', 0, 0));
    for (const name of WAYS) { const over = light(emberSquare(() => 'ash', 0, 0, undefined, () => name)) - ash; expect(over, name).toBeGreaterThan(3); expect(over, name).toBeLessThan(35); }
  }, 60_000);

  it('have a small picture for the brush', () => {
    const pictures = WAYS.map(name => waySample(name, 5, 3));
    for (const { width, height, data } of pictures) { expect([width, height]).toEqual([160, 96]); expect(data.length).toBe(160 * 96 * 4); }
    expect(new Set(pictures.map(({ data }) => fnv(data))).size).toBe(WAYS.length);
  });

  it('use no function that browsers round in their own way', () => {
    const seen = new Set<string>(), open = [new URL('./ways.mjs', import.meta.url).href, new URL('./square.mjs', import.meta.url).href];
    while (open.length > 0) {
      const file = open.pop()!; if (seen.has(file)) continue; seen.add(file);
      const text = readFileSync(new URL(file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), file).toBeNull();
      for (const [, next] of text.matchAll(/from '([^']+)'/g)) open.push(new URL(next!, file).href);
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});
