import { createCanvas } from '@napi-rs/canvas';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { TerrainArray } from './terrain-array.js';
import { paintWetGround, WET_RING, WET_SQUARE, WetTile } from './weather-paint.js';
import { canvasRevision, markCanvasRevision } from './webgl/hooks.js';
import { ringHasRoom, splashesAt, WetLand, wetStrength, wetTileAt, wetTilesOf, type WeatherPainter, type WetLook, type WetPlace } from './wet-land.js';

const SIZE = 48, OPEN: WetPlace = { covered: () => false, closed: () => false };
const biomeIndex = (name: string): number => { const index = (SURVIVAL_BIOMES as readonly string[]).indexOf(name); if (index < 0) throw new Error(name); return index; };
function land(set: Readonly<Record<string, string>> = {}, parts: Readonly<Record<string, readonly { slot: string; family: string }[]>> = {}, high: readonly string[] = []): TerrainArray {
  const at = (key: string): number => { const [x, y] = key.split(',').map(Number); return y! * SIZE + x!; };
  const biomes = new Uint8Array(SIZE * SIZE).fill(biomeIndex('meadow')), elevations = new Int16Array(SIZE * SIZE);
  for (const [key, biome] of Object.entries(set)) biomes[at(key)] = biomeIndex(biome);
  for (const key of high) elevations[at(key)] = 1;
  return { spaceId: 0, seed: 1, version: 0, width: SIZE, height: SIZE, generator: 'debug_flat', biomes, blocked: new Uint8Array(0), horseJumpableTerrain: new Uint8Array(0), elevations,
    dirtTerraces: new Uint8Array(SIZE * SIZE), dirtCliffRoles: new Uint8Array(SIZE * SIZE), cellParts: new Map(Object.entries(parts).map(([key, list]) => [at(key), list])) } as unknown as TerrainArray;
}

describe('what gets wet', () => {
  it('knows meadow, path, water and what stays dry', () => {
    const terrain = land({ '3,3': 'paving', '4,3': 'water', '5,3': 'lava', '6,3': 'beach', '10,3': 'ridge' }, { '9,3': [{ slot: 'path:trodden', family: 'any' }], '7,3': [{ slot: 'path', family: 'village_mown' }], '8,3': [{ slot: 'surface', family: 'village_mown' }] });
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map(x => wetTileAt(terrain, x, 3))).toEqual([WetTile.Soft, WetTile.Hard, WetTile.Water, WetTile.Fire, WetTile.Hard, WetTile.Hard, WetTile.Soft, WetTile.Soft, WetTile.Soft]);
    expect([2, 3, 4, 5, 10, -1].map(x => splashesAt(terrain, x, 3))).toEqual([true, true, true, false, false, false]);
    expect(wetTileAt(terrain, -1, 3)).toBe(WetTile.Dry);
  });
  it('keeps the rings of the drops away from the bank', () => {
    const terrain = land({ '4,3': 'water', '5,3': 'water', '4,4': 'water', '5,4': 'water', '4,5': 'water', '5,5': 'water' });
    expect(ringHasRoom(terrain, 80, 72)).toBe(true); expect(ringHasRoom(terrain, 68, 72)).toBe(false); expect(ringHasRoom(terrain, 80, 52)).toBe(false); expect(ringHasRoom(terrain, 80, 92)).toBe(false);
  });
  it('leaves room for puddles only on open, level paths', () => {
    const paved: Record<string, string> = {}; for (let y = 2; y < 12; y += 1) for (let x = 2; x < 12; x += 1) paved[`${x},${y}`] = 'paving';
    const terrain = land({ ...paved, '14,14': 'beach' }, { '4,4': [{ slot: 'surface', family: 'village_deck' }], '20,20': [{ slot: 'path:trodden', family: 'any' }], '22,20': [{ slot: 'path:cobble', family: 'any' }] }, ['10,10']);
    const { tiles, open } = wetTilesOf(terrain, 0, 0, { covered: (x, y) => x === 2 && y === 2, closed: (x, y) => x === 6 && y === 6 }), free = (x: number, y: number): number => open[y * WET_SQUARE + x]!;
    expect(free(5, 5)).toBe(1); expect(free(4, 4)).toBe(0); expect(free(6, 6)).toBe(0); expect(free(1, 1)).toBe(0); expect(free(14, 14)).toBe(0);
    for (let y = 9; y <= 11; y += 1) for (let x = 9; x <= 11; x += 1) expect(free(x, y)).toBe(0);
    const further = wetTilesOf(terrain, 1, 1, OPEN).open; expect([further[4 * WET_SQUARE + 4], further[4 * WET_SQUARE + 6]]).toEqual([0, 1]);
    expect(tiles[3 * WET_RING + 3]).toBe(WetTile.Dry); expect(free(2, 2)).toBe(0);
  });
});

