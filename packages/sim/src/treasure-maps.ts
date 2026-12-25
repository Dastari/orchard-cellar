import type { ContentRegistry } from './content/registry.js';
import { SURVIVAL_CHUNK_TILES } from './survival-dimensions.js';

/** Treasure maps (wiki Systems/Treasure Maps): a drawing with a cross beside a tree somewhere on the island. Where the
 * cross is, is decided when somebody reads the map, away from them but within a walk. Every number is a balance row. */
export const TREASURE_MAP = 'treasure_map';
export const TREASURE_LOOT = 'loot:buried_treasure';
export interface TreasureNumbers {
  readonly nearestTiles: number; readonly farthestTiles: number;
  /** How near to the cross one has to stand to dig. */
  readonly reachTiles: number;
  /** After so many minutes the map may be read afresh, for a cross that somebody cannot get to. */
  readonly freshMinutes: number;
}
export interface TreasurePlace { readonly tileX: number; readonly tileY: number }

export function treasureNumbers(registry: ContentRegistry): TreasureNumbers {
  const read = (slug: string, usual: number): number => {
    const row = registry.balances.get(`balance:${slug}`);
    return row !== undefined && row.retired !== true && 'value' in row && typeof row.value === 'number' ? row.value : usual;
  };
  return { nearestTiles: read('treasure_nearest_tiles', 40), farthestTiles: read('treasure_farthest_tiles', 140), reachTiles: read('treasure_reach_tiles', 2), freshMinutes: read('treasure_fresh_minutes', 60) };
}

const between = (left: TreasurePlace, right: TreasurePlace): number => Math.hypot(left.tileX - right.tileX, left.tileY - right.tileY);
export const treasureDistanceFits = (numbers: TreasureNumbers, here: TreasurePlace, there: TreasurePlace): boolean => (
  between(here, there) >= numbers.nearestTiles && between(here, there) <= numbers.farthestTiles);
export const besideTreasure = (numbers: TreasureNumbers, here: TreasurePlace, there: TreasurePlace): boolean => (
  Math.max(Math.abs(here.tileX - there.tileX), Math.abs(here.tileY - there.tileY)) <= numbers.reachTiles);
export const treasureMayMove = (numbers: TreasureNumbers, readMicros: bigint, nowMicros: bigint): boolean => (
  nowMicros - readMicros >= BigInt(numbers.freshMinutes) * 60_000_000n);

/** The squares of the island where the cross may be, in the order in which they are tried. `roll` gives the next number from 0 up to 1. */
export function treasureChunks(numbers: TreasureNumbers, here: TreasurePlace, sizeTiles: number, roll: () => number): readonly { readonly chunkX: number; readonly chunkY: number }[] {
  const side = SURVIVAL_CHUNK_TILES, most = Math.ceil(sizeTiles / side) - 1, chunk = (tile: number) => Math.min(most, Math.max(0, Math.floor(tile / side))), found: { chunkX: number; chunkY: number }[] = [];
  for (let chunkY = chunk(here.tileY - numbers.farthestTiles); chunkY <= chunk(here.tileY + numbers.farthestTiles); chunkY += 1) {
    for (let chunkX = chunk(here.tileX - numbers.farthestTiles); chunkX <= chunk(here.tileX + numbers.farthestTiles); chunkX += 1) {
      if (treasureDistanceFits(numbers, here, { tileX: (chunkX + 0.5) * side, tileY: (chunkY + 0.5) * side })) found.push({ chunkX, chunkY });
    }
  }
  for (let index = found.length - 1; index > 0; index -= 1) { const other = Math.floor(roll() * (index + 1)); [found[index], found[other]] = [found[other]!, found[index]!]; }
  return found;
}

const WINDS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;
/** What the drawing says to somebody who stands here: "Under an oak, some 80 steps to the north-east". */
export function treasureWords(tree: string, here: TreasurePlace, there: TreasurePlace): string {
  const x = there.tileX - here.tileX, y = there.tileY - here.tileY, far = Math.hypot(x, y), name = tree.toLowerCase(), under = `Under ${/^[aeiou]/u.test(name) ? 'an' : 'a'} ${name}`;
  if (far < 8) return `${under}, very near`;
  return `${under}, some ${Math.max(10, Math.round(far / 10) * 10)} steps to the ${WINDS[(Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8]!}`;
}
