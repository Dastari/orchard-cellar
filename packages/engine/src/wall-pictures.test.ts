import { afterEach, describe, expect, it, vi } from 'vitest';
import { SURVIVAL_BIOMES, bootstrapContentRegistry, runtimeTilesetResolver } from '@orchard/sim';
import type { TerrainPicture, TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import type { GroundChunkCache } from './ground-cache.js';
import { setGroundPictures } from './ground-pictures.js';
import type { OverworldArt } from './overworld-art.js';
import { clearedStandScreenTiles, enqueueRaisedTerrainDepth } from './raised-terrain-depth.js';
import { sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { underPaintedFall, underPaintedLand, wallPictureAt, wallStrips } from './wall-pictures.js';
import { WorldTextures } from './webgl/textures.js';

const piece = (layer: string, x: number, y: number, w = 1, h = 1, more: Partial<TerrainPicturePiece> = {}): TerrainPicturePiece => ({ layer, level: 1, x, y, w, h, sheetX: x, sheetY: y, ...more });
const pictureOf = (pieces: readonly TerrainPicturePiece[]): TerrainPicture =>
  ({ squareX: 0, squareY: 0, painter: 'wall', version: 2, key: 'k', density: 32, images: [{ hash: 'a', byteLength: 1, width: 512, height: 512 }], pieces });

/** What a canvas was asked to draw, by the name of the sheet. */
interface Named { name: string }
const canvasContext = (own: Named, seen: (from: string, ...numbers: number[]) => void): CanvasRenderingContext2D => new Proxy({
  getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), drawImage: (source: Named, ...numbers: number[]) => { own.name ||= source.name; seen(source.name, ...numbers); } } as Record<string, unknown>, {
  get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => { target[key as string] = value; return true; } }) as unknown as CanvasRenderingContext2D;
const canvas = (): HTMLCanvasElement => { const own = { name: '', width: 0, height: 0 } as Named; return Object.assign(own, { getContext: () => canvasContext(own, () => undefined) }) as unknown as HTMLCanvasElement; };

/** A hill of one level, 6 tiles wide and 4 deep: map tiles 4..9 by 5..8, drawn one row further north. */
function hill(pieces: readonly TerrainPicturePiece[]) {
  const elevations = new Int16Array(256);
  for (let y = 5; y < 9; y += 1) for (let x = 4; x < 10; x += 1) elevations[y * 16 + x] = 1;
  const asset = { image: { name: 'tiles' }, anchor: [8, 15], metadata: { animations: { base: Array.from({ length: 64 }, (_, i) => ({ x: i * 16, y: 0, width: 16, height: 16, durationTicks: 0 })) } } };
  const terrainAssets = new Proxy({}, { get: () => asset }), art = new Proxy({}, { get: (_, name) => name === 'terrainAssets' ? terrainAssets : asset }) as OverworldArt;
  const terrain = { spaceId: 1, seed: 1, version: 1, width: 16, height: 16, biomes: new Uint8Array(256).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: new Uint8Array(256), horseJumpableTerrain: new Uint8Array(256),
    elevations, dirtTerraces: new Uint8Array(256), dirtCliffRoles: new Uint8Array(256), defaultCliffFamily: 'stone_1', tilesets: runtimeTilesetResolver(bootstrapContentRegistry().tilesets),
    wallPictures: new Map([['0,0', pictureOf(pieces)]]) } as unknown as TerrainArray;
  return (
    light?: (x: number, y: number, level: number, face: 'flat' | 'south') => void,
    clearStand?: ReadonlySet<string>,
  ) => {
    const drawn: string[] = [], ground: number[][] = [], items: WorldDepthItem[] = [];
    const cache = { drawProjectedRun: (...n: unknown[]) => { ground.push([n[3], n[4], n[5]] as number[]); } } as unknown as GroundChunkCache;
    enqueueRaisedTerrainDepth(items, canvasContext({ name: 'screen' }, name => { drawn.push(name); }), art, terrain, cache, 0, 0, 1, 256, 256, undefined, light && ((x, y, level, face, paint) => { light(x, y, level, face); paint(); }), undefined, undefined, clearStand);
    for (const item of sortWorldDepthItems(items)) item.draw();
    return { drawn, ground, items, terrain };
  };
}
const image = { name: 'picture' } as unknown as CanvasImageSource;
const document_ = globalThis.document;
afterEach(() => { setGroundPictures(null); globalThis.document = document_; });

describe('the painter order of a painted wall', () => {
  it('puts the rim on the high ground, rock and foot on the low one, and gives rock one place a tile', () => {
    const strips = wallStrips(pictureOf([piece('foot', 0, 3, 3, 2), piece('cap', 0, 0, 3), piece('face', 0, 2), piece('stand', 1, 1, 1, 1, { foot: 50 })]));
    expect(strips.map(({ layer, top, width, elevationLayer, depthPhase, footY }) => [layer, top, width, elevationLayer, depthPhase, footY])).toEqual([
      ['foot', 48, 48, 0, 'surface', 64], ['foot', 64, 48, 0, 'surface', 80], ['cap', 0, 48, 1, 'surface', 16], ['face', 32, 16, 0, 'boundary', 48], ['stand', 16, 16, 1, 'entity', 25]]);
  });

  it('lays rock and rim below the steps that cross them, so that the steps cover both and nobody is hidden by them', () => {
    const strips = wallStrips(pictureOf([piece('cap', 0, 0, 4), piece('face', 1, 1), piece('face', 3, 1), piece('stair', 1, 0, 2, 2, { foot: 64 })]));
    expect(strips.map(({ layer, left, top, width, elevationLayer, depthPhase }) => [layer, left, top, width, elevationLayer, depthPhase])).toEqual([
      ['cap', 0, 0, 16, 1, 'surface'], ['cap', 16, 0, 32, 0, 'surface'], ['cap', 48, 0, 16, 1, 'surface'],
      ['face', 16, 16, 16, 0, 'surface'], ['face', 48, 16, 16, 0, 'boundary'],
      ['stair', 16, 0, 32, 0, 'surface'], ...[16, 20, 24, 28, 32, 36, 40, 44].map(left => ['stair', left, 16, 4, 0, 'surface'])]);
    const crossing = strips.filter(({ left, top }) => left === 16 && top === 16), at = (layer: string) => crossing.find(strip => strip.layer === layer)!.order;
    expect(at('face')).toBeLessThan(at('stair'));
  });
});

it('lights the steps like the rock beside them, in narrow parts, and the top one like the high ground', () => {
  setGroundPictures({ image: () => image }); globalThis.document = { createElement: canvas } as unknown as Document;
  const lit: [number, number, number, string][] = [], draw = hill([piece('cap', 4, 7, 6), piece('face', 4, 8, 2), piece('stair', 6, 7, 2), piece('stair', 6, 8, 2)]);
  draw((x, y, level, face) => { lit.push([x, y, level, face]); });
  const steps = lit.filter(([, y, level]) => y === 152 && level === 0);
  expect(steps.map(([x, , , face]) => [x, face])).toEqual(expect.arrayContaining([[72, 'south'], [88, 'south'], ...[98, 102, 106, 110, 114, 118, 122, 126].map(x => [x, 'south'])]));
  expect(steps).toHaveLength(10);
  expect(lit).toContainEqual([112, 136, 1, 'flat']);
});

describe('falling water', () => {
  it('falls over the rim at the top and over the rock below, in front of nobody who stands before it', () => {
    // From height 2 to the pool at 0: rim, two rows of rock, foam on the water.
    const strips = wallStrips(pictureOf([piece('cap', 3, 0, 1, 1, { level: 2 }), piece('face', 3, 1, 1, 1, { level: 2 }), piece('face', 3, 2), piece('fall', 3, 0, 1, 4, { frames: 8, sheetX: 0 })]));
    expect(strips.map(({ layer, top, frames, elevationLayer, depthPhase }) => [layer, top, frames, elevationLayer, depthPhase])).toEqual([
      ['cap', 0, 1, 2, 'surface'], ['face', 16, 1, 1, 'boundary'], ['face', 32, 1, 0, 'boundary'],
      ['fall', 0, 8, 2, 'surface'], ['fall', 16, 8, 1, 'boundary'], ['fall', 32, 8, 0, 'boundary'], ['fall', 48, 8, 0, 'boundary']]);
    for (const wall of strips.filter(({ layer }) => layer !== 'fall')) expect(strips.find(({ layer, top }) => layer === 'fall' && top === wall.top)!.order).toBeGreaterThan(wall.order);
  });

  it('falls over the rock of a wall that stands on the rim of the next one', () => {
    const strips = wallStrips(pictureOf([piece('face', 3, 0, 1, 1, { level: 2 }), piece('cap', 3, 0), piece('foot', 3, 0, 1, 1, { level: 2 }), piece('fall', 3, 0, 1, 1, { frames: 6 })])), fall = strips.find(({ layer }) => layer === 'fall')!;
    expect([fall.elevationLayer, fall.depthPhase]).toEqual([1, 'boundary']);
    for (const wall of strips.filter(({ layer }) => layer !== 'fall')) expect(fall.order).toBeGreaterThan(wall.order);
  });
});

describe('a hill with a painted wall', () => {
  // The rim is one tile narrower than the hill on its north side, and the picture knows of a corner the tiles do not have.
  const painted = [piece('cap', 4, 4, 6), piece('cap', 4, 5, 1, 2), piece('cap', 9, 5, 1, 2), piece('cap', 4, 7, 6), piece('face', 5, 8), piece('foot', 4, 8, 6)];

  it('shows tiles while the picture is on its way or cannot be had, and only the picture once it is here', () => {
    globalThis.document = { createElement: canvas } as unknown as Document;
    const draw = hill(painted); let answer: CanvasImageSource | 'pending' | null = 'pending';
    const today = draw();
    expect(new Set(today.drawn)).toEqual(new Set(['tiles']));
    setGroundPictures({ image: () => answer });
    expect(draw().drawn).toEqual(today.drawn);
    answer = null; expect(draw().drawn).toEqual(today.drawn);
    answer = image;
    const now = draw();
    expect(new Set(now.drawn)).toEqual(new Set(['picture']));
    expect(now.drawn).toHaveLength(8);
    // The switch back.
    setGroundPictures(null);
    expect(draw().drawn).toEqual(today.drawn);
  });

  it('leaves out its own ground exactly where the picture brings the high ground', () => {
    globalThis.document = { createElement: canvas } as unknown as Document;
    setGroundPictures({ image: () => image });
    // Map rows 5..8 are screen rows 4..7.
    expect(hill(painted)().ground).toEqual([[5, 8, 6], [5, 8, 7]]);
    expect(hill([piece('cap', 4, 4, 6)])().ground).toEqual([[4, 9, 6], [4, 9, 7], [4, 9, 8]]);
  });

  it('keeps the picture that was made for a chunk while the switch stays as it is', () => {
    setGroundPictures({ image: () => image });
    const terrain = { wallPictures: new Map([['0,0', pictureOf(painted)]]) }, square = wallPictureAt(terrain, 0, 0, canvas);
    expect(square?.hasCap(1, 4, 5)).toBe(true);
    expect(wallPictureAt(terrain, 0, 0, canvas)).toBe(square);
    expect(wallPictureAt(terrain, 1, 0, canvas)).toBeNull();
    setGroundPictures(null);
    expect(wallPictureAt(terrain, 0, 0, canvas)).toBeNull();
  });

  it('goes to the graphics card once, not for every piece of every frame', () => {
    class Canvas { width = 0; height = 0; getContext(): unknown { return canvasContext({ name: '' }, () => undefined); } }
    vi.stubGlobal('HTMLCanvasElement', Canvas);
    try {
      setGroundPictures({ image: () => image });
      const gl = new Proxy({} as Record<string, unknown>, { get: (_, key) => key === 'getParameter' ? () => 4096 : key === 'createTexture' ? () => ({}) : () => 0 }) as unknown as WebGL2RenderingContext;
      const textures = new WorldTextures(gl), square = wallPictureAt({ wallPictures: new Map([['0,0', pictureOf(painted)]]) }, 0, 0, () => new Canvas() as unknown as HTMLCanvasElement)!;
      const screen = canvasContext({ name: 'screen' }, () => undefined);
      for (let frame = 0; frame < 2; frame += 1) { textures.begin(); for (const strip of square.strips) textures.page(square.sheet(screen, strip.image)); }
      expect(square.strips.length).toBeGreaterThan(1);
      expect(textures.uploads).toBe(1);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('an old fall that stands on the map as an object', () => {
  it('makes way for a painted fall in its place, only while the picture shows, and nothing else does', () => {
    const terrain = { wallPictures: new Map([['0,0', pictureOf([piece('face', 2, 9, 5), piece('fall', 3, 8, 1, 4, { frames: 6 })])]]) }, old = 'prop_cf_willow_waterfall';
    globalThis.document = { createElement: canvas } as unknown as Document;
    expect(underPaintedFall(terrain, old, 3, 13)).toBe(false);
    setGroundPictures({ image: () => image });
    expect([[3, 13], [3, 4], [3, 16], [2, 10], [3, 40]].map(([x, y]) => underPaintedFall(terrain, old, x!, y!))).toEqual([true, true, false, false, false]);
    expect(underPaintedFall(terrain, 'prop_cf_cinder_lavafall_flow', 3, 10)).toBe(false);
    expect(underPaintedFall({}, old, 3, 10)).toBe(false);
  });
});

describe('the old look of a land of fire, made of objects of one tile', () => {
  it('makes way where painted ground or a painted wall shows; roads, plants and rocks stay', () => {
    const biomes = new Uint8Array(1024).fill(SURVIVAL_BIOMES.indexOf('volcanic_ash')); biomes[5 * 32 + 5] = SURVIVAL_BIOMES.indexOf('water');
    const terrain = { width: 32, height: 32, biomes, groundPictures: new Map([['1,0', pictureOf([])]]), wallPictures: new Map([['0,0', pictureOf([])]]) } as unknown as TerrainArray, ash = 'tile_cf_cinder_geology';
    expect(underPaintedLand(terrain, ash, 3, 3)).toBe(false);
    let answer: CanvasImageSource | 'pending' = 'pending';
    setGroundPictures({ image: () => answer });
    expect(underPaintedLand(terrain, ash, 3, 3)).toBe(false);
    answer = image;
    expect([[3, 3], [20, 3], [3, 20]].map(([x, y]) => underPaintedLand(terrain, ash, x!, y!))).toEqual([true, true, false]);
    expect(underPaintedLand(terrain, 'tile_cf_masonry_overlay', 3, 3)).toBe(false);
    // On the water only the rock makes way: the same sheet holds the sea.
    expect([ash, 'tile_cf_cinder_flow_shelf', 'tile_cf_cinder_escarpment'].map(name => underPaintedLand(terrain, name, 5, 5))).toEqual([false, false, true]);
    // Lava that hissed below the old fall goes too.
    expect([35, 130, 131, 140, 141].map(frame => underPaintedLand(terrain, ash, 5, 5, frame))).toEqual([false, false, true, true, false]);
    setGroundPictures(null);
    expect(underPaintedLand(terrain, ash, 3, 3)).toBe(false);
  });
});

describe('cliff-edge rocks beside machines or tracks (BUG-210)', () => {
  it('leaves out an entire standing rock cluster where a machine or track sits, keeps the cliff rim intact, and keeps rocks covering tiles behind a hill', () => {
    globalThis.document = { createElement: canvas } as unknown as Document;
    setGroundPictures({ image: () => image });
    // Hill occupies map tiles 4..9 x 5..8 at elevation 1 (screen rows 4..7).
    // Rock A spans screen (4, 4) and (5, 4) with foot=144 (same rock cluster on the north-west rim).
    // Rock B sits separately at screen (9, 7) on the south-east rim.
    const draw = hill([
      piece('cap', 4, 4, 6),
      piece('face', 4, 8, 6),
      piece('stand', 4, 4, 1, 1, { foot: 144 }),
      piece('stand', 5, 4, 1, 1, { foot: 144 }),
      piece('stand', 9, 7, 1, 1, { foot: 240 }),
    ]);
    const all = draw();
    const standTies = (items: readonly WorldDepthItem[]) => items.map(({ tie }) => String(tie)).filter((tie) => tie.includes(':stand:'));
    expect(standTies(all.items)).toHaveLength(3);

    // A track on map tile (4, 5) (elevation 1 -> screen 4, 4) clears BOTH cells of Rock A, leaves Rock B and all caps/faces intact.
    const clearedOnRim = clearedStandScreenTiles(all.terrain, [{ tileX: 4, tileY: 5 }]);
    expect([...clearedOnRim]).toEqual(['4,4']);
    const afterRim = draw(undefined, clearedOnRim);
    expect(standTies(afterRim.items)).toEqual(['0-painted:1:stand:112:144']);
    expect(afterRim.items.some(({ tie }) => String(tie).includes(':cap:'))).toBe(true);
    expect(afterRim.items.some(({ tie }) => String(tie).includes(':face:'))).toBe(true);

    // A machine on map tile (4, 4) (elevation 0, directly north/behind the hill at (4, 5)) is behind the hill and must NOT clear Rock A.
    const clearedBehind = clearedStandScreenTiles(all.terrain, [{ tileX: 4, tileY: 4 }]);
    expect([...clearedBehind]).toEqual([]);
    expect(standTies(draw(undefined, clearedBehind).items)).toHaveLength(3);
  });
});
