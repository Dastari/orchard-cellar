import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paintGroundSquare, paintSeaSquare, sameSeaShape, seaOfMap, seaSquareKey, type PaintedSea, type SeaSquareInput } from './index.js';
import { unpackSquare } from './pack.js';
import { fall, hash, kind, level, SIZE, SQUARES, under } from './sea/fresh-golden.mjs';
import { DRY, freshWays, MOUTH } from './sea/ways.mjs';

const file = new URL('./sea/fresh-golden.json', import.meta.url), SIDE = 512;
const OUTSIDE = (x: number, y: number): boolean => x < 0 || y < 0 || x >= SIZE || y >= SIZE;
interface Map { readonly kind: (x: number, y: number) => string; readonly climate?: string | undefined; readonly heights?: boolean }
/** The made-up map as its reader hands it to the painter. `kind`: another ground here and there. */
function square(x0: number, y0: number, { kind: ground = kind, climate, heights = true }: Partial<Map> = {}): SeaSquareInput {
  const at = (x: number, y: number): string => OUTSIDE(x, y) ? 'sea' : ground(x, y), tile = <V>(f: (x: number, y: number) => V) => (i: number): V => f(i % SIZE, Math.floor(i / SIZE));
  const height = (x: number, y: number): number => !heights || OUTSIDE(x, y) ? 0 : level(x, y);
  const water = seaOfMap({ w: SIZE, h: SIZE, wet: tile((x, y) => at(x, y) === 'sea'), fresh: tile((x, y) => at(x, y) === 'fresh' && !fall(x, y)), fall: tile(fall), under: tile(under), level: tile(height), sand: tile((x, y) => at(x, y) === 'sand'), climate: () => climate ?? null });
  return { x0, y0, kind: at, level: height, ...water };
}
const golden = (process.env['FRESH_GOLDEN'] === 'write' ? {} : JSON.parse(readFileSync(file, 'utf8'))) as Record<string, string>;
const painted = new Map<string, PaintedSea>();
const paint = (name: string): PaintedSea => { const { x0, y0, climate } = SQUARES.find(one => one.name === name)!; if (!painted.has(name)) painted.set(name, paintSeaSquare(square(x0, y0, { climate }))!); return painted.get(name)!; };
const alpha = (data: Uint8ClampedArray, x: number, y: number): number => data[(y * SIDE + x) * 4 + 3]!;

