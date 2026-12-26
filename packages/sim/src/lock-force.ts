/** Breaking a lock open by strength. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 4.
 *
 * What a tool can break, how strong one has to be, how many blows it takes and how far they are heard stands in the content, on the weapon
 * kind. Here is what is the same for all of them. Picking is quiet and needs no strength; this is loud and needs a lot. */
import type { ContentRegistry } from './content/registry.js';
import type { TownLockKind } from './content/town-law-definition.js';
import type { LockForce } from './content/weapon-kind-definition.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { weaponKindOf } from './weapon-kinds.js';

/** One blow a second, and twenty Vigour for each. */
export const FORCE_BLOW_TICKS = AUTHORITY_HZ;
export const FORCE_VIGOUR_CENTI = 2_000;
/** Cracks stay for a minute after the last blow. */
export const CRACKS_STAY_TICKS = 60 * AUTHORITY_HZ;
/** One lock wears the tool as much as ten blows in a fight. */
const FORCE_WEAR = 10;

/** What this tool does to such a lock. Null: nothing at all. */
export const lockForce = (registry: ContentRegistry, itemKind: string, lock: TownLockKind): LockForce | null =>
  weaponKindOf(registry, itemKind)?.force?.[lock] ?? null;
/** Whether a thing in the hand can break any lock. */
export const breaksLocks = (registry: ContentRegistry, itemKind: string): boolean => weaponKindOf(registry, itemKind)?.force !== undefined;
export interface LockCracks { readonly lock: string; readonly cracks: number; readonly struckTick: bigint }
/** How many blows this lock has taken from somebody that still count. */
export const cracksNow = (row: LockCracks | null | undefined, lock: string, tick: bigint): number =>
  row == null || row.lock !== lock || tick > row.struckTick + BigInt(CRACKS_STAY_TICKS) ? 0 : row.cracks;
/** The wear of this blow, the first being 1. Whoever stops halfway has worn the tool half as much. */
export const forceWear = (blow: number, blows: number): number => Math.floor(FORCE_WEAR * blow / blows) - Math.floor(FORCE_WEAR * (blow - 1) / blows);
