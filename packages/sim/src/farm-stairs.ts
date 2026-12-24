/**
 * Stairs an owner builds on a farm with cliffs (wiki: Roadmap/Farms From the Land, "Stairs the owner builds"). They belong to the farm alone; the island's
 * cliff stays as it is. World and client ask the same functions, so what the player is shown is what the world builds.
 */
import { farmKindAt, farmLevelAt, type FarmLand } from './farm-land.js';
import { farmFreeStrip, type FarmPlotPlace } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';
import { farmFeetTile, farmHouseCovers, farmOwnsTile, farmShift, farmTilesReached, type FarmTile } from './farm-site.js';
import type { CollisionMap, Vec2Fixed } from './state.js';
import type { TerrainTransition } from './terrain-elevation.js';

/** Which way one climbs. From the north a stair would lie hidden behind its rock, so there is none. */
export type FarmStairClimb = 'up' | 'right' | 'left';
export type FarmStairKind = NonNullable<TerrainTransition['made']>;
/** `wide`: tiles side by side. `beside`: so many more tiles of straight cliff on each side. `price`: for one step of height, all of it given back. */
export const FARM_STAIRS: Readonly<Record<FarmStairKind, { readonly displayName: string; readonly wide: 1 | 3; readonly beside: number; readonly price: readonly { readonly itemKind: string; readonly quantity: number }[] }>> = {
  wood: { displayName: 'Wooden Stair', wide: 1, beside: 0, price: [{ itemKind: 'beam', quantity: 2 }, { itemKind: 'plank', quantity: 4 }] },
  stone: { displayName: 'Stone Stair', wide: 3, beside: 2, price: [{ itemKind: 'cut_stone', quantity: 12 }] },
};
export const isFarmStairKind = (kind: string): kind is FarmStairKind => Object.hasOwn(FARM_STAIRS, kind);
export const isFarmStairClimb = (climb: string): climb is FarmStairClimb => Object.hasOwn(AHEAD, climb);

/** By its middle tile at the foot, on the low ground, in tiles of the farm's space. */
export interface FarmStair extends FarmTile { readonly kind: FarmStairKind; readonly climb: FarmStairClimb }
const AHEAD = { up: [0, -1], right: [1, 0], left: [-1, 0] } as const;

/** Tiles of one lane, the foot first. `along`: which lane, 0 in the middle. */
const laneTile = ({ tileX, tileY, climb }: FarmStair, along: number, ahead: number): FarmTile => {
  const [dx, dy] = AHEAD[climb];
  return { tileX: tileX + dx * ahead + (dy === 0 ? 0 : along), tileY: tileY + dy * ahead + (dx === 0 ? 0 : along) };
};
const lanes = (kind: FarmStairKind, more = 0): readonly number[] => { const half = (FARM_STAIRS[kind].wide - 1) / 2 + more; return Array.from({ length: half * 2 + 1 }, (_, n) => n - half); };
const height = (land: FarmLand, plot: FarmPlotPlace) => { const shift = farmShift(plot); return ({ tileX, tileY }: FarmTile): number => farmLevelAt(land, tileX + shift.x, tileY + shift.y); };
/** Steps of height from the foot to the top. A cliff of two steps takes two flights, cut into the hill. */
export function farmStairSteps(land: FarmLand, plot: FarmPlotPlace, stair: FarmStair): number { const level = height(land, plot); return level(laneTile(stair, 0, 1)) - level(stair); }
/** Every tile the stair lies on, foot and top included. */
export const farmStairTiles = (stair: FarmStair, steps: number): readonly FarmTile[] => lanes(stair.kind).flatMap(along => Array.from({ length: steps + 1 }, (_, ahead) => laneTile(stair, along, ahead)));
export const farmStairPrice = (kind: FarmStairKind, steps: number): readonly { readonly itemKind: string; readonly quantity: number }[] => FARM_STAIRS[kind].price.map(({ itemKind, quantity }) => ({ itemKind, quantity: quantity * steps }));

export type FarmStairRefusal =
  /** No cliff that rises this way. */ | 'no_cliff'
  /** The edge bends here. */ | 'bends'
  /** Water, ice or rock at the foot or at the top, or no room to step off. */ | 'no_room'
  /** Another stair is there. */ | 'stair'
  /** Against the line of the farm or over it. */ | 'line'
  | 'house';

