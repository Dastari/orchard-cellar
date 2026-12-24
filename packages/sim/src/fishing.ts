import { activityExperience, BOOTSTRAP_PROGRESSION } from './progression.js';
import { resolveModifierTarget, type Modifier } from './modifiers.js';

/** A fish dish helps only with the catch: one point is one point on the d20 that decides how good a catch is. */
export function catchBonusModifiers(modifiers: readonly Modifier[]): readonly Modifier[] {
  const value = resolveModifierTarget('catchBonus', 0, modifiers);
  return value === 0 ? [] : [{ id: 'food.catch', target: 'checkBonus', layer: 'flat', value, source: 'effect' }];
}
export const FISHING_CAST_TICKS = 80n;

/** Master Angler: the fish bites half a second sooner per rank. */
export function fishingCastTicks(masterAngler = 0): bigint {
  return FISHING_CAST_TICKS - BigInt(10 * Math.min(3, Math.max(0, Math.floor(masterAngler))));
}
export const FISH_POOL_ACTIVE_CAP = 24;
/** The generated island's 5x5-deep pond interiors cannot fit 24 pools at ten
 * tiles apart (the deterministic maximum is below twenty). Six preserves a
 * visible gap while allowing the documented active population in this map. */
export const FISH_POOL_MIN_SPACING_TILES = 6;
export const FISH_POOL_MIN_RICHNESS = 2;
export const FISH_POOL_MAX_RICHNESS = 4;
export const FISHING_CATCH_FARMING_XP = activityExperience(BOOTSTRAP_PROGRESSION, 'fish_catch');
export const FISHING_POOL_DEPLETION_FARMING_XP = activityExperience(BOOTSTRAP_PROGRESSION, 'fish_depletion');
