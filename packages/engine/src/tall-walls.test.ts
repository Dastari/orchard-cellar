import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, expandStairRun, runtimeTilesetResolver, SURVIVAL_BIOMES, type TerrainTransition } from '@orchard/sim';
import type { TerrainPicture, TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import type { GroundChunkCache } from './ground-cache.js';
import type { OverworldArt } from './overworld-art.js';
import { enqueueRaisedTerrainDepth, raisedTerrainSurfaceRuns } from './raised-terrain-depth.js';
import { sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainElevationAt, terrainLyingMapY, terrainProjectedDepthAtFoot } from './terrain-sampling.js';
import * as pictures from './ground-pictures.js';

const SIZE = 32, tilesets = runtimeTilesetResolver(bootstrapContentRegistry().tilesets);
function terrainOf(levelAt: (x: number, y: number) => number, transitions: readonly TerrainTransition[] = []): TerrainArray {
  const elevations = new Int16Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) elevations[y * SIZE + x] = levelAt(x, y);
  return { spaceId: 1, seed: 1, version: 1, width: SIZE, height: SIZE, biomes: new Uint8Array(SIZE * SIZE).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: new Uint8Array(SIZE * SIZE),
    horseJumpableTerrain: new Uint8Array(SIZE * SIZE), elevations, dirtTerraces: new Uint8Array(SIZE * SIZE), dirtCliffRoles: new Uint8Array(SIZE * SIZE), defaultCliffFamily: 'stone_1', tilesets,
    terrainTransitions: transitions } as unknown as TerrainArray;
}
const context = new Proxy({} as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => { target[key as string] = value; return true; } }) as unknown as CanvasRenderingContext2D;

/** The pieces of ground and rock, by the tile of the screen they are drawn on, in the order of the painter. */
function queued(terrain: TerrainArray): WorldDepthItem[] {
  const items: WorldDepthItem[] = [];
  enqueueRaisedTerrainDepth(items, context, {} as OverworldArt, terrain, {} as GroundChunkCache, 0, -SIZE * 16, 1, SIZE * 16, SIZE * 32);
  return items;
}
/** What the game's painter makes of somebody who stands on a tile, or of something flat that lies on it. */
const somebody = (terrain: TerrainArray, tileX: number, tileY: number, phase: 'entity' | 'surface' = 'entity', name = 'somebody'): WorldDepthItem => {
  const x = tileX * 16 + 8, foot = tileY * 16 + (phase === 'surface' ? 16 : 14), level = terrainElevationAt(terrain, tileX, tileY);
  return { footY: foot - terrainProjectedDepthAtFoot(terrain, x, foot), mapY: phase === 'surface' ? terrainLyingMapY(terrain, x, foot) : foot, elevationLayer: level, depthPhase: phase, tie: name, draw: () => undefined };
};
interface Rock { readonly kind: 'ground' | 'face'; readonly level: number; readonly y: number; readonly x: number; readonly last: number }
/** `y` is the tile the piece belongs to: the ground itself, or for rock the last row of the hill above it. */
function rockOf({ tie }: WorldDepthItem): Rock | null {
  const [kind, level, a, b, c] = String(tie).split(':');
  if (kind === '0-surface') return { kind: 'ground', level: Number(level), y: Number(a), x: Number(b), last: -1 };
  if (kind === '0-terrain') return { kind: a === 'cap' ? 'ground' : 'face', level: Number(level), y: Number(b) - (a === 'cap' ? 0 : 1), x: Number(c), last: Number(c) };
  return null;
}

/** Everybody on every tile, each up to eight tiles tall, against every piece of their own column. */
function wrongPlaces(terrain: TerrainArray, tall = 8): string[] {
  const items = queued(terrain), wrong: string[] = [], people: { item: WorldDepthItem; x: number; y: number }[] = [];
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) people.push({ x, y, item: somebody(terrain, x, y, 'entity', `somebody:${x}:${y}`) });
  const order = new Map(sortWorldDepthItems([...items, ...people.map(({ item }) => item)]).map((item, at) => [item, at]));
  const columns = new Map<number, { rock: Rock; item: WorldDepthItem }[]>();
  const ends = new Map(raisedTerrainSurfaceRuns(terrain, 0, 0, SIZE - 1, SIZE - 1).map(({ firstTileX, lastTileX, tileY }) => [`${firstTileX},${tileY}`, lastTileX]));
  for (const item of items) {
    const rock = rockOf(item);
    if (rock === null) continue;
    // The name of a run of ground only tells where it begins.
    for (let x = rock.x; x <= (rock.last < 0 ? ends.get(`${rock.x},${rock.y}`)! : rock.last); x += 1) columns.set(x, [...columns.get(x) ?? [], { rock, item }]);
  }
  for (const { item, x, y } of people) {
    const foot = y - terrainElevationAt(terrain, x, y);
    for (const { rock, item: piece } of columns.get(x) ?? []) {
      const row = rock.y - rock.level + (rock.kind === 'face' ? 1 : 0);
      if (row > foot || row <= foot - tall) continue;
      const covers = order.get(piece)! > order.get(item)!;
      // Whatever lies further south is nearer to us, whatever its height.
      if (covers !== rock.y > y) wrong.push(`${x},${y} ${covers ? 'under' : 'over'} ${rock.kind} of level ${rock.level} at ${rock.y}`);
    }
  }
  return wrong;
}

