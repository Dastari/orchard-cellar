import type { WeaponBlow } from './blows.js';
import type { ContentRegistry } from './content/registry.js';
import type { BowVolley } from './combat-skills.js';
import type { DrawSpecial, SpecialBlow, WeaponKindContentDefinition, WeaponBlows, WeaponDraw, ShieldGuard } from './content/weapon-kind-definition.js';

/** What the game asks about a weapon in the hand or a shield on the arm. Item kinds are written without `item:`, as everywhere. */
export function weaponKindOf(registry: ContentRegistry, itemKind: string): WeaponKindContentDefinition | null {
  const item = registry.items.get(`item:${itemKind}`), named = item?.retired === true ? undefined : item?.combat?.kind ?? item?.shield?.kind;
  return named === undefined ? null : registry.weaponKinds.get(named) ?? null;
}
export function weaponBlows(registry: ContentRegistry, itemKind: string): WeaponBlows | null { return weaponKindOf(registry, itemKind)?.blows ?? null; }
export function weaponDraw(registry: ContentRegistry, itemKind: string): WeaponDraw | null { return weaponKindOf(registry, itemKind)?.draw ?? null; }
export function shieldGuard(registry: ContentRegistry, itemKind: string): ShieldGuard | null { return weaponKindOf(registry, itemKind)?.guard ?? null; }
/** A weapon or lever that takes both hands leaves no arm for a shield. It hangs on the back until the hand is free again. */
export function strikesWithBothHands(registry: ContentRegistry, itemKind: string): boolean { const kind = weaponKindOf(registry, itemKind); return registry.items.get(`item:${itemKind}`)?.force !== undefined || kind?.blows !== undefined && kind.hands === 2; }

/** Every move somebody can be seen in: those of the weapon, and `push`, the one of the shield. */
export const SEEN_MOVES = ['light', 'second', 'heavy', 'special', 'push'] as const;
export type SeenMove = typeof SEEN_MOVES[number];
/** The action of a player while a blow is wound up, and from the moment it falls. Everybody works out the picture from it and the weapon. */
export function blowAction(move: SeenMove, struck: boolean): string { return struck ? `blow_${move}` : `blow_${move}_wind`; }
const ACTION = /^blow_(light|second|heavy|special|push)(_wind)?$/;
export function parseBlowAction(actionKind: string): { readonly move: SeenMove; readonly struck: boolean } | null {
  const found = ACTION.exec(actionKind); return found === null ? null : { move: found[1] as SeenMove, struck: found[2] === undefined };
}
/** The blow behind an action. `shieldKind`: what is on the other arm. */
export function seenBlow(registry: ContentRegistry, move: SeenMove, weaponKind: string, shieldKind: string): WeaponBlow | SpecialBlow | null {
  return move === 'push' ? shieldGuard(registry, shieldKind)?.push ?? null : weaponBlows(registry, weaponKind)?.[move] ?? null;
}

/** The arrows of a special shot, the middle one first. Without enough of them it is a plain one. */
export function specialVolley(special: DrawSpecial, ammunition: number): BowVolley {
  const { count, degrees, outerDamage } = special.volley ?? { count: 1, degrees: 0, outerDamage: 100 }, shots = ammunition >= count ? count : 1;
  return { kind: shots > 1 ? 'multishot' : 'single', ammunition: shots, vigourPercent: special.cost,
    arrows: Array.from({ length: shots }, (_, index) => ({ angleDegrees: Math.ceil(index / 2) * (index % 2 === 1 ? -degrees : degrees) + 0, damagePercent: index === 0 ? 100 : outerDamage, conjured: false })) };
}
