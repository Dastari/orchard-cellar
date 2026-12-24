import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { paintSeaSquare, sameSeaShape, SEA_PAINTER_VERSION, seaOfMap, seaSquareKey, type PaintedSea, type SeaSquareInput } from './index.js';
import { run, type GoldenSea } from './sea/golden.mjs';

const golden = JSON.parse(readFileSync(new URL('./sea/golden.json', import.meta.url), 'utf8')) as readonly GoldenSea[];
const SIZE = 64;
/** Sand in the west, up to tile 5, and all else sea. `more`: tiles of grass. */
function coast(more: readonly (readonly [number, number])[] = [], at: readonly [number, number] = [0, 0]): SeaSquareInput {
  const kind = (x: number, y: number): string => more.some(([a, b]) => a === x && b === y) ? 'grass' : x < 6 && x > -40 ? 'sand' : 'sea';
  const sea = seaOfMap({ w: SIZE, h: SIZE, wet: i => kind(i % SIZE, Math.floor(i / SIZE)) === 'sea', sand: i => kind(i % SIZE, Math.floor(i / SIZE)) === 'sand', climate: () => null });
  return { x0: at[0], y0: at[1], kind, ...sea };
}
const pixel = ({ sea: { pieces, data, width } }: PaintedSea, x: number, y: number): readonly number[] | null => {
  const a = Math.floor(x / 32), b = Math.floor(y / 32), piece = pieces.find(one => a >= one.x && b >= one.y && a < one.x + one.w && b < one.y + one.h);
  if (piece === undefined) return null;
  const at = (((piece.sheetY + b - piece.y) * 32 + y % 32) * width + (piece.sheetX + a - piece.x) * 32 + x % 32) * 4;
  return [...data.subarray(at, at + 4)];
};
const light = (colour: readonly number[]): number => colour[0]! + colour[1]! + colour[2]!;

describe('sea painter', () => {
  it.each(golden.map(entry => [entry.name, entry] as const))('paints %s to the pixel as before', (_name, entry) => { expect(run([entry])).toEqual([entry.hash]); });

  it('uses no function that browsers round in their own way', () => {
    for (const name of ['square', 'fields']) {
      const text = readFileSync(new URL(`./sea/${name}.mjs`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g), name).toBeNull();
    }
  });

  it('covers the water, leaves the land clear, and grows darker with the way from land', () => {
    const painted = paintSeaSquare(coast())!;
    expect(painted.key).toBe(seaSquareKey(coast()));
    expect(pixel(painted, 40, 100)?.[3] ?? 0).toBe(0);
    const colours = [8, 10, 15].map(tile => pixel(painted, tile * 32 + 16, 200)!);
    expect(colours.map(colour => colour[3])).toEqual([255, 255, 255]);
    expect(colours.map(light)).toEqual(colours.map(light).sort((a, b) => b - a));
    // Only the tiles beside the beach are told the way to it, and that the shore is sand.
    const { shore } = painted;
    expect(shore!.pieces.every(({ x, w }) => x >= 5 && x + w <= 9)).toBe(true);
    const reds = [...new Set(shore!.data.filter((_, at) => at % 4 === 0))].filter(value => value > 0);
    expect([Math.min(...reds), Math.max(...reds)]).toEqual([65, 96]);
  });

  it('joins its neighbours without a seam', () => {
    // The same pixel columns, once at the end of one square and once painted as part of the next, differ no more than two neighbours within a square do.
    const left = paintSeaSquare(coast())!, right = paintSeaSquare(coast([], [16, 0]))!;
    let across = 0, inside = 0;
    for (let y = 0; y < 512; y += 1) { if (String(pixel(left, 511, y)) !== String(pixel(right, 0, y))) across += 1; if (String(pixel(left, 509, y)) !== String(pixel(left, 510, y))) inside += 1; }
    expect(Math.abs(across - inside)).toBeLessThan(40);
  });

  it('has sixteen names for the whole deep sea', () => {
    const open: Omit<SeaSquareInput, 'x0' | 'y0'> = { kind: () => 'sea', ...seaOfMap({ w: 1, h: 1, wet: () => true, sand: () => false, climate: () => null }) }, names = new Set<string>();
    for (let y = -6; y < 6; y += 1) for (let x = -6; x < 6; x += 1) names.add(seaSquareKey({ ...open, x0: x * 16, y0: y * 16 })!);
    expect(names.size).toBe(16);
    expect(seaSquareKey({ ...open, x0: 0, y0: 0 })).toBe(seaSquareKey({ ...open, x0: 64, y0: -128 }));
  });

  it('names a square by all it reads, in two halves: the shape of the water, and its colours', () => {
    const name = seaSquareKey(coast())!, far = seaSquareKey(coast([[24, 8]]))!, near = seaSquareKey(coast([[12, 8]]))!;
    expect(name).toMatch(/^[0-9a-f]{16}\.[0-9a-f]{16}$/);
    expect([far === name, sameSeaShape(far, name)]).toEqual([false, true]);
    expect([near === name, sameSeaShape(near, name)]).toEqual([false, false]);
    expect(seaSquareKey(coast(), SEA_PAINTER_VERSION + 1)).not.toBe(name);
  });

  it('stays off land and off heights, and is not there without water', () => {
    expect(seaSquareKey({ ...coast(), kind: () => 'grass' })).toBeNull();
    const cliff = paintSeaSquare({ ...coast(), level: x => x > 9 ? 1 : 0 })!;
    expect(cliff.sea.pieces.every(({ x, w }) => x + w <= 10)).toBe(true);
    // The water breaks along the foot of the cliff, and it is not sand there.
    const foot = cliff.shore!.pieces.find(({ x, w }) => x + w === 10)!, at = ((foot.sheetY * 32 + 16) * 512 + (foot.sheetX + foot.w) * 32 - 6) * 4;
    expect(cliff.shore!.data[at]! % 64).toBeGreaterThan(0);
    expect(cliff.shore!.data[at]).toBeLessThan(33);
  });
});
