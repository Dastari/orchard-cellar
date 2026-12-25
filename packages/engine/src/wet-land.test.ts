import { SURVIVAL_BIOMES } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { TerrainArray } from './terrain-array.js';
import { WET_RING, WET_SQUARE, WetTile } from './weather-paint.js';
import { markCanvasRevision } from './webgl/hooks.js';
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
});