describe('painter of lakes and rivers', () => {
  it.each(SQUARES.map(({ name }) => name))('paints the %s to the pixel as before', name => {
    const { sea, shore } = paint(name), found = hash(sea.data) + (shore === null ? '' : hash(shore.data));
    if (process.env['FRESH_GOLDEN'] === 'write') { golden[name] = found; writeFileSync(file, `${JSON.stringify(golden, null, 1)}\n`); }
    expect(found).toBe(golden[name]);
  });

  it('uses no function that browsers round in their own way', () => {
    for (const name of ['fresh', 'ways']) {
      const text = readFileSync(new URL(`./sea/${name}.mjs`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), name).toBeNull();
    }
  });

  it.each([['fall into the river', false], ['mouth', false], ['bridge', true]])('leaves no hole and nothing of the old blue at the %s, and stays off the bank (paths beside it: %s)', (name, paths) => {
    // Beside a path no reeds grow, and where none stand the water has to close.
    const quiet = (x: number, y: number): boolean => paths && kind(x, y) === 'grass' && y % 2 === 0;
    const { x0, y0 } = SQUARES.find(one => one.name === name)!, input = square(x0, y0), water = unpackSquare((paths ? paintSeaSquare({ ...input, quiet })! : paint(name)).sea), land = unpackSquare(paintGroundSquare({ x0, y0, kind: input.kind, level: input.level!, quiet })!);
    let holes = 0, old = 0, brown = 0;
    for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) {
      const at = (y * SIDE + x) * 4, [r, g, b] = land.subarray(at, at + 3) as unknown as [number, number, number], bare = alpha(water, x, y) === 0;
      if (alpha(land, x, y) === 0 && bare) holes += 1;
      // The dark blue of the old water. No flower has it.
      if (alpha(land, x, y) > 0 && bare && r < 20 && g < 125 && b > 100) old += 1;
      if (alpha(land, x, y) > 0 && !bare && r > b + 40) brown += 1;
    }
    expect({ holes, old, brown }).toEqual({ holes: 0, old: 0, brown: 0 });
  });

  it('runs on into the next square', () => {
    const above = unpackSquare(paint('fall into the river').sea), below = unpackSquare(paint('bridge').sea);
    let across = 0, inside = 0, wet = 0;
    const colour = (data: Uint8ClampedArray, x: number, y: number): string => String(data.subarray((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4));
    for (let x = 0; x < SIDE; x += 1) { if (alpha(above, x, 511) > 0) wet += 1; if (colour(above, x, 511) !== colour(below, x, 0)) across += 1; if (colour(above, x, 509) !== colour(above, x, 510)) inside += 1; }
    expect(wet).toBeGreaterThan(60);
    expect(Math.abs(across - inside)).toBeLessThan(25);
  });

  it('gives a river no surf, and lets it run out into the sea', () => {
    const { sea, shore } = paint('mouth'), data = unpackSquare(sea), edge = unpackSquare(shore!), at = (x: number, y: number): readonly number[] => [...data.subarray((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3)];
    // The river runs from tile 27 to 29, and the sea begins with row 52.
    const middle = (28 - 16) * 32 + 16, river = at(middle, 40), far = at(middle, 500);
    for (let y = 0; y < 90; y += 1) expect(edge[(y * SIDE + middle - 40) * 4]).toBe(0);
    expect(river[1]! - river[2]!).toBeGreaterThan(far[1]! - far[2]!);
    // In between lie steps, and no line across the water.
    let most = 0;
    for (let y = 60; y < 400; y += 1) most = Math.max(most, Math.abs(at(middle, y)[2]! - at(middle, y + 1)[2]!));
    expect(most).toBeLessThan(40);
  });

  it('names a lake too, and tells its shape from its colours', () => {
    const name = seaSquareKey(square(16, 0))!, dry = (x: number, y: number): string => kind(x, y) === 'fresh' ? 'grass' : kind(x, y);
    expect(seaSquareKey(square(16, 0, { kind: dry }))).toBeNull();
    // The river is closed far below: the lake keeps its shape, and its current changes. An island in it is another shape.
    const shut = seaSquareKey(square(16, 16, { kind: (x, y) => y > 38 && y < 44 && kind(x, y) === 'fresh' ? 'grass' : kind(x, y) }))!, open = seaSquareKey(square(16, 16))!;
    expect([shut === open, sameSeaShape(shut, open)]).toEqual([false, true]);
    expect(sameSeaShape(seaSquareKey(square(16, 0, { kind: (x, y) => x === 24 && y === 12 ? 'grass' : kind(x, y) }))!, name)).toBe(false);
    // Beside a path the reeds go, so the water is another shape.
    expect(sameSeaShape(seaSquareKey({ ...square(16, 0), quiet: x => x > 28 })!, name)).toBe(false);
  });

  it('leaves alone what another painter shows as its own water', () => {
    const still = (x: number): boolean => x > 24, data = unpackSquare(paintSeaSquare({ ...square(16, 0), still })!.sea);
    expect([alpha(data, (24 - 16) * 32 + 16, 12 * 32 + 16), alpha(data, (25 - 16) * 32 + 16, 12 * 32 + 16)]).toEqual([255, 0]);
  });

  it('leaves the sea as it was where no river is near', () => {
    const plain = ({ x0, y0, kind: ground, level: height, depth, sand, climate }: SeaSquareInput): SeaSquareInput => ({ x0, y0, kind: ground, level: height!, depth, sand, climate });
    const near = square(48, 48), sea = square(48, 48, { kind: (x, y) => kind(x, y) === 'fresh' ? 'grass' : kind(x, y) });
    expect(seaSquareKey(sea)).toBe(seaSquareKey(plain(sea)));
    expect(seaSquareKey(near)).toBe(seaSquareKey(plain(near)));
  });
});

describe('the current of a map', () => {
  const ways = (picture: readonly string[]) => { const w = picture[0]!.length, is = (mark: string) => (i: number): boolean => picture[Math.floor(i / w)]![i % w] === mark; return freshWays({ w, h: picture.length, wet: is('~'), sea: is('S'), fall: is('F'), under: is('=') }); };
  const land = '............';
  it('runs to the sea, also below a bridge, and is quick where it is narrow', () => {
    const { flow, mouth } = ways([land, '.~~~~~~~~~~.', '.~~~~~~~~~~.', '.~~~~~~~~~~.', '.....~~.....', '.....==.....', ...Array<string>(4).fill('.....~~.....'), 'SSSSSSSSSSSS', ...Array<string>(9).fill('SSSSSSSSSSSS')]);
    expect(flow(11, 16)[1]).toBeGreaterThan(.2);
    expect(Math.abs(flow(4, 3)[0]) + Math.abs(flow(4, 3)[1])).toBeLessThan(flow(11, 16)[1]);
    expect([mouth(5, 9), mouth(5, 10), mouth(5, 6), mouth(0, 5)]).toEqual([-.5, .5, -3.5, DRY]);
  });
  it('stands still in a pond, and runs off at the end of a river that just stops', () => {
    const pond = ways([land, '..~~~~~~....', '..~~~~~~....', '..~~~~~~....', land]);
    for (let y = 0; y < 10; y += 1) for (let x = 0; x < 24; x += 1) expect(pond.flow(x, y)).toEqual([0, 0]);
    expect(pond.mouth(3, 2)).toBe(-MOUTH);
    const arm = ways([land, '.~~~~~~.....', '.~~~~~~.....', '.~~~~~~.....', ...Array<string>(26).fill('...~~.......'), land]);
    expect(arm.flow(7, 40)[1]).toBeGreaterThan(0);
  });
  it('falls down a cliff and goes on below', () => {
    const { flow } = ways([land, '.~~~~~~~~~~.', '.~~~~~~~~~~.', '....FF......', ...Array<string>(8).fill('....~~......'), '............']);
    expect(flow(8, 5)[1]).toBeGreaterThan(0);
  });
});
