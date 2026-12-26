import { describe, expect, it } from 'vitest';
import { CLOUD_HEIGHT, CLOUD_KINDS, CLOUD_WIDTH, PUDDLE_HEIGHT, PUDDLE_SHAPES, PUDDLE_SIZES, PUDDLE_WIDTH, WET_RING, WET_SQUARE, WetTile, paintCloud, paintPuddles, paintWetGround, paintWetRoof, puddleSize } from './weather-paint.js';

const SIZE = 256, TILE = SIZE / WET_SQUARE;
const COLOURS: Readonly<Record<number, readonly [number, number, number]>> = { [WetTile.Dry]: [40, 10, 10], [WetTile.Soft]: [80, 140, 60], [WetTile.Hard]: [170, 130, 90], [WetTile.Water]: [50, 100, 170], [WetTile.Fire]: [250, 120, 30] };
/** A square with a path from north to south, water in the east and a dry corner. `paint` says what the picture shows, which may bulge over the tiles. */
function square(paint: (x: number, y: number) => number) {
  const tiles = new Uint8Array(WET_RING * WET_RING), pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < WET_RING; y += 1) for (let x = 0; x < WET_RING; x += 1) { const tx = x - 1, ty = y - 1; tiles[y * WET_RING + x] = tx < 2 && ty < 2 ? WetTile.Dry : tx >= 13 ? WetTile.Water : tx >= 4 && tx < 10 ? WetTile.Hard : WetTile.Soft; }
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) { const [r, g, b] = COLOURS[paint(x, y)]!, speck = (x * 7 + y * 13) % 11 === 0 ? -24 : 0; pixels.set([r + speck, g + speck, b + speck, 255], (y * SIZE + x) * 4); }
  return { pixels, size: SIZE, squareX: 3, squareY: 5, tiles, open: new Uint8Array(WET_SQUARE * WET_SQUARE).fill(1) };
}
const plain = (x: number, y: number): number => x < 2 * TILE && y < 2 * TILE ? WetTile.Dry : x >= 13 * TILE ? WetTile.Water : x >= 4 * TILE && x < 10 * TILE ? WetTile.Hard : WetTile.Soft;
const alpha = (pixels: Uint8ClampedArray, x: number, y: number): number => pixels[(y * SIZE + x) * 4 + 3]!;

describe('the wet ground of a square', () => {
  it('darkens a path more than a meadow, and neither water nor dry ground', () => {
    const { pixels } = paintWetGround(square(plain));
    expect(alpha(pixels, 8, 8)).toBe(0); expect(alpha(pixels, 14 * TILE, 100)).toBe(0);
    expect(alpha(pixels, 40, 100)).toBe(38);
    for (let y = 40; y < 200; y += 7) expect([50, 78]).toContain(alpha(pixels, 7 * TILE, y));
  });
  it('follows the painted edge of the path and not the tiles', () => {
    // The picture of the path goes half a tile further than its tiles.
    const { pixels } = paintWetGround(square((x, y) => x >= 10 * TILE && x < 10 * TILE + 7 ? WetTile.Hard : plain(x, y)));
    expect(alpha(pixels, 10 * TILE + 4, 120)).toBeGreaterThanOrEqual(50); expect(alpha(pixels, 10 * TILE + 12, 120)).toBe(38);
  });
  it('leaves the glow of lava alone, up to its painted edge', () => {
    const order = square((x, y) => x >= 4 * TILE && x < 10 * TILE + 5 ? WetTile.Fire : plain(x, y));
    for (let n = 0; n < order.tiles.length; n += 1) if (order.tiles[n] === WetTile.Hard) order.tiles[n] = WetTile.Fire;
    const { pixels, puddles } = paintWetGround(order);
    expect([alpha(pixels, 7 * TILE, 120), alpha(pixels, 10 * TILE + 2, 120), alpha(pixels, 10 * TILE + 12, 120)]).toEqual([0, 0, 38]); expect(puddles).toEqual([]);
    // Ash in a tile of lava gets as wet as the ash beside it.
    const ash = square(() => WetTile.Hard); ash.tiles.fill(WetTile.Fire); expect(alpha(paintWetGround(ash).pixels, 100, 100)).toBeGreaterThanOrEqual(50);
  });
  it('is the same every time, for all players', () => { expect(paintWetGround(square(plain))).toEqual(paintWetGround(square(plain))); });
});

