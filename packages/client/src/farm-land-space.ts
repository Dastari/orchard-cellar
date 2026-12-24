import { runtimeResourceDefinition, survivalResourceInitialHealth, type CollisionMap, type ContentRegistry, type GeneratedSurvivalDecoration } from '@orchard/sim';
import { farmKindAt, farmLand, farmLevelAt, type FarmLand } from '@orchard/sim/farm-land';
import { farmGroundFromChunks, type FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { farmLook, farmLookFromChunks, type FarmLook } from '@orchard/sim/farm-land-look';
import type { FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { readFarmLand } from '@orchard/sim/farm-land-record';
import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { farmCollision, farmShift, farmUseRefusal } from '@orchard/sim/farm-site';
import { farmLandWithStairs, type FarmStair } from '@orchard/sim/farm-stairs';
import { FARM_SPACE_FIRST_TILE as FIRST, FARM_SPACE_PLOT_TILES as SIDE, FARM_SPACE_SIZE_TILES as SPACE } from '@orchard/sim/spaces';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { FarmMadePictures } from './farm-pictures.js';
import type { RenderWorldResource } from './gameplay-painter-inputs.js';

/**
 * A farm on the land of the island as the player's game shows it (wiki: Roadmap/Farms From the Land): the land of the farm from the stored row, and beyond the
 * line what the island has there, made from the published map with the same code. So the river goes on where it should. What stops feet is the world's own map.
 */
export interface FarmPlotRow { readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly ground: ArrayLike<number> }
export interface FarmSpace {
  /** `land` with the stairs the owner built, `bare` without. */
  readonly plot: FarmPlotPlace; readonly land: FarmLand; readonly bare: FarmLand;
  /** With what the painters are told about the look of the land. */
  readonly terrain: TerrainArray & Omit<FarmLook, 'cellParts'>;
  readonly ground: CollisionMap; readonly water: CollisionMap;
  /** Trees and stones beyond the line. They are seen, never felled. */
  readonly beyond: readonly RenderWorldResource[];
  readonly flowers: readonly GeneratedSurvivalDecoration[];
}

/** The stairs of a farm next door, in tiles of its own space. */
export interface FarmNextStairs { readonly plot: FarmPlotPlace; readonly stairs: readonly FarmStair[] }
const named = (stairs: readonly FarmStair[]): string => stairs.map(({ kind, climb, tileX, tileY }) => `${kind} ${climb} ${tileX} ${tileY}`).sort().join();
/** Island tiles round the plot that decide what is seen beyond the line. */
const REACH = 26;
/** No stair is longer than this, so one that begins so far inside what is seen lies in it wholly. */
const HIGHEST = 16;
const STAGE = { mature: 3, young: 2, sapling: 1 } as const;
/** The land of the farm the player is on, made once for each state of the island and of the content. */
export class FarmSpaceKeeper {
  /** `pictures`: names the painted pictures of a new land, if this game paints any. */
  constructor(private readonly pictures: ((terrain: FarmSpace['terrain']) => FarmMadePictures) | null = null) {}
  #key = '';
  #space: FarmSpace | null = null;
  #made = 0;
  /** The look of the land, by the place of the farm and the state of the island. Stairs do not change it. */
  #look: { readonly key: string; readonly look: FarmLook } | null = null;
  of(row: FarmPlotRow | null, patch: { readonly key: string; readonly source?: FarmChunkSource } | undefined, version: number, registry: ContentRegistry, stairs: readonly FarmStair[] = [], next: readonly FarmNextStairs[] = []): FarmSpace | null {
    if (row === null || patch?.source === undefined) return null;
    const place = `${row.spaceId}:${row.tileX}:${row.tileY}:${patch.key}:${version}`, key = `${place}:${registry.contentHash}:${named(stairs)}:${next.map(({ plot, stairs: theirs }) => `${plot.tileX},${plot.tileY}=${named(theirs)}`).join(';')}`;
    // Everything drawn from this land is kept under its version, so land with other stairs is another version.
    if (key !== this.#key) {
      const space = farmSpace(row, patch.source, version * 1_000_003 + this.#made, registry, stairs, next, this.#look?.key === place ? this.#look.look : null);
      if (space !== null) { const { cellParts = new Map(), landSquares, stillWater } = space.terrain; this.#look = { key: place, look: { cellParts, ...(landSquares === undefined ? {} : { landSquares }), ...(stillWater === undefined ? {} : { stillWater }) } }; }
      this.#key = key; this.#made += 1;
      this.#space = space && { ...space, terrain: { ...space.terrain, ...this.pictures?.(space.terrain) } };
    }
    return this.#space;
  }
}

/** The line and the tile over it, where one leaves: nothing that is only seen stands there. */
const near = (tileX: number, tileY: number): boolean => tileX >= FIRST - 1 && tileY >= FIRST - 1 && tileX <= FIRST + SIDE && tileY <= FIRST + SIDE;
const roll = (x: number, y: number): number => { const mixed = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1); return ((mixed ^ mixed >>> 15) >>> 0) % 1_000; };

/** Null while a piece of the map round the farm is not there yet. */
export function farmSpace(row: FarmPlotRow, source: FarmChunkSource, version: number, registry: ContentRegistry, built: readonly FarmStair[] = [], next: readonly FarmNextStairs[] = [], known: FarmLook | null = null): FarmSpace | null {
  const bare = readFarmLand(Uint8Array.from(row.ground));
  if (bare === null) throw new Error(`farm_land_unreadable:${row.spaceId}`);
  const plot = { tileX: row.tileX, tileY: row.tileY }, shift = farmShift(plot), land = farmLandWithStairs(bare, plot, built), island = farmGroundFromChunks(source, plot, REACH), shown = known === null ? farmLookFromChunks(source, plot, REACH) : null;
  if (island === null || (known === null && shown === null)) return null;
  const wide = next.reduce((all, { plot: place, stairs }) => {
    const { x, y } = farmShift(place), seen = (at: number, from: number): boolean => at - from >= HIGHEST && at - from < SPACE - HIGHEST;
    return farmLandWithStairs(all, place, stairs.filter(({ tileX, tileY }) => seen(tileX + x, shift.x) && seen(tileY + y, shift.y)));
  }, farmLand(island, shift.x, shift.y, SPACE, SPACE)), size = SPACE * SPACE;
  const biomes = new Uint8Array(size), elevations = new Int16Array(size), cliffFamilies = new Uint8Array(size), families = [...new Set([...land.cliffs, ...wide.cliffs])];
  const own = (x: number, y: number): boolean => x >= land.x && y >= land.y && x < land.x + land.width && y < land.y + land.height;
  for (let tileY = 0; tileY < SPACE; tileY += 1) for (let tileX = 0; tileX < SPACE; tileX += 1) {
    const at = tileY * SPACE + tileX, x = tileX + shift.x, y = tileY + shift.y, from = own(x, y) ? land : wide;
    biomes[at] = biomeOf(farmKindAt(from, x, y));
    elevations[at] = farmLevelAt(from, x, y);
    cliffFamilies[at] = families.indexOf(from.cliffs[from.cliff[(y - from.y) * from.width + x - from.x]!]!) + 1;
  }
  const here = (stair: TerrainTransition): TerrainTransition => ({ ...stair, lowerTileX: stair.lowerTileX - shift.x, lowerTileY: stair.lowerTileY - shift.y, upperTileX: stair.upperTileX - shift.x, upperTileY: stair.upperTileY - shift.y });
  // A stair belongs to the land its foot stands on, so none is there twice.
  const stairs = [...land.stairs, ...wide.stairs.filter(({ lowerTileX, lowerTileY }) => !own(lowerTileX, lowerTileY))].map(here);
  const ground = farmCollision(land, plot, 'ground'), water = farmCollision(land, plot, 'water');
  // The farm's own land keeps its shape when the island changes, and looks like the island as it is: one look on both sides of the line.
  const seen = (x: number, y: number): FarmLand => own(x, y) ? land : wide;
  const look = known ?? farmLook(shown!, { x: shift.x, y: shift.y, width: SPACE, height: SPACE, kind: (x, y) => farmKindAt(seen(x, y), x, y), level: (x, y) => farmLevelAt(seen(x, y), x, y), clear: (x, y) => near(x - shift.x, y - shift.y) });
  const terrain: FarmSpace['terrain'] = {
    spaceId: row.spaceId, seed: 0, version, width: SPACE, height: SPACE, generator: 'homestead', projectionStyle: 'raised', baseDatum: 0, fixedTerrainPlane: null,
    defaultCliffFamily: families[0] ?? 'stone_1', cliffFamilyIds: families, cliffFamilies, biomes, elevations, terrainTransitions: stairs, blocked: ground.blocked,
    ...(ground.traversalChannels === undefined ? {} : { traversalChannels: ground.traversalChannels }),
    horseJumpableTerrain: new Uint8Array(size), dirtCliffRoles: new Uint8Array(size), dirtTerraces: new Uint8Array(size), ...look,
  };
  const inForest = (tileX: number, tileY: number): boolean => look.cellParts.get(tileY * SPACE + tileX)?.some(({ slot, family }) => slot === 'forest' && family !== 'under') ?? false;
  return { plot, land, bare, terrain, ground, water, beyond: beyondTheLine(row.spaceId, wide, shift, registry).filter(({ tileX, tileY }) => !inForest(tileX, tileY)), flowers: flowersOf(wide, shift).filter(({ tileX, tileY }) => !inForest(tileX, tileY)) };
}
function biomeOf(kind: string): number {
  const at = SURVIVAL_BIOMES.indexOf(kind as typeof SURVIVAL_BIOMES[number]);
  return at < 0 ? SURVIVAL_BIOMES.indexOf('plains') : at;
}

function beyondTheLine(spaceId: number, wide: FarmLand, shift: { readonly x: number; readonly y: number }, registry: ContentRegistry): readonly RenderWorldResource[] {
  const taken = new Set<number>();
  return [...wide.trees.map(({ kind, x, y, stage }) => ({ kind, x, y, growthStage: STAGE[stage] })), ...wide.things.map(({ kind, x, y }) => ({ kind, x, y, growthStage: 3 as const }))].flatMap(({ kind, x, y, growthStage }) => {
    const tileX = x - shift.x, tileY = y - shift.y, at = tileY * SPACE + tileX, row = near(tileX, tileY) || taken.has(at) ? null : seenResource(spaceId, kind, tileX, tileY, growthStage, registry);
    if (row === null) return [];
    taken.add(at);
    return [row];
  });
}
/** A tree or stone beyond the line, as a row that is only looked at. */
export function seenResource(spaceId: number, kind: string, tileX: number, tileY: number, growthStage: number, registry: ContentRegistry, depleted = false): RenderWorldResource | null {
  const definition = runtimeResourceDefinition(registry, kind);
  return definition === null ? null : {
    id: 8_000_000_000n + BigInt(tileY * SPACE + tileX), kind, tileX, tileY, chunkX: Math.floor(tileX / 16), chunkY: Math.floor(tileY / 16), health: depleted ? 0 : survivalResourceInitialHealth(kind, growthStage, registry), depleted,
    spaceId, growthStage, regrowthProgress: 24, miningClass: '', richness: 0, maximumRichness: 0, yieldProgress: 0, yieldsProduced: 0, producedOre: false, spawnSiteId: 0n, activationOrdinal: 0, respawnAtTick: 0n,
    miningClaimedBy: undefined, miningPartyId: undefined, miningClaimUntilTick: 0n, definitionId: definition.id, fruitReadyAtTick: 0n, ambientOnly: true,
  };
}
/** Grass and flowers beyond the line, where plants grow. */
function flowersOf(wide: FarmLand, shift: { readonly x: number; readonly y: number }): readonly GeneratedSurvivalDecoration[] {
  const out: GeneratedSurvivalDecoration[] = [];
  for (let tileY = 1; tileY < SPACE - 1; tileY += 1) for (let tileX = 1; tileX < SPACE - 1; tileX += 1) {
    const x = tileX + shift.x, y = tileY + shift.y, lot = roll(x, y);
    if (lot >= 28 || near(tileX, tileY) || farmLandRule(farmKindAt(wide, x, y))?.plough !== 'soil') continue;
    const [kind, variants] = lot < 8 ? ['nature_flower', 5] as const : lot < 16 ? ['nature_flower_grass', 15] as const : ['nature_grass', 3] as const;
    out.push({ id: 6_000_000_000 + tileY * SPACE + tileX, kind, tileX, tileY, variant: lot % variants, animationOffset: lot % 96 });
  }
  return out;
}

const buildable = new WeakMap<FarmSpace, readonly (readonly [number, number])[]>();
/** The tiles one can build on, each at its height. Cliffs, water, stairs and the strip along the line stay clear, so one sees at once where there is room. */
export function drawFarmBuildGrid(context: CanvasRenderingContext2D, farm: FarmSpace, lift: (tileX: number, tileY: number) => number, cameraX: number, cameraY: number, scale: number): void {
  let tiles = buildable.get(farm);
  if (tiles === undefined) buildable.set(farm, tiles = Array.from({ length: SIDE * SIDE }, (_, n) => [FIRST + n % SIDE, FIRST + Math.floor(n / SIDE)] as const).filter(([tileX, tileY]) => farmUseRefusal(farm, [{ tileX, tileY }], 'build') === null));
  context.fillStyle = 'rgba(255, 225, 137, 0.055)'; context.strokeStyle = 'rgba(255, 241, 184, 0.22)'; context.lineWidth = 1;
  const { width, height } = context.canvas, size = 16 * scale;
  context.beginPath();
  for (const [tileX, tileY] of tiles) {
    const x = Math.round((tileX * 16 - cameraX) * scale), y = Math.round((tileY * 16 - lift(tileX, tileY) - cameraY) * scale);
    if (x + size < 0 || y + size < 0 || x > width || y > height) continue;
    context.fillRect(x, y, size, size); context.rect(x + .5, y + .5, size, size);
  }
  context.stroke();
}
