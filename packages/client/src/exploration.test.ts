import { chunkWindowForView, chunkWindowKey, chunkWindowTileBounds } from '@orchard/engine/chunk-terrain-window';
import { hasPreviewCamera, sightTileBounds } from './exploration-policy.js';
import { drawAnimatedTerrain, type AnimatedTerrainArt } from '@orchard/engine/animated-terrain';
import { DEEP_SEA_COLOR, setGroundPictures, setSeaPictures } from '@orchard/engine/ground-pictures';
import { NEW_MOON_NIGHT_AMBIENT } from '@orchard/engine/lighting';
import { createCanvas } from '@napi-rs/canvas';
import { terrainProjectedDepthAtFoot, type TerrainArray } from '@orchard/engine/terrain-sampling';
import { MAP_BIOME_IDS, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, TOWN_ALARM } from '@orchard/sim';
import { afterEach, expect, it, vi } from 'vitest';
import { Exploration, SightProjection, terrainSight, visibleGround, within, SIGHT_TILES } from './exploration.js';
import { ExplorationJournal } from './exploration-storage.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OverworldView } from './net/overworld-connection.js';
import type { TopsideMapRecords } from './topside-map-records.js';

const origin = { x: 32.5, y: 32.5 };
const homes: OverworldView['homesteads'] = new KeyedStore();
const land = (biome = 0, width = 96, originX = 0) =>
  ({ spaceId: TOPSIDE_SPACE_ID, width, height: 64, originX, biomes: new Uint8Array(width * 64).fill(biome) }) as unknown as TerrainArray;
const map = (house = false) =>
  ({
    prefabs: [
      {
        id: 'inn',
        width: 4,
        height: 5,
        tags: [],
        placements: [{ assetName: 'building_inn' }],
        pivot: { tileX: 0, tileY: 0 },
      },
    ],
    objects: house ? [{ prefabId: 'inn', enabled: true, tileX: 8, tileY: 32, quarterTurns: 0 }] : [],
    landmarks: [],
  }) as unknown as TopsideMapRecords;
afterEach(() => { vi.unstubAllGlobals(); setGroundPictures(null); setSeaPictures(true); });

it('decouples exploration only for camera overrides, including zero-valued axes', () => {
  expect(hasPreviewCamera(null)).toBe(false);
  expect(hasPreviewCamera({})).toBe(false);
  expect(hasPreviewCamera({ cameraX: 0 })).toBe(true);
  expect(hasPreviewCamera({ cameraY: 0 })).toBe(true);
});

it('uses circular sight and includes the exact boundary', () => {
  expect(within(origin, origin.x + SIGHT_TILES, origin.y)).toBe(true);
  expect(within(origin, origin.x + SIGHT_TILES, origin.y + 0.1)).toBe(false);
  expect(within(origin, origin.x + 18, origin.y + 18)).toBe(false);
});

it('uses the same projected rim for cliff actors and remembered ground on both sides of a plateau', () => {
  const elevations = new Uint8Array(96 * 64);
  elevations[32 * 96 + 32] = 2;
  const terrain = { ...land(), elevations } as unknown as TerrainArray;
  const px = origin.x * 16;
  const py = origin.y * 16;
  const depth = terrainProjectedDepthAtFoot(terrain, px, py);
  expect(depth).toBeGreaterThan(0);
  const sight = terrainSight(terrain, px, py, py - depth);
  const north = 32 - SIGHT_TILES - depth / 16;
  const south = 32 + SIGHT_TILES;
  expect(within(sight, origin.x, north + 0.5)).toBe(true);
  expect(within(sight, origin.x, north - 0.5)).toBe(false);
  expect(within(sight, origin.x, south + 0.5)).toBe(false);
  const memory = new Exploration(96, 64);
  const unknown = memory.color(32, north);
  memory.observe(sight, terrain, map(), homes);
  expect(memory.color(32, north)).not.toBe(unknown);
  expect(memory.color(32, south)).toBe(unknown);
});

