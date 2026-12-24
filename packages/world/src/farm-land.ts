import { FISH_POOL_RESOURCE_ID_BASE, isBreakableRockKind, legacySurfaceOreSlot, plantedFruitTreeId, runtimeResourceDefinition, SURVIVAL_CHUNK_TILES, TOPSIDE_SPACE_ID,
  type CollisionMap, type ContentRegistry, type GeneratedSurvivalResource } from '@orchard/sim';
import { validateRuntimeManifest, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import { farmBuildRefusal, farmPlotOver, type FarmBuildRefusal, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmKindAt, type FarmLand } from '@orchard/sim/farm-land';
import type { FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { readFarmLand } from '@orchard/sim/farm-land-record';
import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { farmCollision, farmHouseCovers, farmOwnsTile, farmPlotOfMarker, farmShift, type FarmTile } from '@orchard/sim/farm-site';
import { farmLandWithStairs, isFarmStairClimb, isFarmStairKind, type FarmStair } from '@orchard/sim/farm-stairs';
import { FARM_SPACE_FIRST_TILE, FARM_SPACE_PLOT_TILES, isFarmLand } from '@orchard/sim/spaces';
import type { WorldChunk } from '@orchard/sim/world-chunk';
import type { FarmLandSource } from './world-rules.js';

/**
 * Farms on the land of the island (wiki: Roadmap/Farms From the Land), the world's side. The ground is worked out once, on the day a farm is founded, from the
 * published pieces of the map, and stored. From then on it is read, never made again.
 */

/** The published map as a farm needs it: only the pieces round the plot are opened. Null when nothing is published. */
export function publishedFarmSource(shadow: { readonly manifestJson: string } | null, readBlob: (contentHash: string) => Uint8Array | undefined): FarmChunkSource | null {
  if (shadow === null) return null;
  const manifest = validateRuntimeManifest(JSON.parse(shadow.manifestJson)), read = new Map<string, WorldChunk | undefined>();
  return {
    manifest,
    peekChunk: (cx, cy) => {
      const key = `${cx}:${cy}`;
      if (!read.has(key)) {
        const head = manifest.chunks.find(row => row.cx === cx && row.cy === cy), bytes = head === undefined ? undefined : readBlob(head.contentHash);
        read.set(key, bytes === undefined ? undefined : verifyRuntimeChunk(bytes, manifest, cx, cy));
      }
      return read.get(key);
    },
  };
}

export interface FarmPlotRow { readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly ground: ArrayLike<number> }
export interface FarmStairRow extends FarmTile { readonly kind: string; readonly climb: string }
/** The land of a farm and what it stops, kept while this copy of the world runs. `land` with the stairs of the owner, `bare` without. */
export interface FarmLandHeld extends FarmLandSource { readonly plot: FarmPlotPlace; readonly land: FarmLand; readonly bare: FarmLand; collision(medium: 'ground' | 'water' | 'air'): CollisionMap }
const held = new Map<number, { readonly ground: Uint8Array; readonly stairs: string; readonly farm: FarmLandHeld }>();
const same = (one: Uint8Array, two: Uint8Array): boolean => one.length === two.length && one.every((byte, i) => byte === two[i]);
export function farmLandOf(row: FarmPlotRow, stairRows: readonly FarmStairRow[] = []): FarmLandHeld {
  const ground = row.ground instanceof Uint8Array ? row.ground : Uint8Array.from(row.ground), known = held.get(row.spaceId);
  const built = stairRows.flatMap(({ kind, climb, tileX, tileY }): FarmStair[] => isFarmStairKind(kind) && isFarmStairClimb(climb) ? [{ kind, climb, tileX, tileY }] : []);
  const stairs = built.map(({ kind, climb, tileX, tileY }) => `${kind} ${climb} ${tileX} ${tileY}`).sort().join();
  // A founding that was rolled back may have left another ground here, so the bytes are compared and not the number of the farm.
  const kept = known !== undefined && known.farm.plot.tileX === row.tileX && known.farm.plot.tileY === row.tileY && same(known.ground, ground) ? known : undefined;
  if (kept !== undefined && kept.stairs === stairs) return kept.farm;
  const bare = kept?.farm.bare ?? readFarmLand(ground);
  if (bare === null) throw new Error(`farm_land_unreadable:${row.spaceId}`);
  const plot = { tileX: row.tileX, tileY: row.tileY }, land = farmLandWithStairs(bare, plot, built), maps = new Map<string, CollisionMap>();
  const farm: FarmLandHeld = { plot, land, bare, collision: medium => {
    let map = maps.get(medium);
    if (map === undefined) maps.set(medium, map = farmCollision(land, plot, medium));
    return map;
  } };
  held.set(row.spaceId, { ground, stairs, farm });
  // A map of a farm takes about half a megabyte.
  if (held.size > 64) held.delete(held.keys().next().value!);
  return farm;
}

export interface FarmMarker { readonly sizeTier: number; readonly overworldTileX: number; readonly overworldTileY: number }
/** The plots of all farms on the land of the island. Farms of before have a tent there and no plot yet. */
export const farmPlotsOf = (homes: Iterable<FarmMarker>): readonly FarmPlotPlace[] => [...homes].filter(isFarmLand).map(farmPlotOfMarker);
/** The island with plots on it: what grows there by itself is small now and stops nobody. Nothing else changes, so a plot can open a way and never close one. */
export function openFarmPlots(island: CollisionMap, plots: readonly FarmPlotPlace[], tile: number): CollisionMap {
  if (plots.length === 0 || island.obstacles === undefined) return island;
  const obstacles = island.obstacles.filter(({ left, right, top, bottom }) => farmPlotOver(plots, Math.floor((left + right) / 2 / tile), Math.floor((top + bottom) / 2 / tile)) === null);
  return obstacles.length === island.obstacles.length ? island : { ...island, obstacles };
}

/** What a farm is asked about a tile: `build` for houses, chests, trees and all else that is put down, `plough` for fields, `machine` for the works. */
export type FarmUse = 'build' | 'plough' | 'machine';
export type FarmUseRefusal = FarmBuildRefusal | /** Crops grow in beds only. */ 'bed';
export function farmUseRefusal(farm: Pick<FarmLandHeld, 'land' | 'plot'>, tiles: readonly { readonly tileX: number; readonly tileY: number }[], use: FarmUse): FarmUseRefusal | null {
  const { x, y } = farmShift(farm.plot), at = tiles.map(({ tileX, tileY }) => ({ x: tileX + x, y: tileY + y }));
  if (use === 'machine') {
    // Chutes, lifts and shafts belong at cliffs, wheels at the water; those have rules of their own.
    for (const tile of at) { const refusal = farmBuildRefusal(farm.land, [farm.plot], [tile]); if (refusal === 'line' || refusal === 'strip' || refusal === 'stair' || refusal === 'lava') return refusal; }
    return null;
  }
  const refusal = farmBuildRefusal(farm.land, [farm.plot], at);
  if (refusal !== null || use === 'build') return refusal;
  return at.every(tile => farmLandRule(farmKindAt(farm.land, tile.x, tile.y))?.plough === 'soil') ? null : 'bed';
}

const STAGE = { mature: { growthStage: 3 }, young: { growthStage: 2 }, sapling: { growthStage: 1 } } as const;
/**
 * The wood and the loose stones of a new farm, as rows like all others, so that felling and growing work as they do today. Nothing stands where the house is.
 * Ore stays the island's: a vein on a farm would be a mine for its owner alone.
 */
export function farmGrowth(spaceId: number, land: FarmLand, plot: FarmPlotPlace, house: FarmTile, registry: ContentRegistry): readonly { readonly resource: GeneratedSurvivalResource; readonly growthStage: 1 | 2 | 3 }[] {
  const { x, y } = farmShift(plot), taken = new Set<string>();
  return [...land.trees.map(tree => ({ ...tree, ...STAGE[tree.stage] })), ...land.things.map(thing => ({ ...thing, growthStage: 3 as const }))].flatMap(({ kind, growthStage, ...at }) => {
    const tileX = at.x - x, tileY = at.y - y, key = `${tileX},${tileY}`, definition = runtimeResourceDefinition(registry, kind);
    if (!farmOwnsTile(tileX, tileY) || farmHouseCovers(house, tileX, tileY) || taken.has(key) || definition === null) return [];
    if (definition.wild !== undefined || definition.interaction.mode === 'fish' || (definition.interaction.mode === 'mine' && !isBreakableRockKind(kind, registry))) return [];
    taken.add(key);
    // In the same drawer as planted trees, so the island's own upkeep never touches it.
    return [{ growthStage, resource: { id: Number(plantedFruitTreeId(spaceId, tileX, tileY)), kind, tileX, tileY } as GeneratedSurvivalResource }];
  });
}

interface IslandResource { readonly id: bigint; readonly kind: string; readonly spaceId: number }
/** What happens on the island to something that grew in a new plot: trees and stones are on the farm now, veins and shoals turn up elsewhere. */
export const farmTakesFromIsland = (row: IslandResource, registry: ContentRegistry): 'gone' | 'moves' => legacySurfaceOreSlot(row, registry) !== null
  || row.id >= BigInt(FISH_POOL_RESOURCE_ID_BASE) && row.id < BigInt(FISH_POOL_RESOURCE_ID_BASE) + 100_000n && runtimeResourceDefinition(registry, row)?.interaction.mode === 'fish' ? 'moves' : 'gone';

/** The chunks of a space or of the island that touch a square of tiles. */
export function chunksOver(spaceId: number, tileX: number, tileY: number, side: number): readonly [number, number, number][] {
  const chunk = (tile: number): number => Math.floor(tile / SURVIVAL_CHUNK_TILES), out: [number, number, number][] = [];
  for (let y = chunk(tileY); y <= chunk(tileY + side - 1); y += 1) for (let x = chunk(tileX); x <= chunk(tileX + side - 1); x += 1) out.push([spaceId, x, y]);
  return out;
}
export const farmChunks = (spaceId: number): readonly [number, number, number][] => chunksOver(spaceId, FARM_SPACE_FIRST_TILE, FARM_SPACE_FIRST_TILE, FARM_SPACE_PLOT_TILES);
export const islandChunks = (plot: FarmPlotPlace, side: number): readonly [number, number, number][] => chunksOver(TOPSIDE_SPACE_ID, plot.tileX, plot.tileY, side);