/** Why a stair cannot stand here, or null. `farm.land` holds the stairs that are built already. What stands on the ground is asked elsewhere. */
export function farmStairRefusal(farm: { readonly land: FarmLand; readonly plot: FarmPlotPlace }, stair: FarmStair, house: FarmTile | null = null): FarmStairRefusal | null {
  const { land, plot } = farm, level = height(land, plot), shift = farmShift(plot), onFarm = ({ tileX, tileY }: FarmTile): boolean => farmOwnsTile(tileX, tileY) && !farmFreeStrip([plot], tileX + shift.x, tileY + shift.y);
  if (!farmOwnsTile(stair.tileX, stair.tileY)) return 'line';
  const low = level(stair), steps = farmStairSteps(land, plot, stair);
  if (steps < 1) return 'no_cliff';
  const tiles = farmStairTiles(stair, steps);
  if (!tiles.every(onFarm)) return 'line';
  const taken = new Set(land.stairs.flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [`${lowerTileX - shift.x},${lowerTileY - shift.y}`, `${upperTileX - shift.x},${upperTileY - shift.y}`]));
  if (tiles.some(({ tileX, tileY }) => taken.has(`${tileX},${tileY}`))) return 'stair';
  if (house !== null && tiles.some(({ tileX, tileY }) => farmHouseCovers(house, tileX, tileY))) return 'house';
  const walks = ({ tileX, tileY }: FarmTile): boolean => farmLandRule(farmKindAt(land, tileX + shift.x, tileY + shift.y))?.walk === true;
  for (const along of lanes(stair.kind, FARM_STAIRS[stair.kind].beside)) {
    if (level(laneTile(stair, along, 0)) !== low || level(laneTile(stair, along, 1)) !== low + steps) return 'bends';
  }
  // Shoes keep half a tile off a southern edge, so a stair that runs sideways needs the hill to go on for one row south of it.
  if (stair.climb !== 'up') { const south = lanes(stair.kind).at(-1)! + 1; for (let ahead = 1; ahead <= steps; ahead += 1) if (level(laneTile(stair, south, ahead)) < low + ahead) return 'bends'; }
  // One steps on and off a stair straight ahead, so there is a free tile before it and one behind it.
  for (const along of lanes(stair.kind)) for (let ahead = -1; ahead <= steps + 1; ahead += 1) {
    const tile = laneTile(stair, along, ahead);
    if (level(tile) !== (ahead < 1 ? low : low + steps) || !walks(tile) || (taken.has(`${tile.tileX},${tile.tileY}`))) return 'no_room';
  }
  return null;
}

/** The ways a stair could go from the tile the player points at, whether that is the ground at the foot or the high ground at the edge; `facing` first. */
export function farmStairAt(farm: { readonly land: FarmLand; readonly plot: FarmPlotPlace }, kind: FarmStairKind, at: FarmTile, facing: string, house: FarmTile | null = null): { readonly stair: FarmStair; readonly refusal: FarmStairRefusal | null } {
  const climbs = (['up', 'right', 'left'] as const).slice().sort((a, b) => Number(b === facing) - Number(a === facing));
  let first: { readonly stair: FarmStair; readonly refusal: FarmStairRefusal | null } | null = null;
  for (const back of [0, 1]) for (const climb of climbs) {
    const [dx, dy] = AHEAD[climb], stair = { kind, climb, tileX: at.tileX - dx * back, tileY: at.tileY - dy * back }, refusal = farmStairRefusal(farm, stair, house);
    if (refusal === null) return { stair, refusal };
    // Better a word about the cliff that is there than about the one that is not.
    if (first === null || (first.refusal === 'no_cliff' && refusal !== 'no_cliff')) first = { stair, refusal };
  }
  return first!;
}

/** The land with these stairs in it: a flight for each step of height, and where a cliff is higher than one step a notch in the hill, one row for each. */
export function farmLandWithStairs(land: FarmLand, plot: FarmPlotPlace, stairs: readonly FarmStair[]): FarmLand {
  if (stairs.length === 0) return land;
  const levels = land.levels.slice(), shift = farmShift(plot), added: TerrainTransition[] = [];
  for (const stair of stairs) {
    const low = height(land, plot)(stair), steps = farmStairSteps(land, plot, stair);
    for (const along of lanes(stair.kind)) for (let up = 1; up <= steps; up += 1) {
      const from = laneTile(stair, along, up - 1), to = laneTile(stair, along, up), x = to.tileX + shift.x, y = to.tileY + shift.y;
      levels[(y - land.y) * land.width + x - land.x] = low + up;
      added.push({ contourLevel: low + up, kind: 'stairs', made: stair.kind, direction: stair.climb, lowerTileX: from.tileX + shift.x, lowerTileY: from.tileY + shift.y, upperTileX: x, upperTileY: y });
    }
  }
  return { ...land, levels, stairs: [...land.stairs, ...added] };
}

/** Whether somebody who can leave the farm on foot now could not any more. Nobody is held to a way they do not have already. */
export function farmShutsIn(before: CollisionMap, after: CollisionMap, people: readonly Vec2Fixed[]): boolean {
  if (people.length === 0) return false;
  const now = farmTilesReached(before), then = farmTilesReached(after);
  return people.some(at => { const tile = farmFeetTile(at); return now(tile) && !then(tile); });
}