it('drops actors, items, combat cues and even lingering speech immediately without touching authority rows', () => {
  const id = (name: string) => ({ toHexString: () => name });
  const pos = (x: number) => ({
    spaceId: TOPSIDE_SPACE_ID,
    x: x * TILE_SIZE_FIXED,
    y: 32.5 * TILE_SIZE_FIXED,
  });
  const actors = new KeyedStore<bigint, ReturnType<typeof pos> & { id: bigint }>();
  actors.set(1n, { id: 1n, ...pos(32) });
  actors.set(2n, { id: 2n, ...pos(57) });
  actors.set(3n, { id: 3n, ...pos(32), spaceId: TOPSIDE_SPACE_ID + 1 });
  const players = new KeyedStore();
  for (const [name, x] of [
    ['me', 60],
    ['near', 32],
    ['far', 58],
  ] as const)
    players.set(name, { identity: id(name), ...pos(x) });
  const speech = new KeyedStore();
  speech.set(1n, { id: 1n, ...pos(32), speakerNpcId: 1n });
  speech.set(2n, { id: 2n, ...pos(32), speaker: id('far') });
  const raw = {
    identityHex: 'me',
    players,
    npcs: actors,
    combatTargets: actors,
    worldItems: actors,
    projectiles: actors,
    worldSpeech: speech,
  } as unknown as OverworldView;
  const projection = new SightProjection();
  const visible = projection.project(raw, origin);
  for (const store of [
    visible.npcs,
    visible.combatTargets,
    visible.worldItems,
    visible.projectiles,
    visible.worldSpeech,
  ]) {
    expect(store.size).toBe(1);
    expect(store.get(1n)).toBeDefined();
  }
  expect(visible.players.get('me')).toBeDefined();
  expect(visible.players.get('near')).toBeDefined();
  expect(visible.players.get('far')).toBeUndefined();
  expect(projection.project(raw, origin).npcs).toBe(visible.npcs);
  actors.set(1n, { id: 1n, ...pos(80) });
  expect(projection.project(raw, origin).worldSpeech.size).toBe(0);
  expect(projection.project(raw, { x: 78, y: 32.5 }).npcs.size).toBe(2);
  expect(actors.size).toBe(3);
  expect(speech.size).toBe(2);
  // The alarm of the town bell reaches everybody, wherever they are and whatever they see.
  speech.set(3n, { id: 3n, x: 0, y: 0, spaceId: TOWN_ALARM.spaceId, kind: TOWN_ALARM.speech, speaker: id('world') });
  expect(projection.project(raw, origin).worldSpeech.get(3n)).toBeDefined();
});

it('keeps old terrain and buildings while away, refreshes on return and never explores missing chunks', () => {
  const memory = new Exploration(96, 64);
  const unknown = memory.color(8, 32);
  const initial = land(),
    records = map(true);
  memory.observe(origin, initial, records, homes);
  const roof = memory.color(8, 32),
    shore = memory.color(12, 32);
  expect(roof).not.toBe(shore);
  expect(shore).not.toBe(unknown);
  expect(memory.color(7, 32)).toBe(unknown);
  expect(memory.revision).toBe(1);
  memory.observe(origin, initial, records, homes);
  expect(memory.revision).toBe(1);
  memory.observe({ x: 75, y: 32 }, land(5, 10, 70), map(), homes);
  expect(memory.color(81, 32)).toBe(unknown);
  expect(memory.color(8, 32)).toBe(roof);
  expect(memory.color(12, 32)).toBe(shore);
  memory.observe(origin, land(5), map(), homes);
  expect(memory.color(8, 32)).not.toBe(roof);
  expect(memory.color(12, 32)).not.toBe(shore);
});

it('round-trips sparse partial pages and preserves newer observations during late restores', () => {
  const old = new Exploration(59, 37);
  old.observe(origin, land(), map(true), homes);
  const restored = new Exploration(59, 37);
  for (const id of old.dirty) restored.restore(id, old.page(id));
  expect(restored.cells).toEqual(old.cells);
  expect(restored.dirty.size).toBe(0);
  restored.observe(origin, land(4), map(), homes);
  for (const id of old.dirty) restored.restore(id, old.page(id));
  expect(restored.color(8, 32)).not.toBe(old.color(8, 32));
  restored.restore(0, new Uint8Array(1));
  expect(restored.color(0, 0)).toBe('#0d1421');
});

