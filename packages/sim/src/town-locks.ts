/** Locks and picks: a small game of timing. A pin climbs while one holds, and stays if one lets go of it in the light band. Pure rules, all numbers from content. */
import type { TownGood, TownLawDefinition, TownLock, TownLockKind, TownPick } from './content/town-law-definition.js';
import { TOWER_VISIT } from './private-areas.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { TILE_SIZE_FIXED } from './state.js';

export const TENSION_IRON = 'tension_iron';
/** The item kind of a pick, a key or a flask that the content names. */
export const lockTool = (item: `item:${string}`): string => item.slice('item:'.length);
/** The pick somebody works with: the one in their hand, or else the plainest they carry that suits this lock. */
export function pickFor(law: TownLawDefinition, kind: TownLockKind, inHand: string, carries: (itemKind: string) => boolean): TownPick | null {
  const picks: readonly TownPick[] = law.picking.picks ?? [{
    item: 'item:hook_pick', slips: law.picking.slipsAPick!, locks: 0, noisePermille: 1_000, slowPermille: 1_000, slowTenths: 0,
  }];
  const suits = (pick: TownPick): number => pick.firstFor?.includes(kind) === true ? 0 : 1;
  return picks.find(({ item }) => lockTool(item) === inHand && carries(inHand)) ?? [...picks].sort((a, b) => suits(a) - suits(b)).find(({ item }) => carries(lockTool(item))) ?? null;
}
/** How worn a pick may get, before it is used up. One count for all kinds, because one works with one pick at a time. */
export const PICK_WORN_OUT = 60;
const wearOf = (times: number): number => times === 0 ? 0 : Math.ceil(PICK_WORN_OUT / times);
export const slipWear = ({ slips }: TownPick): number => wearOf(slips);
export const lockWear = ({ locks }: TownPick): number => wearOf(locks);
/** How far the noise of a pick is heard at a lock, in fixed units. */
export function pickNoise(law: TownLawDefinition, pick: TownPick, way: 'slip' | 'slow', oiled: boolean): number {
  const tenths = way === 'slow' ? pick.slowTenths : law.picking.slipTenths * pick.noisePermille / 1_000;
  return Math.round(tenths * (oiled && law.picking.oil !== undefined ? law.picking.oil.noisePermille / 1_000 : 1) * TILE_SIZE_FIXED / 10);
}
/** The marked bookcase in the work room is a fitting, not a chest of town goods. */
export const SHELF_VISIT = { ...TOWER_VISIT, room: 'work_room' } as const;
export const TOWER_SHELF = {
  id: 'tower_shelf', name: 'Marked shelf', lock: 'brass', space: 'space:mage_tower_cellar', x: 302, y: 118, owner: 'npc:tower_library',
} as const satisfies TownLock;
// The world keeps this distinction through the ordinary picking and easing stages.
export const COVERED_SHELF = 'covered_shelf';
export const shelfLock = (id: string): boolean => id === TOWER_SHELF.id || id === COVERED_SHELF;
/** A door, so it never yields goods, consumes a key, or stays open for the day. */
export const CELL_DOOR = 'cell_door';
export function townLock(law: TownLawDefinition, id: string): TownLock | null {
  if (shelfLock(id)) return { ...TOWER_SHELF, id };
  if (id !== CELL_DOOR) return law.locked.find(lock => lock.id === id) ?? null;
  const { cell, room } = law.settle;
  return cell === undefined || room.space === undefined ? null : { id, name: 'Cell door', lock: cell.lock, space: room.space, x: cell.x, y: cell.y };
}
/** A chest in the wild. It belongs to nobody, so nobody minds who opens it. */
export const wildChest = (lock: Pick<TownLock, 'loot'> | null): boolean => lock?.loot !== undefined;
/** What lies behind a lock. */
export const lockedGoods = (law: TownLawDefinition, id: string): readonly TownGood[] => law.goods.filter(({ inside }) => inside === id);
/** The key that hangs somewhere for it, if somebody has it under their coat. */
export const heldKey = (law: TownLawDefinition, id: string, carried: readonly string[]): TownGood | null => law.goods.find(good => good.opens === id && carried.includes(good.id)) ?? null;

/** A pin climbs to a thousand. */
export const PIN_TOP = 1_000;
export interface LockPin { /** Milliseconds from the foot to the top. */ readonly riseMs: number; /** The light band. */ readonly from: number; readonly to: number }
/** Mixes a few whole numbers into one that looks like chance. The same on both sides. */
function mixed(seed: number, a: number, b: number): number {
  let value = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d) >>> 0; value = Math.imul(value ^ (value >>> 12), 0x297a2d39) >>> 0;
  return (value ^ (value >>> 15)) >>> 0;
}
/** Where the band of a pin lies. After a slip it lies somewhere else, so nobody learns a lock by heart. */
export function lockPin(law: TownLawDefinition, kind: TownLockKind, seed: number, pin: number, slips: number): LockPin {
  const { riseTenths, bandPermille } = law.picking.kinds[kind], chance = mixed(seed, pin, slips), lowest = 380, highest = PIN_TOP - 40 - bandPermille;
  const from = lowest + chance % Math.max(1, highest - lowest + 1);
  // Each pin has a pace of its own, a fifth quicker or slower.
  return { riseMs: Math.round(riseTenths * 100 * (800 + (chance >>> 12) % 401) / 1_000), from, to: from + bandPermille };
}
/** How high a pin is after so many milliseconds. Held too long it stands at the top, and that is too high. */
export const pinHeight = ({ riseMs }: LockPin, heldMs: number): number => Math.min(PIN_TOP, Math.max(0, Math.floor(heldMs * PIN_TOP / riseMs)));
export const pinSets = (pin: LockPin, heldMs: number): boolean => { const height = pinHeight(pin, heldMs); return height >= pin.from && height <= pin.to; };
/** Nobody can have held a pin for longer than the time that has passed since the last one. Half a second is for the way of the news. */
export const heldLongEnough = (heldMs: number, sinceTick: bigint, tick: bigint): boolean => Number.isSafeInteger(heldMs) && heldMs >= 0 && heldMs <= Number(tick - sinceTick) * 1_000 / AUTHORITY_HZ + 500;
/** Whoever would rather not play works slowly instead. It never slips, and it takes longer than a good hand. */
export const easingTicks = (law: TownLawDefinition, kind: TownLockKind, pick: Pick<TownPick, 'slowPermille'> = { slowPermille: 1_000 }): number => Math.round(law.picking.kinds[kind].pins * law.picking.kinds[kind].riseTenths * law.picking.easyPermille / 1_000 * pick.slowPermille / 1_000 * AUTHORITY_HZ / 10);
