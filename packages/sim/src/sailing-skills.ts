import { mountedSpeed } from './boats.js';
import { movePlayerAtSpeed, movePlayerAtSpeedPermille } from './movement.js';
import type { CollisionMap, Direction, PlayerState } from './state.js';
import { trainedSkillCapabilities } from './skill-effects.js';
import { DISCOVERY_REGION_TILES } from './explorer-skills.js';
import { survivalBiomeBlocksMovement, type SurvivalBiome } from './survival-biomes.js';
import { directionUnitVector } from './tile-targeting.js';
import type { ContentRegistry } from './content/registry.js';

/** Sailing is a branch of the Journeyman track (stored as `explorer`). These are the rules behind it. */
export interface SailingSkillEffects {
  readonly legs: number;
  readonly trim: number;
  readonly pilot: boolean;
  readonly stowage: number;
  readonly lantern: number;
}

export function sailingSkillEffects(registry: ContentRegistry, ranks: Readonly<Record<string, number>>): SailingSkillEffects {
  const capabilities = trainedSkillCapabilities(registry, ranks);
  return {
    legs: capabilities.get('sailing_legs') ?? 0, trim: capabilities.get('sailing_trim') ?? 0,
    pilot: (capabilities.get('sailing_pilot') ?? 0) > 0, stowage: capabilities.get('sailing_stowage') ?? 0,
    lantern: capabilities.get('sailing_lantern') ?? 0,
  };
}

/** The boat that sails; the others are rowed. */
export const SAILING_BOAT_KIND = 'orchard_sloop';
export const SEA_LEGS_PERCENT = 5;
export const SAIL_TRIM_PERCENT = 4;
/** Fair Wind, a spell that was called on the quay; how much it gives is in `spell-world-numbers.ts`. */
export const FAIR_WIND_EFFECT = 'fair_wind';

/** Speed of a boat in thousandths. The world and the client's prediction both use it. Wind counts as coming from the side
 * when it blows more across the course than along it. `fairWindPercent` goes to every boat, and twice to a sail. */
export function boatSpeedPermille(
  skills: Pick<SailingSkillEffects, 'legs' | 'trim'>, boatKind: string,
  [windX, windY]: readonly [number, number], direction: Direction | null, fairWindPercent = 0,
): number {
  if (direction === null) return 1000;
  const [courseX, courseY] = directionUnitVector(direction);
  const across = Math.abs(windX * courseY - windY * courseX) > Math.hypot(windX, windY) * Math.SQRT1_2 - 1e-9;
  return 1000 + skills.legs * SEA_LEGS_PERCENT * 10 + fairWindPercent * (boatKind === SAILING_BOAT_KIND ? 20 : 10)
    + (boatKind === SAILING_BOAT_KIND && across ? skills.trim * SAIL_TRIM_PERCENT * 10 : 0);
}

/** One step of somebody riding or sailing. The world and the client's prediction both call it. */
export function movePlayerMounted(
  player: PlayerState, direction: Direction | null, map: CollisionMap, mountKind: string | undefined, permille: number,
): PlayerState {
  const speed = mountedSpeed(mountKind);
  return permille <= 1000 && Number.isInteger(speed) ? movePlayerAtSpeed(player, direction, map, speed)
    : movePlayerAtSpeedPermille(player, direction, map, Math.round(speed * permille));
}

/** Whether the discovery region of a tile has a coast: open sea and land to stand on. Sailing there for the first time is
 * worth more than walking there. Looked at once for every region a player finds, never every step. */
export function regionHasCoast(tileX: number, tileY: number, biomeAt: (tileX: number, tileY: number) => SurvivalBiome | undefined): boolean {
  const left = Math.floor(tileX / DISCOVERY_REGION_TILES) * DISCOVERY_REGION_TILES;
  const top = Math.floor(tileY / DISCOVERY_REGION_TILES) * DISCOVERY_REGION_TILES;
  let sea = false, land = false;
  for (let y = top; y < top + DISCOVERY_REGION_TILES; y += 1) {
    for (let x = left; x < left + DISCOVERY_REGION_TILES; x += 1) {
      const biome = biomeAt(x, y);
      if (biome === undefined) continue;
      if (biome === 'water') sea = true;
      else if (!survivalBiomeBlocksMovement(biome)) land = true;
      if (sea && land) return true;
    }
  }
  return false;
}

/** Stowage: more stacks fit in a hold. A boat without a hold gets none. */
export const STOWAGE_STACKS = 2;
export const stowedCapacity = (capacity: number, rank: number): number => (capacity > 0 ? capacity + rank * STOWAGE_STACKS : capacity);

/** Lantern Watch: a light somebody carries reaches farther while they sail. */
export const LANTERN_WATCH_TILES = 2;
/** Coast Pilot: how far shallows and reefs show on the small map. */
export const COAST_PILOT_TILES = 40;