it('keeps separate character journals when browser storage is unavailable', () => {
  const journal = new ExplorationJournal();
  journal.open('a', 96, 64).observe(origin, land(), map(), homes);
  journal.schedule();
  journal.flush();
  expect(journal.open('a', 96, 64).revision).toBe(1);
  expect(journal.open('b', 96, 64).revision).toBe(0);
});

it('skips a fully visible viewport, masks live pixels outside sight and scrolls the cached map without seams', () => {
  const createElement = vi.fn(() => createCanvas(1, 1));
  vi.stubGlobal('document', { createElement });
  const ctx = createCanvas(1024, 1024).getContext('2d');
  const memory = new Exploration(96, 64);
  memory.observe({ x: 9, y: 32 }, land(), map(true), homes);
  const draw = (camera: number, size = 1024) => {
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(0, 0, 1024, 1024);
    memory.draw(ctx as unknown as CanvasRenderingContext2D, camera, camera, size, size, 1, 640, 640);
  };
  const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
  draw(500, 240);
  expect(createElement).not.toHaveBeenCalled();
  draw(0);
  expect(pixel(640, 640)).toEqual([255, 0, 255, 255]);
  const roof = pixel(136, 520);
  expect(roof).not.toEqual([13, 20, 33, 255]);
  expect(pixel(1010, 20)).toEqual([13, 20, 33, 255]);
  for (const offset of [1, 63, 64, 65]) {
    draw(offset);
    expect(pixel(136 - offset, 520 - offset)).toEqual(roof);
    expect(pixel(1023, 0)).toEqual([13, 20, 33, 255]);
  }
  expect(createElement).toHaveBeenCalledTimes(3);
});

it('lets remembered ground run evenly into the dark, with no loose bright squares for buildings', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  // A village of paving, grass and water, so that every tile differs from the next.
  const terrain = land(0, 192);
  terrain.biomes.forEach((_, i) => (terrain.biomes[i] = [0, 4, 5, 8][(i + 3 * Math.floor(i / 192)) % 4]!));
  const memory = new Exploration(192, 64);
  for (const x of [20, 60, 100, 140, 180]) memory.observe({ x, y: 32 }, terrain, map(true), homes);
  const w = 1536, h = 512, ctx = createCanvas(w, h).getContext('2d');
  // Zoomed in twice, with the player far to the right of the inn at tile 8, 32.
  const paint = (px: number) => {
    memory.draw(ctx as unknown as CanvasRenderingContext2D, 0, 384, w, h, 2, px, 512);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const pixels = paint(700);
  const rim = (700 - SIGHT_TILES * 16) * 2;
  let step = 0, brightest = 0;
  for (let y = 0; y < h; y++)
    for (let x = 1; x < rim - 8; x++)
      for (let c = 0; c < 3; c++) {
        const at = (y * w + x) * 4 + c;
        step = Math.max(step, Math.abs(pixels[at]! - pixels[at - 4]!));
        brightest = Math.max(brightest, pixels[at]!);
      }
  expect(step).toBeLessThanOrEqual(3);
  expect(brightest).toBeLessThan(110);
  const spread = (from: number) => {
    let low = 255, high = 0;
    for (let y = 0; y < h; y++)
      for (let x = from; x < from + 48; x++) {
        const v = pixels[(y * w + x) * 4 + 1]!;
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
    return high - low;
  };
  expect(spread(0)).toBeLessThan(spread(rim - 60) + 12);
  // The field map keeps its own clear building colours.
  expect(memory.color(8, 32)).toBe('#98694e');
});

it('darkens the fog with the scene at night, leaves the sight circle clear and restores it by day', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  const ctx = createCanvas(1024, 1024).getContext('2d');
  const memory = new Exploration(96, 64);
  memory.observe({ x: 9, y: 32 }, land(), map(true), homes);
  const paint = (ambient?: { r: number; g: number; b: number }) => {
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(0, 0, 1024, 1024);
    memory.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, 1024, 1024, 1, 640, 640, ambient);
    const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    return { player: pixel(640, 640), roof: pixel(136, 520), unknown: pixel(1010, 20) };
  };
  const day = paint();
  expect(paint({ r: 255, g: 255, b: 255 })).toEqual(day);
  const night = paint(NEW_MOON_NIGHT_AMBIENT);
  expect(night.player).toEqual([255, 0, 255, 255]);
  const lit = [NEW_MOON_NIGHT_AMBIENT.r, NEW_MOON_NIGHT_AMBIENT.g, NEW_MOON_NIGHT_AMBIENT.b];
  for (const place of ['roof', 'unknown'] as const) {
    expect(night[place][3]).toBe(255);
    lit.forEach((level, i) => expect(Math.abs(night[place][i]! - day[place][i]! * level / 255)).toBeLessThanOrEqual(2));
  }
  expect(paint()).toEqual(day);
});

