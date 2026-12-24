import type { ItemContentDefinition } from './content/definitions.js';

/**
 * The spyglass (wiki Decisions/UI-D6, Roadmap/Instruments): from a hill or a ship one sees a round piece of the world far
 * away, and nothing of what is near. The world grants it; the client only asks and draws.
 */
export const SPYGLASS = {
  /** From the eye to the middle of the round, and from there to its rim, in tiles: one sees from 30 to 50. */
  distance: 40, radius: 10,
  /** Which ways one can look: 0 is north, then clockwise. */
  ways: 16,
  /** How high above the lowest land one has to stand. */
  height: 1,
  /** Between two turns, in ticks of the world: each turn makes the world send another piece of land. */
  turnTicks: 10,
} as const;
/** What makes an item a spyglass. */
export const SPYGLASS_TAG = 'utility.spyglass';
export const isSpyglass = (item: Pick<ItemContentDefinition, 'tags'> | null | undefined): boolean => item?.tags.includes(SPYGLASS_TAG) === true;

/** The middle of the round for each way. Written down, because browsers may differ in the last digit of Math.sin. */
const EAST = [0, 15, 28, 37, 40, 37, 28, 15, 0, -15, -28, -37, -40, -37, -28, -15] as const;
export const isSpyglassWay = (way: number): boolean => Number.isInteger(way) && way >= 0 && way < SPYGLASS.ways;
/** The tile in the middle of the round. It may lie outside the map; there is nothing to see there. */
export function spyglassCentre(tileX: number, tileY: number, way: number): { readonly tileX: number; readonly tileY: number } {
  return { tileX: tileX + EAST[way]!, tileY: tileY - EAST[(way + 4) % SPYGLASS.ways]! };
}
/** The way that comes nearest to a direction on the screen, or null for none. Only for the player's own hand. */
export function spyglassWay(right: number, down: number): number | null {
  if (right === 0 && down === 0) return null;
  return (Math.round(Math.atan2(right, -down) * SPYGLASS.ways / (2 * Math.PI)) + SPYGLASS.ways) % SPYGLASS.ways;
}
/** One step towards a wanted way, over the shorter side. */
export function spyglassTurn(way: number, wanted: number): number {
  const round = SPYGLASS.ways, off = (wanted - way + round) % round;
  return off === 0 ? way : (way + (off <= round / 2 ? 1 : -1) + round) % round;
}

/** How a body stands that looks that way. */
export function spyglassFacing(way: number): 'up' | 'right' | 'down' | 'left' {
  return way <= 1 || way === 15 ? 'up' : way < 7 ? 'right' : way <= 9 ? 'down' : 'left';
}

export interface SpyglassPlace {
  /** The outer world: rooms, farms and caves have nothing far away to show. */ readonly outside: boolean;
  /** Aboard any ship or boat, at the helm or not. */ readonly aboard: boolean;
  /** Levels above the lowest land. */ readonly height: number;
}
/** Why nobody can look out from here, or null. */
export function refuseSpyglass({ outside, aboard, height }: SpyglassPlace): string | null {
  if (!outside) return 'There is nothing far away to see from here';
  return aboard || height >= SPYGLASS.height ? null : 'Too low to see far. Climb a hill or go aboard a ship';
}
