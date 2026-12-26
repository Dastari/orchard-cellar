import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasFrame, LoadedAsset } from '@orchard/ui';
import { HOUSE_ROOFS, HOUSES_WITHOUT_WET_ROOF } from './house-roofs.js';
import { RainFall } from './rain-fall.js';
import type { WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import type { WeatherPainter } from './wet-land.js';
import { WetSkins, setWetSkins, wetKindOf, wetSkinsOf } from './wet-skins.js';

const RAIN = { force: 1, amount: 1, wet: 1, pools: 1 }, FRAME = { x: 0, y: 0, width: 16, height: 16 } as AtlasFrame;
const paper = () => { const canvas = { width: 0, height: 0 }, context = { canvas, drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: '', imageSmoothingEnabled: true, globalCompositeOperation: '' }; return Object.assign(canvas, { getContext: () => context }) as unknown as HTMLCanvasElement; };
const picture = (name: string): LoadedAsset => ({ name, image: { width: 16, height: 16 } }) as unknown as LoadedAsset;
const screen = () => { const alphas: number[] = []; return { alphas, context: { globalAlpha: 1, drawImage(this: { globalAlpha: number }) { alphas.push(this.globalAlpha); } } as unknown as CanvasRenderingContext2D }; };
function skins(roof: WeatherPainter['roof'] = async () => null) {
  const painter: WeatherPainter = { roof, ground: async () => null, puddles: async () => null, cloud: async () => null };
  return new WetSkins(painter, new RainFall(null, paper), paper);
}

it('names only houses that there are', () => {
  for (const name of Object.keys(HOUSE_ROOFS)) expect(['buildings', 'props'].some(folder => existsSync(new URL(`../../assets/${folder}/${name}.sprite.json`, import.meta.url))), name).toBe(true);
});
it('knows of every house in one picture whether its roof gets wet', () => {
  const houses = readdirSync(new URL('../../assets/buildings/', import.meta.url)).filter(file => /^building_.*\.sprite\.json$/.test(file)).map(file => file.slice(0, -'.sprite.json'.length));
  expect(houses.length).toBeGreaterThan(40);
  // A new house: give its roof some spots in HOUSE_ROOFS, or say in HOUSES_WITHOUT_WET_ROOF why it has none.
  expect(houses.filter(name => (name in HOUSE_ROOFS) === (name in HOUSES_WITHOUT_WET_ROOF))).toEqual([]);
  expect(Object.keys(HOUSES_WITHOUT_WET_ROOF).filter(name => !houses.includes(name))).toEqual([]);
});
it('knows a house, the tiles of a roof and planks by their names, and nothing else', () => {
  expect(wetKindOf('building_cf_barn')).toBe('house'); expect(wetKindOf('prop_bridge_deck_oak')).toBe('floor');
  for (const name of ['prop_oak_tree', 'tile_cf_grass', 'building_not_there', 'prop_star_tower_door']) expect(wetKindOf(name), name).toBe(null);
});

describe('the wet of things', () => {
  it('lies right over the picture, comes slowly and is made once', () => {
    const wet = skins(), { context, alphas } = screen(), deck = picture('prop_bridge_deck_oak');
    wet.begin(RAIN, 1, 0); wet.draw(context, deck, FRAME, 0, 0, 2, 1);
    wet.begin(RAIN, 1, 250); wet.draw(context, deck, FRAME, 0, 0, 2, 2); expect(alphas.at(-1)).toBeCloseTo(.5);
    wet.begin(RAIN, 1, 900); wet.draw(context, deck, FRAME, 0, 0, 2, 3); expect(alphas.at(-1)).toBe(1); expect(context.globalAlpha).toBe(1);
    expect(wet.count).toBe(1);
  });
  it('is nothing for trees, at night, or in dry weather', () => {
    const wet = skins(), { context, alphas } = screen();
    wet.begin(RAIN, 1, 0); wet.draw(context, picture('prop_oak_tree'), FRAME, 0, 0, 2, 1); expect(wet.count).toBe(0);
    wet.begin({ ...RAIN, amount: 0 }, 0, 0); expect(wet.active).toBe(false); wet.draw(context, picture('prop_bridge_deck_oak'), FRAME, 0, 0, 2, 1); expect(alphas).toEqual([]);
  });
  it('makes only a few new ones in a frame, and gives all back when it is dry', () => {
    const wet = skins(), { context } = screen();
    wet.begin(RAIN, 1, 0); for (let x = 0; x < 9; x += 1) wet.draw(context, picture('prop_bridge_deck_oak'), { ...FRAME, x: x * 16 }, 0, 0, 2, x);
    expect(wet.count).toBe(3); wet.begin(null, 1, 16); expect(wet.count).toBe(0);
  });
  it('waits for the roof of a house and closes what comes too late', async () => {
    const close = vi.fn(), wet = skins(async () => ({ image: {} as ImageBitmap, close, landing: [8, 8] })), { context, alphas } = screen(), barn = picture('building_cf_barn');
    wet.begin({ ...RAIN, amount: 0 }, 1, 0); wet.draw(context, barn, FRAME, 0, 0, 2, 1); expect(alphas).toEqual([]);
    await Promise.resolve(); await Promise.resolve();
    wet.begin({ ...RAIN, amount: 0 }, 1, 900); wet.draw(context, barn, FRAME, 0, 0, 2, 1); expect(alphas).toEqual([1]);
    wet.begin(null, 1, 901); expect(close).toHaveBeenCalledTimes(1);
    wet.begin(RAIN, 1, 1_000); wet.draw(context, barn, FRAME, 0, 0, 2, 1); wet.begin(null, 1, 1_001); await Promise.resolve(); await Promise.resolve();
    expect(close).toHaveBeenCalledTimes(2);
  });
  it('darkens the rock of a hill in the tone of the land it stands in, with one copy of its sheet', () => {
    const papers: HTMLCanvasElement[] = [], painter: WeatherPainter = { roof: async () => null, ground: async () => null, puddles: async () => null, cloud: async () => null };
    const wet = new WetSkins(painter, new RainFall(null, paper), () => { const one = paper(); papers.push(one); return one; }), { context, alphas } = screen(), at = { x: 0, y: 0, width: 16, height: 16 }, hard = vi.fn(() => true), green = paper(), ash = paper();
    wet.begin(RAIN, 1, 0); wet.wall(context, green, () => false, at, at); wet.wall(context, ash, hard, at, at);
    // One new sheet in a frame.
    expect(wet.count).toBe(1); wet.begin(RAIN, 1, 10); wet.wall(context, ash, hard, at, at);
    wet.begin(RAIN, 1, 600); wet.wall(context, green, () => false, at, at); wet.wall(context, ash, hard, { ...at, x: 16 }, at);
    expect(alphas).toEqual([0, 0, 1, 1]); expect(papers.length).toBe(2); expect(hard).toHaveBeenCalledTimes(1); expect(wet.count).toBe(2);
    expect(papers.map(one => (one.getContext('2d') as CanvasRenderingContext2D).fillStyle)).toEqual(['rgba(40,52,66,0.14901960784313725)', 'rgba(26,20,30,0.24313725490196078)']);
    wet.begin(null, 1, 700); expect(wet.count).toBe(0); wet.wall(context, green, () => false, at, at); expect(alphas.length).toBe(4);
  });
  it('darkens the tiles of a hill that has no painted picture, turf like turf and rock like rock', () => {
    const papers: HTMLCanvasElement[] = [], painter: WeatherPainter = { roof: async () => null, ground: async () => null, puddles: async () => null, cloud: async () => null };
    const wet = new WetSkins(painter, new RainFall(null, paper), () => { const one = paper(); papers.push(one); return one; }), { context, alphas } = screen(), cliff = picture('tile_cf_cliff'), at = { x: 0, y: 0, width: 32, height: 32 };
    wet.begin(RAIN, 1, 0); wet.tile(context, cliff, FRAME, false, at); wet.tile(context, cliff, FRAME, true, at); wet.tile(context, cliff, FRAME, false, at); expect(wet.count).toBe(2);
    expect(papers.map(one => (one.getContext('2d') as CanvasRenderingContext2D).fillStyle)).toEqual(['rgba(40,52,66,0.14901960784313725)', 'rgba(26,20,30,0.24313725490196078)']);
    wet.begin(RAIN, 1, 600); wet.tile(context, cliff, FRAME, true, at); expect(alphas.at(-1)).toBe(1); const drawn = alphas.length;
    wet.begin(RAIN, 0, 700); wet.tile(context, cliff, FRAME, true, at); expect(alphas.length).toBe(drawn);
  });
  it('is on every tile of a real hill, and on none in dry weather', async () => {
    const { recordingArt, recordingCanvasFactory, recordingGroundCache } = await import('./testing/draw-list-recorder.js'), { enqueueRaisedTerrainDepth } = await import('./raised-terrain-depth.js');
    const { bootstrapContentRegistry, runtimeTilesetResolver, SURVIVAL_BIOMES } = await import('@orchard/sim'), SIZE = 32, elevations = new Int16Array(SIZE * SIZE);
    for (let y = 10; y < 16; y += 1) for (let x = 6; x < 14; x += 1) elevations[y * SIZE + x] = 1;
    const terrain = { spaceId: 1, seed: 1, version: 1, width: SIZE, height: SIZE, biomes: new Uint8Array(SIZE * SIZE).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: new Uint8Array(SIZE * SIZE), horseJumpableTerrain: new Uint8Array(SIZE * SIZE), elevations,
      dirtTerraces: new Uint8Array(SIZE * SIZE), dirtCliffRoles: new Uint8Array(SIZE * SIZE), defaultCliffFamily: 'stone_1', tilesets: runtimeTilesetResolver(bootstrapContentRegistry().tilesets) } as unknown as TerrainArray;
    const art = recordingArt(), context = recordingCanvasFactory().create().getContext('2d') as CanvasRenderingContext2D, log = (context as unknown as { log: (string | number)[][] }).log;
    const wet = new WetSkins({ roof: async () => null, ground: async () => null, puddles: async () => null, cloud: async () => null }, new RainFall(null, paper), paper), tiles = (): readonly [number, number] => {
      log.length = 0; const items: WorldDepthItem[] = []; enqueueRaisedTerrainDepth(items, context, art, terrain, recordingGroundCache().cache, 0, 0, 1, 512, 512);
      for (const { tie, draw } of items) if (String(tie).startsWith('0-terrain')) draw();
      const drawn = log.filter(([what]) => what === 'drawImage'), wetOnes = drawn.filter(([, name]) => name === '?'); return [drawn.length - wetOnes.length, wetOnes.length];
    };
    const [dry, none] = tiles(); expect(dry).toBeGreaterThan(20); expect(none).toBe(0);
    setWetSkins(context, wet);
    let last: readonly [number, number] = [0, 0]; for (let n = 0; n < 12; n += 1) { wet.begin(RAIN, 1, n * 100); last = tiles(); }
    expect(last).toEqual([dry, dry]);
  });
  it('belongs to one canvas: other pictures of the same things stay dry', () => {
    const game = screen().context, book = screen().context, wet = skins(); setWetSkins(game, wet); expect(wetSkinsOf(game)).toBe(wet); expect(wetSkinsOf(book)).toBe(null);
  });
});