it('lets the edge of sight glide with a walking player instead of jumping from step to step', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  const scale = 3, w = 2560, h = 90, ctx = createCanvas(w, h).getContext('2d');
  const memory = new Exploration(192, 64);
  /** Screen column at which the dark is half as strong as it gets, left of the player. */
  const edge = (px: number) => {
    const cameraX = Math.round((px - w / scale / 2) * scale) / scale;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    memory.draw(ctx as unknown as CanvasRenderingContext2D, cameraX, 500, w, h, scale, px, 512);
    const row = ctx.getImageData(0, 36, w, 1).data;
    let x = 0;
    while (row[x * 4 + 1]! < 138) x++;
    const before = row[x * 4 - 3]!, after = row[x * 4 + 1]!;
    return x - (after - 138) / Math.max(1, after - before);
  };
  // The camera follows the player, so the edge has to stand still on the screen.
  const places = Array.from({ length: 64 }, (_, step) => edge(1500 + step * 0.7));
  expect(Math.max(...places) - Math.min(...places)).toBeLessThan(2);
});

it('takes the colour of the painted sea into the fog, so that no pale ring lies round open water', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  const ctx = createCanvas(1536, 1024).getContext('2d'), memory = new Exploration(96, 64), sight = { x: 40, y: 32 };
  const painted = { ...land(), seaPictures: new Map([['0,0', {}]]) } as unknown as TerrainArray;
  const deep = [1, 3, 5].map(at => parseInt(DEEP_SEA_COLOR.slice(at, at + 2), 16));
  /** From the clear sight out into the dark, over a sea of one colour. */
  const outwards = () => {
    ctx.fillStyle = DEEP_SEA_COLOR;
    ctx.fillRect(0, 0, 1536, 1024);
    memory.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, 1536, 1024, 1, 640, 512);
    return Array.from({ length: 12 }, (_, step) => Array.from(ctx.getImageData(640 - SIGHT_TILES * 16 + 40 - step * 12, 512, 1, 1).data.subarray(0, 3)));
  };
  memory.observe(sight, land(), map(), homes);
  const old = outwards();
  setGroundPictures({ image: () => null });
  memory.observe(sight, painted, map(), homes);
  const sea = outwards();
  expect(sea[0]).toEqual(deep);
  sea.slice(1).forEach((pixel, step) => pixel.forEach((value, i) => expect(value).toBeLessThanOrEqual(sea[step]![i]!)));
  // Land without water keeps it; the switch back to the old water does not.
  memory.observe(sight, land(), map(), homes);
  expect(outwards()).toEqual(sea);
  setSeaPictures(false);
  memory.observe(sight, painted, map(), homes);
  expect(outwards()).toEqual(old);
});