const HEIGHTS = [1, 2, 3, 4, 5, 6, 7, 8];
describe('people, trees and sheer walls', () => {
  it.each(HEIGHTS)('a wall of %i steps covers whoever is behind it and nobody in front of it or on it', (steps) => {
    expect(wrongPlaces(terrainOf((x, y) => x >= 6 && x < 24 && y >= 14 && y < 20 ? steps : 0))).toEqual([]);
  });

  it('holds for terraces, valleys, notches and high ground behind a ridge', () => {
    expect(wrongPlaces(terrainOf((x, y) => y < 8 ? 6 : y < 12 ? 3 : y < 15 ? 7 : y < 18 ? 2 : x < 12 && y < 22 ? 5 : 0))).toEqual([]);
    expect(wrongPlaces(terrainOf((x, y) => y >= 10 && y < (x % 8 < 4 ? 20 : 16) ? 5 : y >= 23 && y < 26 ? 2 : 0))).toEqual([]);
  });

  it('holds on a hundred rugged maps', () => {
    let state = 7;
    const random = () => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return state / 2 ** 32; };
    for (let map = 0; map < 100; map += 1) {
      const cells = Array.from({ length: 64 }, () => random() < 0.4 ? 0 : Math.floor(random() * 9));
      expect(wrongPlaces(terrainOf((x, y) => cells[(y >> 2) * 8 + (x >> 2)]!)), `map ${map}`).toEqual([]);
    }
  });

  it('keeps a plank on high ground over the grass and below whoever walks on it', () => {
    const terrain = terrainOf((x, y) => x >= 6 && x < 24 && y >= 6 && y < 26 ? 4 : 0), plank = somebody(terrain, 12, 20, 'surface', 'plank'), walker = somebody(terrain, 12, 14);
    const order = sortWorldDepthItems([...queued(terrain), walker, plank]).map(({ tie }) => tie), grass = order.filter((tie) => String(tie).startsWith('0-surface:4:') && Number(String(tie).split(':')[2]) <= 20);
    expect(grass.length).toBeGreaterThan(0);
    for (const tie of grass) expect(order.indexOf(tie)).toBeLessThan(order.indexOf('plank'));
    expect(order.indexOf('plank')).toBeLessThan(order.indexOf('somebody'));
  });

  it('shows whoever climbs a stair of up to eight steps before the steps and the walls beside them', () => {
    for (const steps of HEIGHTS) {
      const run = { x: 12, y: 20, direction: 'up' as const, fromLevel: 0, toLevel: steps }, cut = (x: number, y: number) => x >= 12 && x < 14 && y <= 20 && y > 20 - steps ? 20 - y : null;
      const terrain = terrainOf((x, y) => cut(x, y) ?? (x >= 4 && x < 26 && y >= 4 && y < 20 ? steps : 0), expandStairRun(run));
      for (let step = 0; step <= steps; step += 1) {
        const order = sortWorldDepthItems([...queued(terrain), somebody(terrain, 12, 20 - step)]).map(({ tie }) => String(tie));
        const flight = order.findIndex((tie) => tie === `0-terrain:${steps}:cap:${20 - steps}:12`);
        expect(flight, `${steps} steps`).toBeGreaterThanOrEqual(0);
        expect(order.indexOf('somebody'), `${steps} steps, on step ${step}`).toBeGreaterThan(flight);
      }
    }
  });
});