it('makes a night no darker', () => { expect(wetStrength({ wet: 1, day: 0 })).toBe(0); expect(wetStrength({ wet: 1, day: 1 })).toBe(1); expect(wetStrength({ wet: 0, day: 1 })).toBe(0); });

describe('the wet of the land', () => {
  const LOOK: WetLook = { wet: 1, pools: 1, day: 1, nowMs: 1_000, light: null }, terrain = land(), settled = async (): Promise<void> => { for (let n = 0; n < 6; n += 1) await Promise.resolve(); };
  const canvas = (): HTMLCanvasElement => ({}) as HTMLCanvasElement;
  function painter() {
    const closed: number[] = []; let made = 0;
    const self = { closed, ground: vi.fn(async () => { const n = made += 1; return { image: { width: 512 } as ImageBitmap, close: () => { closed.push(n); }, puddles: [{ x: 200, y: 200, rank: 0, shape: 0 }] }; }),
      roof: async () => null, puddles: vi.fn(async () => ({ image: { width: 1 } as ImageBitmap, close: () => {} })), cloud: async () => null };
    return self satisfies WeatherPainter & { closed: number[] };
  }
  const screen = () => { const alphas: number[] = []; return { alphas, context: { globalAlpha: 1, drawImage(this: { globalAlpha: number }) { alphas.push(this.globalAlpha); } } as unknown as CanvasRenderingContext2D }; };

  it('is ordered once for a square, a few at a time, and comes in slowly', async () => {
    const work = painter(), wet = new WetLand(work), here = canvas(), { context, alphas } = screen();
    wet.begin(LOOK, OPEN);
    expect(wet.order(terrain, 0, 0, here)).toBe(true); expect(wet.order(terrain, 0, 0, here)).toBe(false);
    expect(wet.order(terrain, 1, 0, canvas())).toBe(true); expect(wet.order(terrain, 2, 0, canvas())).toBe(false);
    expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(0);
    await settled(); expect(wet.busy).toBe(0); expect(wet.order(terrain, 0, 0, here)).toBe(false);
    wet.begin({ ...LOOK, nowMs: 1_250 }, OPEN); expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(1); expect(alphas.at(-1)).toBeCloseTo(.5);
    wet.begin({ ...LOOK, nowMs: 1_600 }, OPEN); expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(2); expect(alphas.at(-2)).toBe(1); expect(context.globalAlpha).toBe(1);
    expect([...wet.puddles(0, 0, 1, 1)].length).toBe(2);
  });
  it('is painted again when the ground was, and the old one stays until then', async () => {
    const work = painter(), wet = new WetLand(work), { context } = screen();
    wet.begin(LOOK, OPEN); wet.order(terrain, 0, 0, canvas()); await settled();
    wet.begin({ ...LOOK, nowMs: 3_000 }, OPEN); expect(wet.order(terrain, 0, 0, canvas())).toBe(true);
    expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(2); expect(work.closed).toEqual([]);
    await settled(); expect(work.closed).toEqual([1]); expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(2);
  });
  it('follows ground that is painted over in the same canvas, also while the first wet is on its way', async () => {
    const work = painter(), wet = new WetLand(work), here = canvas();
    markCanvasRevision(here, 1); wet.begin(LOOK, OPEN); expect(wet.order(terrain, 0, 0, here)).toBe(true); expect(wet.order(terrain, 0, 0, here)).toBe(false);
    markCanvasRevision(here, 2); expect(wet.order(terrain, 0, 0, here)).toBe(true); await settled();
    expect(work.closed).toEqual([1]); expect(wet.order(terrain, 0, 0, here)).toBe(false);
    markCanvasRevision(here, 3); expect(wet.order(terrain, 0, 0, here)).toBe(true); await settled(); expect(work.closed).toEqual([1, 2]);
  });
  it('is given back when the land is dry, also what comes too late', async () => {
    const work = painter(), wet = new WetLand(work), { context } = screen();
    wet.begin(LOOK, OPEN); wet.order(terrain, 0, 0, canvas()); await settled(); wet.order(terrain, 1, 0, canvas());
    wet.begin(null, OPEN); expect(wet.squareCount).toBe(0); await settled(); expect(work.closed).toEqual([1, 2]);
    expect(wet.draw(context, 0, 0, 0, 0, 2)).toBe(0); expect(wet.order(terrain, 0, 0, canvas())).toBe(false); expect(work.ground).toHaveBeenCalledTimes(2);
  });
  it('never keeps more than its room', async () => {
    const work = painter(), wet = new WetLand(work);
    for (let n = 0; n < 60; n += 1) { wet.begin({ ...LOOK, nowMs: 1_000 + n * 16 }, OPEN); wet.order(terrain, n, 0, canvas()); await settled(); }
    wet.begin({ ...LOOK, nowMs: 2_100 }, OPEN); expect(wet.squareCount).toBeLessThanOrEqual(48); expect(work.closed.length).toBe(60 - wet.squareCount);
  });
  it('goes without where a picture cannot be made, and does not ask for ever', async () => {
    const work = { ...painter(), ground: vi.fn(async () => null) }, wet = new WetLand(work), here = canvas();
    wet.begin(LOOK, OPEN); wet.order(terrain, 0, 0, here); await settled();
    expect(wet.order(terrain, 0, 0, here)).toBe(false); expect(wet.draw(screen().context, 0, 0, 0, 0, 2)).toBe(0);
  });

  it('stays as it is where the sea paints its foam into the ground', async () => {
    const work = painter(), wet = new WetLand(work), shore = canvas();
    markCanvasRevision(shore, 1); wet.begin(LOOK, OPEN); expect(wet.order(terrain, 0, 0, shore, true)).toBe(true); await settled();
    for (let wave = 2; wave < 40; wave += 1) { markCanvasRevision(shore, wave); wet.begin({ ...LOOK, nowMs: 1_000 + wave * 100 }, OPEN); expect(wet.order(terrain, 0, 0, shore, true)).toBe(false); await settled(); }
    expect(work.ground).toHaveBeenCalledTimes(1); expect(wet.over(0, 0, shore)).toBe(shore);
    // Ground that was painted anew is another canvas, and gets its own.
    expect(wet.order(terrain, 0, 0, canvas(), true)).toBe(true);
  });

  /** Real pictures: ground of many colours, partly see-through, and the wet that belongs to it. */
  async function real() {
    const SIZE = 512, plain = (): HTMLCanvasElement => createCanvas(SIZE, SIZE) as unknown as HTMLCanvasElement, copies: HTMLCanvasElement[] = [], grounds = [plain(), plain()];
    for (const [n, one] of grounds.entries()) {
      const paint = one.getContext('2d')!, image = paint.createImageData(SIZE, SIZE);
      for (let i = 0; i < SIZE * SIZE; i += 1) { image.data[i * 4] = (i * 7 + n * 50) % 256; image.data[i * 4 + 1] = (i >> 3) % 256; image.data[i * 4 + 2] = (i >> 9) % 256; image.data[i * 4 + 3] = i % 97 === 0 ? 0 : 255; }
      paint.putImageData(image, 0, 0); markCanvasRevision(one, 1);
    }
    const tiles = new Uint8Array(WET_RING * WET_RING).fill(WetTile.Soft); for (let y = 4; y < 12; y += 1) for (let x = 3; x < 14; x += 1) tiles[y * WET_RING + x] = WetTile.Hard;
    const { pixels } = paintWetGround({ size: SIZE, squareX: 0, squareY: 0, tiles, open: new Uint8Array(WET_SQUARE * WET_SQUARE), pixels: new Uint8ClampedArray(SIZE * SIZE * 4) });
    const wetted = plain(), paint = wetted.getContext('2d')!, image = paint.createImageData(SIZE, SIZE); image.data.set(pixels); paint.putImageData(image, 0, 0);
    const wet = new WetLand({ ...painter(), puddles: async () => null, ground: async () => ({ image: wetted as unknown as ImageBitmap, close: () => {}, puddles: [] }) }, () => { const made = createCanvas(1, 1) as unknown as HTMLCanvasElement; copies.push(made); return made; });
    const at = (look: Partial<WetLook>): void => { wet.begin({ ...LOOK, pools: 0, ...look }, OPEN); };
    at({}); for (const x of [0, 1]) wet.order(terrain, x, 0, grounds[x]!); await settled();
    /** The square on the screen; `apart`: the wet over the ground, as two pictures. */
    const shown = (apart: boolean, scale = 2): Uint8ClampedArray => {
      const page = createCanvas(256 * scale, 256 * scale) as unknown as HTMLCanvasElement, context = page.getContext('2d')!, ground = apart ? grounds[0]! : wet.over(0, 0, grounds[0]!);
      context.imageSmoothingEnabled = false; context.fillStyle = '#406020'; context.fillRect(0, 0, page.width, page.height); context.drawImage(ground, 0, 0, 256 * scale, 256 * scale);
      wet.draw(context, 0, 0, 0, 0, scale, ground !== grounds[0]); return context.getImageData(0, 0, page.width, page.height).data;
    };
    const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => { let most = 0; for (let i = 0; i < a.length; i += 1) most = Math.max(most, Math.abs(a[i]! - b[i]!)); return most; };
    return { wet, grounds, copies, at, shown, apart };
  }
  it('looks the same in one picture with the ground as in two', async () => {
    const { wet, grounds, at, shown, apart } = await real();
    at({ nowMs: 2_000 }); expect(wet.over(0, 0, grounds[0]!)).not.toBe(grounds[0]);
    for (const scale of [1, 2, 3, 4]) expect(apart(shown(false, scale), shown(true, scale))).toBe(0);
    // While it gets wetter or drier the picture may be a little behind, by less than anybody can see.
    at({ nowMs: 2_016, day: 1 - 1 / 130 }); expect(apart(shown(false), shown(true))).toBeLessThanOrEqual(1);
    at({ nowMs: 2_032, day: .6 }); expect(apart(shown(false), shown(true))).toBe(0);
  });
  it('mixes one square in a frame, and none again while nothing changes', async () => {
    const { wet, grounds, copies, at } = await real(), revision = (): number[] => copies.map(copy => canvasRevision(copy));
    const both = (): boolean[] => [0, 1].map(x => wet.over(x, 0, grounds[x]!) !== grounds[x]);
    at({ nowMs: 1_200 }); expect(both()).toEqual([false, false]);
    at({ nowMs: 2_000 }); expect(both()).toEqual([true, false]);
    at({ nowMs: 2_016 }); expect(both()).toEqual([true, true]);
    const made = revision(); for (let n = 0; n < 200; n += 1) { at({ nowMs: 2_032 + n * 16 }); expect(both()).toEqual([true, true]); }
    expect(revision()).toEqual(made); expect(copies.length).toBe(2);
    at({ nowMs: 5_300, day: .5 }); expect(both()).toEqual([true, false]); at({ nowMs: 5_316, day: .5 }); expect(both()).toEqual([true, true]); expect(copies.length).toBe(2);
    // Ground that was painted over does not show what it was before.
    markCanvasRevision(grounds[0]!, 2); at({ nowMs: 5_332, day: .5 }); expect(both()).toEqual([false, true]);
    at({ nowMs: 5_348, day: 0 }); expect(both()).toEqual([false, false]);
    // Given back. (This canvas takes a width of 0 for its smallest.)
    wet.begin(null, OPEN); for (const { width } of copies) expect(width).not.toBe(512);
  });
});