it('remembers player construction until the site is visited, excluding furniture and interior objects', () => {
  const memory = new Exploration(96, 64);
  const placed = new KeyedStore();
  const structures = {
    placeables: placed,
    content: {
      registry: {
        objects: new Map([
          [
            'object:barn',
            {
              components: {
                sprite: { asset: 'building_cf_barn' },
                placement: {
                  footprint: [
                    [15, 15],
                    [15, 15],
                  ],
                },
              },
            },
          ],
          ['object:chair', { components: { sprite: { asset: 'prop_chair' } } }],
        ]),
      },
    },
  } as unknown as OverworldView;
  const terrain = land(),
    records = map();
  const barn = { spaceId: TOPSIDE_SPACE_ID, tileX: 18, tileY: 32, definitionId: 'object:barn' };
  placed.set(1n, barn);
  placed.set(2n, { ...barn, tileX: 20, definitionId: 'object:chair' });
  placed.set(3n, { ...barn, tileX: 21, spaceId: TOPSIDE_SPACE_ID + 1 });
  memory.observe(origin, terrain, records, homes, structures);
  expect(memory.color(19, 31)).toBe('#98694e');
  expect(memory.color(18, 32)).toBe('#c6a37b');
  expect(memory.color(20, 32)).toBe(memory.color(21, 32));
  placed.delete(1n);
  memory.observe({ x: 72, y: 32 }, terrain, records, homes, structures);
  expect(memory.color(18, 32)).toBe('#c6a37b');
  memory.observe(origin, terrain, records, homes, structures);
  expect(memory.color(18, 32)).toBe(memory.color(20, 32));
});

it('honours a flush before IndexedDB finishes opening and restores only the requested world and character', async () => {
  const { IDBFactory, IDBKeyRange } = await import('fake-indexeddb');
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  const journal = new ExplorationJournal();
  const first = journal.open('island:a', 96, 64);
  first.observe(origin, land(), map(true), homes);
  journal.flush();
  await vi.waitFor(() => expect(first.dirty.size).toBe(0));
  const other = journal.open('island:b', 96, 64);
  other.observe({ x: 72, y: 32 }, land(5), map(), homes);
  journal.flush();
  await vi.waitFor(() => expect(other.dirty.size).toBe(0));
  const reload = new ExplorationJournal().open('island:a', 96, 64);
  await vi.waitFor(() => expect(reload.cells).toEqual(first.cells));
  expect(reload.color(72, 32)).toBe('#0d1421');
  expect(other.color(8, 32)).toBe('#0d1421');
});

it('never replaces a remembered shore with the empty channels of an uninstalled chunk', () => {
  const memory = new Exploration(96, 64);
  const border = { x: 64, y: 32 },
    terrain = land(4),
    records = map();
  memory.observe(border, terrain, records, homes);
  const shore = memory.color(66, 32);
  const next = land(0);
  memory.observe(border, next, records, homes, undefined, new Set(['0:0']));
  expect(memory.color(62, 32)).not.toEqual(shore);
  expect(memory.color(66, 32)).toEqual(shore);
  memory.observe(border, next, records, homes);
  expect(memory.color(66, 32)).toEqual(memory.color(62, 32));
});

it('skips ground outside the fog guard while preserving the phase of scrolling pixels at different zooms', () => {
  expect(visibleGround(0, 0, 640, 480, 1, 320, 240)).toBeNull();
  for (const scale of [1, 2, 3])
    for (const shift of [0, 0.25, 0.5, 0.75, 1, 15, 16, 17, 64]) {
      const cx = 1000 + shift,
        cy = 2000 + shift;
      const px = 2024 + shift / 2,
        py = 2576 + shift / 2;
      const crop = visibleGround(cx, cy, 2048 * scale, 1152 * scale, scale, px, py)!;
      expect(crop.width * crop.height).toBeLessThan(2048 * 1152 * scale ** 2 * 0.3);
      for (const offset of [-384, 0, 384]) {
        const sx = (px + offset - cx) * scale,
          sy = (py + offset - cy) * scale;
        expect(sx).toBeGreaterThan(crop.left);
        expect(sx).toBeLessThan(crop.left + crop.width);
        expect(sy).toBeGreaterThan(crop.top);
        expect(sy).toBeLessThan(crop.top + crop.height);
        expect(Math.round((px + offset - (cx + crop.left / scale)) * scale) + crop.left).toBe(Math.round(sx));
        expect(Math.round((py + offset - (cy + crop.top / scale)) * scale) + crop.top).toBe(Math.round(sy));
      }
    }
});

