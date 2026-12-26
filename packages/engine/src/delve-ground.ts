import { delveFullChannel, delveRoomNow } from '@orchard/sim/delve-marks';
import type { DelveRoomLayout } from '@orchard/sim/delve-rooms';
import { DELVE_CLIFF_FAMILY_IDS } from '@orchard/sim/delve-cliffs';
import { terrainPlaneCollisionBytesForElevationGrid } from '@orchard/sim/terrain-plane-collision';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import type { SpaceDefinition } from '@orchard/sim';
import type { TerrainArray } from './terrain-array.js';
import { blob47FrameIndexFor } from './tilemap.js';

/** What the ground cache needs to know of a Delve room besides its rock. */
export interface DelveGround {
  readonly farm?: import('@orchard/sim/cave-systems').FarmCave;
  readonly theme: DelveRoomLayout['theme'];
  /** 0 dry, 1 shallow, 2 deep. */
  readonly liquid: Uint8Array;
  /** Moss, snow, mud or ash that lies on the floor. */
  readonly patch: Uint8Array;
}
/** The dark inside the rock, the same colour the wall sheets end in. */
export const DELVE_DARK: Readonly<Record<string, string>> = Object.freeze({
  cave: '#12131e', volcanic: '#150c10', dungeon: '#0e0d1c', roots: '#150e12', ice: '#0f1a30', drowned: '#0a1518', caps: '#170f1c', sands: '#1c1210',
});
export const DELVE_GROUND_ASSET_NAMES: readonly string[] = Object.freeze(['tile_delve_shade', ...DELVE_CLIFF_FAMILY_IDS.flatMap(family => ['wall', 'floor', 'patch', 'shallow', 'deep'].map(part => `tile_${family}_${part}`))]);

const share = (x: number, y: number, salt: number): number => (Math.imul(Math.imul(x, 73_856_093) ^ Math.imul(y, 19_349_663) ^ Math.imul(salt, 83_492_791), 0x9e37_79b1) >>> 0) / 2 ** 32;
/** Slow hills and hollows between 0 and 1. */
function field(x: number, y: number, salt: number, wide: number): number {
  const a = x / wide, b = y / wide, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j;
  return (share(i, j, salt) * (1 - u) + share(i + 1, j, salt) * u) * (1 - v) + (share(i, j + 1, salt) * (1 - u) + share(i + 1, j + 1, salt) * u) * v;
}
function patches(layout: DelveRoomLayout, salt: number): Uint8Array {
  const { width, height, elevations, liquid } = layout, inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const raw = (x: number, y: number) => inside(x, y) && elevations[y * width + x] === 0 && liquid[y * width + x] === 0 && field(x, y, salt, 3.6) > 0.6;
  // Only what is two tiles wide both ways: a lone tile looks like a stain.
  const whole = (x: number, y: number) => raw(x, y) && raw(x + 1, y) && raw(x, y + 1) && raw(x + 1, y + 1);
  return Uint8Array.from(layout.blocked, (_, index) => {
    const x = index % width, y = Math.floor(index / width);
    return whole(x, y) || whole(x - 1, y) || whole(x, y - 1) || whole(x - 1, y - 1) ? 1 : 0;
  });
}

/** The terrain of a Delve room as it stands now, or null for the older rooms. */
export function delveTerrain(space: SpaceDefinition, revision: string): Omit<TerrainArray, 'seed' | 'version'> | null {
  const now = delveRoomNow(space.rogueRoom);
  if (now === null) return null;
  const { layout, marks, blocked } = now, { width, height } = layout, length = width * height;
  const elevations = Int16Array.from(layout.elevations), family = `delve_${layout.theme}` as const, full = delveFullChannel(layout, marks);
  const hazards = new Uint8Array(length);
  for (const { tileX, tileY } of layout.hazards) hazards[tileY * width + tileX] = 1;
  return {
    spaceId: space.spaceId, generator: space.generator, defaultCliffFamily: family, projectionStyle: 'interior', baseDatum: 0, fixedTerrainPlane: null,
    rogueTheme: layout.theme, rogueHazards: hazards, rogueRoomRevision: revision, width, height,
    delveGround: {
      theme: layout.theme, patch: patches(layout, space.rogueRoom!.seed ^ space.rogueRoom!.roomNumber),
      liquid: Uint8Array.from(layout.liquid, (kind, index) => elevations[index] !== 0 ? 0 : kind >= 3 ? kind === full ? 2 : 1 : kind),
    },
    biomes: new Uint8Array(length).fill(Math.max(0, SURVIVAL_BIOMES.indexOf('plains'))),
    blocked: blocked.slice(), horseJumpableTerrain: new Uint8Array(length), elevations, terrainTransitions: [],
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(width, height, elevations, [], family),
    dirtCliffRoles: new Uint8Array(length), dirtTerraces: new Uint8Array(length),
  };
}

