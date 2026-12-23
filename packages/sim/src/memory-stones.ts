import type { Lodestone, LodestoneLook, LodestoneNetwork } from './travel.js';

/**
 * Memory stones: what one is called, which land its hole shows and how its place is named. The same for the server that
 * marks and the client that lists. Rules: wiki `Roadmap/Spellbook`, chapter Memory stone.
 *
 * A bag cell has room for one number of its own, its durability. For an empty stone that is the journeys left in it. A
 * marked stone keeps the number of its mark there instead; the journeys and the place stand with the mark.
 */
export const EMPTY_MEMORY_STONE = 'memory_stone';
/** Marked, but no journeys are left. */
export const WORN_MEMORY_STONE = 'memory_stone_worn';
const LANDS: Readonly<Record<LodestoneLook, string>> = { grass: 'memory_stone_home', sand: 'memory_stone_desert', fern: 'memory_stone_forest', falls: 'memory_stone_falls', ash: 'memory_stone_ash' };
const MARKED: ReadonlySet<string> = new Set([...Object.values(LANDS), WORN_MEMORY_STONE]);
export const isMarkedStone = (itemKind: string): boolean => MARKED.has(itemKind);
export const isMemoryStone = (itemKind: string): boolean => itemKind === EMPTY_MEMORY_STONE || isMarkedStone(itemKind);
/** The stone as it looks with a place in it. */
export const markedStone = (look: LodestoneLook, journeys: number): string => journeys > 0 ? LANDS[look] : WORN_MEMORY_STONE;
export const isLodestoneLook = (look: string): look is LodestoneLook => Object.hasOwn(LANDS, look);

export const MEMORY = {
  /** Numbers of marks: they must fit into the durability of a cell. */ numbers: 60_000,
  /** A character has at most so many places; the oldest is forgotten for a new one. */ marks: 64,
} as const;

/** How far the land of a lodestone reaches, in tiles, at home and across the sea. */
const HOME_REACH = 40, FAR_REACH = 90;
const nearest = (network: LodestoneNetwork, tileX: number, tileY: number): { stone: Lodestone; far: number } => {
  let stone = network.stones[0]!, far = Infinity; for (const one of network.stones) { const d = Math.hypot(one.tileX - tileX, one.tileY - tileY); if (d < far) { far = d; stone = one; } }
  return { stone, far };
};
/** The land round a tile: how it looks, and the island it belongs to. Meadow where no stone is near. */
export function landRound(network: LodestoneNetwork, tileX: number, tileY: number): { readonly look: LodestoneLook; readonly land: string } {
  const { stone, far } = nearest(network, tileX, tileY); return far < (stone.land === network.homeLand ? HOME_REACH : FAR_REACH) ? { look: stone.look, land: stone.land } : { look: 'grass', land: network.homeLand };
}
const WINDS = ['East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'North', 'North-east'] as const;
/** What a place is called: by the lodestone it lies nearest to. */
export function placeName(network: LodestoneNetwork, place: { readonly spaceId: number; readonly tileX: number; readonly tileY: number }): { readonly name: string; readonly tiles: number } {
  if (place.spaceId !== network.spaceId) return { name: 'Your farm', tiles: 0 };
  const { stone, far } = nearest(network, place.tileX, place.tileY), tiles = Math.round(far); if (tiles <= 6) return { name: `By the ${stone.name}`, tiles: 0 };
  const wind = WINDS[(Math.round(Math.atan2(place.tileY - stone.tileY, place.tileX - stone.tileX) / (Math.PI / 4)) + 8) % 8]!; return { name: `${wind} of the ${stone.name}`, tiles };
}
/** Everything the holder can read off a marked stone. */
export interface MemoryMark { readonly number: number; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly look: string; readonly journeys: number }