it('draws fewer ocean sprites with byte-identical pixels through the feathered sight edge', () => {
  const tile = createCanvas(16, 16);
  tile.getContext('2d').fillRect(0, 0, 16, 16);
  const frames = [{ x: 0, y: 0, width: 16, height: 16 }];
  const asset = { image: tile, metadata: { animations: { sway: frames, flow: frames, base: frames } } };
  const art = {
    waterfallFlow: asset,
    waterRockFlow: asset,
    grassTuft: asset,
    oceanSurfaceDecorations: [asset],
  } as unknown as AnimatedTerrainArt;
  const terrain = {
    ...land(0, 192),
    height: 128,
    biomes: new Uint8Array(192 * 128),
    elevations: new Int16Array(192 * 128),
  };
  const memory = new Exploration(192, 128);
  const w = 1920,
    h = 1080,
    x = 350,
    y = 251,
    px = 1308,
    py = 812;
  const draw = (cull: boolean) => {
    const ctx = createCanvas(w, h).getContext('2d') as unknown as CanvasRenderingContext2D;
    const area = cull ? visibleGround(x, y, w, h, 1, px, py) : null;
    const dx = area?.left ?? 0,
      dy = area?.top ?? 0;
    ctx.save();
    ctx.translate(dx, dy);
    const draws = drawAnimatedTerrain(
      ctx,
      art,
      terrain,
      x + dx,
      y + dy,
      1,
      area?.width ?? w,
      area?.height ?? h,
      500,
    );
    ctx.restore();
    memory.draw(ctx, x, y, w, h, 1, px, py);
    return { draws, pixels: ctx.getImageData(0, 0, w, h).data };
  };
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  const full = draw(false),
    cropped = draw(true);
  expect(full.draws).toBeGreaterThan(0);
  expect(cropped.draws).toBeLessThan(full.draws / 2);
  expect(full.pixels.every((byte, index) => byte === cropped.pixels[index])).toBe(true);
});

it('draws no tufts of grass on a land whose painted ground has its own', () => {
  const tile = createCanvas(16, 16), frames = [{ x: 0, y: 0, width: 16, height: 16 }], asset = { image: tile, metadata: { animations: { sway: frames, flow: frames, base: frames } } };
  const art = { waterfallFlow: asset, waterRockFlow: asset, grassTuft: asset, oceanSurfaceDecorations: [asset] } as unknown as AnimatedTerrainArt;
  const terrain = { ...land(0, 64), generator: 'island' as const, height: 64, biomes: new Uint8Array(64 * 64).fill(MAP_BIOME_IDS.indexOf('meadow')), elevations: new Int16Array(64 * 64) };
  const draws = (bare?: ReadonlySet<string> | 'all'): number => drawAnimatedTerrain(createCanvas(640, 640).getContext('2d') as unknown as CanvasRenderingContext2D, art, terrain, 0, 0, 1, 640, 640, 500, 0, 1, bare);
  expect(draws()).toBeGreaterThan(20);
  expect(draws(new Set())).toBe(draws());
  expect(draws('all')).toBe(0);
});

it('retains the sight disk while reducing terrain window changes on a wide-screen crossing', () => {
  const size = 832;
  let previous, focused;
  let wideMoves = 0, focusedMoves = 0;
  for (let x = 0.5; x < size; x++) {
    // A 3840 x 2160 camera at one world pixel per screen pixel.
    const wide = chunkWindowForView({ minX: x - 120, maxX: x + 120, minY: 332, maxY: 468 }, size, size, previous);
    const bounds = sightTileBounds(x, 400);
    const next = chunkWindowForView(bounds, size, size, focused);
    const kept = chunkWindowTileBounds(next, size, size);
    expect(kept.minX).toBeLessThanOrEqual(Math.max(0, bounds.minX - 32));
    expect(kept.maxX).toBeGreaterThanOrEqual(Math.min(size - 1, bounds.maxX + 32));
    if (previous && chunkWindowKey(wide) !== chunkWindowKey(previous)) wideMoves++;
    if (focused && chunkWindowKey(next) !== chunkWindowKey(focused)) focusedMoves++;
    previous = wide;
    focused = next;
  }
  expect(focusedMoves).toBeLessThan(wideMoves);
});