describe('painted walls of many steps', () => {
  beforeEach(() => { vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) }); vi.spyOn(pictures, 'pictureImages').mockReturnValue([{} as CanvasImageSource]); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(HEIGHTS)('stand in the same order with %i steps', (steps) => {
    // The hill reaches from row 20 to row 26. On the screen its rim lies on row 26 - steps, the rock below it.
    const plain = terrainOf((x, y) => x >= 4 && x < 12 && y >= 20 && y < 27 ? steps : 0), pieces: TerrainPicturePiece[] = [];
    const add = (layer: string, level: number, x: number, row: number, w: number) => { if (row >= 16) pieces.push({ layer, level, x, y: row - 16, w, h: 1, sheetX: x, sheetY: row - 16 }); };
    add('cap', steps, 4, 26 - steps, 8);
    for (let level = 1; level <= steps; level += 1) for (let x = 4; x < 12; x += 1) add('face', level, x, 27 - level, 1);
    add('foot', 1, 4, 27, 8);
    const picture: TerrainPicture = { squareX: 0, squareY: 1, painter: 'wall', version: 3, key: 'k', density: 32, images: [{ hash: 'a', byteLength: 1, width: 512, height: 512 }], pieces };
    const terrain = { ...plain, wallPictures: new Map([['0,1', picture]]) } as TerrainArray;
    const strips = queued(terrain).filter(({ tie }) => String(tie).startsWith('0-painted:'));
    expect(strips.length).toBe(pieces.length);
    const order = (x: number, y: number) => { const all = sortWorldDepthItems([...strips, somebody(terrain, x, y)]).map(({ tie }) => String(tie)); return { me: all.indexOf('somebody'), rock: all.flatMap((tie, at) => tie.includes(':face:') || tie.includes(':cap:') ? [at] : []) }; };
    for (const x of [4, 8, 11]) {
      const before = order(x, 27), on = order(x, 26), behind = order(x, 19);
      expect(before.rock.every((at) => at < before.me), 'in front of the wall').toBe(true);
      expect(on.rock.every((at) => at < on.me), 'on the edge').toBe(true);
      expect(behind.rock.every((at) => at > behind.me), 'behind the hill').toBe(true);
    }
  });

  it.each([2, 3, 4])('show a ramp of %i steps whole, over the ground of the notch it is cut into', (steps) => {
    // The hill ends at row 26. The ramp stands in column 8 and takes one row of the map for each step.
    const cut = (x: number, y: number) => x === 8 && y <= 26 && y > 26 - steps ? 27 - y : null, pieces: TerrainPicturePiece[] = [];
    const transitions = Array.from({ length: steps }, (_, at): TerrainTransition => ({ contourLevel: at + 1, kind: 'slope', direction: 'up', lowerTileX: 8, lowerTileY: 27 - at, upperTileX: 8, upperTileY: 26 - at }));
    const plain = terrainOf((x, y) => cut(x, y) ?? (x >= 4 && x < 13 && y >= 8 && y < 27 ? steps : 0), transitions);
    const add = (layer: string, level: number, row: number) => pieces.push({ layer, level, x: 8, y: row - 16, w: 1, h: 1, sheetX: 8, sheetY: row - 16 });
    // The painter gives a tile of the ramp the height of the highest wall that shows in it: on the ground of a step, the wall of the next one.
    for (let step = 1; step <= steps; step += 1) { add('cap', step, 27 - 2 * step); add('stair', step, 28 - 2 * step); add('stair', Math.min(steps, step + 1), 27 - 2 * step); }
    const picture: TerrainPicture = { squareX: 0, squareY: 1, painter: 'wall', version: 3, key: 'k', density: 32, images: [{ hash: 'a', byteLength: 1, width: 512, height: 512 }], pieces };
    const terrain = { ...plain, wallPictures: new Map([['0,1', picture]]) } as TerrainArray;
    const strips = queued(terrain).filter(({ tie }) => String(tie).startsWith('0-painted:'));
    for (let step = 0; step <= steps; step += 1) {
      const order = sortWorldDepthItems([...strips, somebody(terrain, 8, 27 - step)]), me = order.findIndex(({ tie }) => tie === 'somebody');
      const at = (layer: string) => new Map(order.flatMap(({ tie }, place) => { const [, , kind, top, left] = String(tie).split(':'); return kind === layer ? [[`${left},${top}`, place] as const] : []; }));
      const ground = at('cap'), ramp = at('stair');
      expect(ground.size).toBe(steps); expect(ramp.size).toBe(2 * steps);
      for (const [tile, place] of ground) expect(ramp.get(tile), `ground over the ramp at ${tile}`).toBeGreaterThan(place);
      // Whoever climbs is drawn over every tile of the ramp up to their own height, or their feet would sink into it.
      const foot = 27 - 2 * step;
      for (const [tile, place] of ramp) if (Number(tile.split(',')[1]) / 16 >= foot - 1) expect(place, `feet on step ${step}, ramp at ${tile}`).toBeLessThan(me);
    }
  });
});
