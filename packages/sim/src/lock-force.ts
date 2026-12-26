/** Breaking a lock open by strength. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 4.
 *
 * What a tool can break, how strong one has to be, how many blows it takes and how far they are heard stands in the content, on the weapon
 * kind, or on the tool itself for a pry bar. Here is what is the same for all of them. Picking is quiet and needs no strength; this is loud and needs a lot. */
import type { ContentRegistry } from './content/registry.js';
import type { TownLockKind } from './content/town-law-definition.js';
import type { LockForce } from './content/weapon-kind-definition.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { weaponKindOf } from './weapon-kinds.js';

/** One blow of a weapon a second, and twenty Vigour for each. */
export const FORCE_BLOW_TICKS = AUTHORITY_HZ;
export const FORCE_VIGOUR_CENTI = 2_000;
/** Cracks stay for a minute after the last blow. */
export const CRACKS_STAY_TICKS = 60 * AUTHORITY_HZ;
/** One lock wears the tool as much as ten blows in a fight. */
const FORCE_WEAR = 10;

const forces = (registry: ContentRegistry, itemKind: string) => registry.items.get(`item:${itemKind}`)?.force ?? weaponKindOf(registry, itemKind)?.force;
/** What this tool does to such a lock. Null: nothing at all. */
export const lockForce = (registry: ContentRegistry, itemKind: string, lock: TownLockKind): LockForce | null =>
  forces(registry, itemKind)?.[lock] ?? null;
/** Whether a thing in the hand can break any lock. */
export const breaksLocks = (registry: ContentRegistry, itemKind: string): boolean => forces(registry, itemKind) !== undefined;
/** What everybody sees of somebody who levers. A hammer strikes like in a fight. */
export const PRY_ACTION = 'blow_pry';
export interface ForceMove { /** It levers and does not strike. */ readonly lever: boolean; /** From one blow or pull to the next. */ readonly ticks: number; readonly vigourCenti: number }
/** How one breaks locks with this tool. */
export function forceMove(registry: ContentRegistry, itemKind: string): ForceMove {
  const item = registry.items.get(`item:${itemKind}`), lever = item?.force !== undefined;
  return { lever, ticks: lever ? item.tool?.swingTicks ?? FORCE_BLOW_TICKS : FORCE_BLOW_TICKS, vigourCenti: lever ? item.vigour?.costCenti ?? FORCE_VIGOUR_CENTI : FORCE_VIGOUR_CENTI };
}
export interface LockCracks { readonly lock: string; readonly cracks: number; readonly struckTick: bigint }
/** How many blows this lock has taken from somebody that still count. */
export const cracksNow = (row: LockCracks | null | undefined, lock: string, tick: bigint): number =>
  row == null || row.lock !== lock || tick > row.struckTick + BigInt(CRACKS_STAY_TICKS) ? 0 : row.cracks;
/** The wear of this blow, the first being 1. Whoever stops halfway has worn the tool half as much. */
export const forceWear = (blow: number, blows: number): number => Math.floor(FORCE_WEAR * blow / blows) - Math.floor(FORCE_WEAR * (blow - 1) / blows);