describe('puddles', () => {
  it('lie as a whole on open path, away from its edge and apart from each other', () => {
    let seen = 0;
    for (let squareX = 0; squareX < 12; squareX += 1) {
      const { puddles } = paintWetGround({ ...square(plain), squareX }), left = squareX * 512, top = 5 * 512;
      for (const [n, { x, y, rank, shape }] of puddles.entries()) {
        seen += 1;
        expect(x - left).toBeGreaterThanOrEqual(4 * 32 + 29); expect(x - left).toBeLessThanOrEqual(10 * 32 - 29);
        expect(y - top - PUDDLE_HEIGHT / 2).toBeGreaterThanOrEqual(0); expect(y - top + PUDDLE_HEIGHT / 2).toBeLessThanOrEqual(512);
        expect(rank).toBeGreaterThanOrEqual(0); expect(rank).toBeLessThan(1); expect(shape).toBeLessThan(PUDDLE_SHAPES);
        for (const other of puddles.slice(n + 1)) expect(Math.abs(other.x - x) >= 90 || Math.abs(other.y - y) >= 54).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(12);
  });
  it('are nowhere where something stands', () => {
    const closed = square(plain); closed.open.fill(0);
    expect(paintWetGround(closed).puddles).toEqual([]);
    // One closed tile in the middle of each square of four keeps them all away.
    const some = square(plain); for (let y = 0; y < WET_SQUARE; y += 1) for (let x = 0; x < WET_SQUARE; x += 1) if ((x & 1) === 0) some.open[y * WET_SQUARE + x] = 0;
    expect(paintWetGround(some).puddles).toEqual([]);
  });
  it('come one after the other and grow, and go the other way round', () => {
    const sizes = Array.from({ length: 101 }, (_, n) => puddleSize({ rank: .3 }, n / 100));
    expect(sizes[0]).toBe(-1); expect(sizes[20]).toBe(-1); expect(sizes[100]).toBe(PUDDLE_SIZES - 1);
    expect(sizes.every((one, n) => n === 0 || one >= sizes[n - 1]!)).toBe(true);
    expect(puddleSize({ rank: 0 }, 0)).toBe(-1); expect(puddleSize({ rank: .9 }, .62)).toBe(-1);
  });
  it('have whole colours, a room of their own on the sheet, and get larger', () => {
    const { width, pixels } = paintPuddles();
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0 && pixels[i] !== 255) throw new Error('half see-through');
    for (let shape = 0; shape < PUDDLE_SHAPES; shape += 1) { let before = -1; for (let grown = 0; grown < PUDDLE_SIZES; grown += 1) {
      let area = 0;
      for (let y = 0; y < PUDDLE_HEIGHT; y += 1) for (let x = 0; x < PUDDLE_WIDTH; x += 1) if (pixels[((grown * PUDDLE_HEIGHT + y) * width + shape * PUDDLE_WIDTH + x) * 4 + 3] === 255) { area += 1; if (x === 0 || y === 0 || x === PUDDLE_WIDTH - 1 || y === PUDDLE_HEIGHT - 1) throw new Error('cut off'); }
      // The first step of a puddle may be nothing at all yet.
      expect(area).toBeGreaterThan(before); before = area;
    } expect(before).toBeGreaterThan(500); }
  });
});

describe('a wet roof', () => {
  /** A red roof over a white wall, a chimney of another red on it, and nothing round it. */
  const width = 80, height = 80, pixels = new Uint8ClampedArray(width * height * 4);
  const what = (x: number, y: number): readonly number[] | null => x < 8 || x >= 72 || y < 8 ? null : x >= 50 && x < 60 && y < 24 ? [150, 90, 80] : y < 40 ? ((x + y) % 5 === 0 ? [120, 40, 30] : [170, 60, 50]) : y < 72 ? [230, 220, 200] : null;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const colour = what(x, y); if (colour) pixels.set([...colour, 255], (y * width + x) * 4); }
  const wet = (within?: readonly (readonly [number, number, number, number])[]) => paintWetRoof({ pixels, width, height, density: 2, spots: [[10, 10, 10, 6]], within });
  const at = (made: { readonly pixels: Uint8ClampedArray }, x: number, y: number): number => made.pixels[(y * width + x) * 4 + 3]!;
  it('is the roof with all that has its colours, but no wall, no chimney and no air', () => {
    const roof = wet();
    expect([at(roof, 12, 30), at(roof, 68, 36), at(roof, 40, 12)]).toEqual([62, 62, 62]);
    expect([at(roof, 40, 60), at(roof, 55, 14), at(roof, 2, 2), at(roof, 40, 76)]).toEqual([0, 0, 0, 0]);
  });
  it('ends where it is told to end', () => { const roof = wet([[0, 0, 20, 40]]); expect([at(roof, 20, 30), at(roof, 60, 34)]).toEqual([62, 0]); });
  it('says where drops land', () => {
    const { landing } = wet(); expect(landing.length).toBeGreaterThan(4);
    for (let n = 0; n < landing.length; n += 2) expect(at(wet(), landing[n]! * 2, landing[n + 1]! * 2)).toBe(62);
  });
});

it('paints clouds in three steps that end inside their picture', () => {
  for (let kind = 0; kind < CLOUD_KINDS; kind += 1) {
    const { pixels } = paintCloud(kind), steps = new Set<number>();
    for (let y = 0; y < CLOUD_HEIGHT; y += 1) for (let x = 0; x < CLOUD_WIDTH; x += 1) { const dark = pixels[(y * CLOUD_WIDTH + x) * 4 + 3]!; steps.add(dark); if (dark > 0 && (x === 0 || y === 0 || x === CLOUD_WIDTH - 1 || y === CLOUD_HEIGHT - 1)) throw new Error('a straight edge'); }
    expect([...steps].sort((a, b) => a - b)).toEqual([0, 85, 170, 255]);
  }
});