/** The ground of the hall above the Delve: the quiet cave, a shallow pool in the far corner, and moss. */
export function delveLobbyGround(layout: { readonly width: number; readonly height: number; readonly elevations: Int16Array }): DelveGround {
  const { width, height, elevations } = layout, inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && elevations[y * width + x] === 0;
  const pool = (x: number, y: number) => inside(x, y) && x >= LOBBY_POOL.left && x <= LOBBY_POOL.right && y >= LOBBY_POOL.top && y <= LOBBY_POOL.bottom;
  const raw = (x: number, y: number) => inside(x, y) && !pool(x, y) && field(x, y, 7, 3.6) > 0.6, whole = (x: number, y: number) => raw(x, y) && raw(x + 1, y) && raw(x, y + 1) && raw(x + 1, y + 1);
  const cells = <T extends number>(at: (x: number, y: number) => T): Uint8Array => Uint8Array.from(elevations, (_, index) => at(index % width, Math.floor(index / width)));
  return { theme: 'cave', liquid: cells((x, y) => pool(x, y) ? 1 : 0), patch: cells((x, y) => whole(x, y) || whole(x - 1, y) || whole(x, y - 1) || whole(x - 1, y - 1) ? 1 : 0) };
}
const LOBBY_POOL = { left: 19, right: 21, top: 11, bottom: 13 } as const;

/** Everything that lies on one tile of a Delve, from the bottom up. */
export function delveGroundLayers(terrain: TerrainArray, ground: DelveGround, x: number, y: number): readonly { readonly asset: string; readonly frame: number; readonly group?: string }[] {
  const { width, height } = terrain, sheet = (part: string) => `tile_delve_${ground.theme}_${part}`;
  const rock = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= width || ty >= height || terrain.elevations[ty * width + tx] !== 0;
  if (rock(x, y)) return [];
  const slabs = ground.theme === 'drowned' || ground.theme === 'dungeon';
  // Slabs run over two tiles by two; other ground is mostly the quiet tile, so the few marks in it do not repeat.
  const floor = slabs ? (x & 1) + (y & 1) * 2 + (share(x >> 1, y >> 1, 3) > 0.7 ? 4 : 0) : share(x, y, 1) < 0.5 ? 0 : Math.floor(share(x, y, 2) * 8);
  const layers: { asset: string; frame: number; group?: string }[] = [{ asset: sheet('floor'), frame: floor }];
  const lay = (part: string, has: (tx: number, ty: number) => boolean) => {
    if (!has(x, y)) return;
    // Liquid and growth run on under the foot of a wall instead of ending in a hard edge before it.
    const frame = blob47FrameIndexFor((dx, dy) => has(x + dx, y + dy));
    layers.push({ asset: sheet(part), frame: frame === 46 && part !== 'patch' && share(x, y, 5) > 0.45 ? 47 + Math.floor(share(x, y, 6) * 3) : frame });
  };
  const at = (channel: Uint8Array, value: number) => (tx: number, ty: number) => !rock(tx, ty) && channel[ty * width + tx] === value;
  lay('patch', at(ground.patch, 1)); lay('shallow', at(ground.liquid, 1)); lay('deep', at(ground.liquid, 2));
  const north = rock(x, y - 1), west = rock(x - 1, y);
  if (north || west || rock(x - 1, y - 1)) layers.push({ asset: 'tile_delve_shade', group: north && west ? 'nw' : north ? 'n' : west ? 'w' : 'corner', frame: 0 });
  return layers;
}
