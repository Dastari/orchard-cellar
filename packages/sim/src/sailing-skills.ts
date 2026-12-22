import { trainedSkillCapabilities } from './skill-effects.js';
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

/** Speed of a boat in thousandths. The world and the client's prediction both use it. Wind counts as coming from the side
 * when it blows more across the course than along it. */
export function boatSpeedPermille(
  skills: Pick<SailingSkillEffects, 'legs' | 'trim'>, boatKind: string,
  wind: { readonly x: number; readonly y: number }, courseX: number, courseY: number,
): number {
  const length = Math.hypot(wind.x, wind.y) * Math.hypot(courseX, courseY);
  const across = length > 0 && Math.abs(wind.x * courseY - wind.y * courseX) > length * Math.SQRT1_2 - 1e-9;
  return 1000 + skills.legs * SEA_LEGS_PERCENT * 10
    + (boatKind === SAILING_BOAT_KIND && across ? skills.trim * SAIL_TRIM_PERCENT * 10 : 0);
}

/** Stowage: more stacks fit in a hold. A boat without a hold gets none. */
export const STOWAGE_STACKS = 2;
export const stowedCapacity = (capacity: number, rank: number): number => (capacity > 0 ? capacity + rank * STOWAGE_STACKS : capacity);

/** Lantern Watch: a light somebody carries reaches farther while they sail. */
export const LANTERN_WATCH_TILES = 2;
/** Coast Pilot: how far shallows and reefs show on the small map. */
export const COAST_PILOT_TILES = 40;
