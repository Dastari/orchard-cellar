import { TILE_SIZE_FIXED as T } from './state.js';

export type Point = { x: number; y: number };
// Feet of the two straw dummies and the two round targets on the west side of
// the tower yard. These are scenery, never combatants. Catch the face above the feet.
export const practiceMarks = [
  ['north_dummy', 460, 406], ['north_target', 460, 409],
  ['south_target', 461, 412], ['south_dummy', 470, 412],
] as const;

export function practiceMarkAt(point: Point): (Point & { readonly subject: string }) | undefined {
  for (const [subject, tileX, tileY] of practiceMarks) {
    const x = (tileX + .5) * T, y = (tileY - .25) * T;
    if (Math.abs(point.x - x) <= .75 * T && Math.abs(point.y - y) <= T) return { x, y, subject };
  }
  return undefined;
}

/** Staffs, wands and spell books. A two-handed focus counts only while the off hand is empty. The tier is a tenth of
 * the item level. */
export const focuses: Readonly<Record<string, { readonly hands: 1 | 2; readonly tier: number }>> = {
  ash_staff: { hands: 2, tier: 0 },
  ash_wand: { hands: 1, tier: 0 },
  wand_bone: { hands: 1, tier: 0 },
  staff_crook: { hands: 2, tier: 0 },
  wand_spiral: { hands: 1, tier: 1 },
  staff_ringed: { hands: 2, tier: 1 },
  wand_crystal: { hands: 1, tier: 1 },
  spell_book: { hands: 1, tier: 2 },
  staff_orb: { hands: 2, tier: 2 },
  wand_star: { hands: 1, tier: 3 },
  staff_winged: { hands: 2, tier: 3 },
  staff_crystal: { hands: 2, tier: 3 },
  wand_ember: { hands: 1, tier: 2 },
  staff_brazier: { hands: 2, tier: 4 },
  wand_moon: { hands: 1, tier: 4 },
  staff_storm: { hands: 2, tier: 4 },
  staff_star: { hands: 2, tier: 5 },
};
export type CarriedFocus = Readonly<{
  itemKind: string; quantity: number; durability?: number | undefined; container: string; index: number;
}>;
/** The staff or wand a caster draws, from the cells they carry (main hand first, then hotbar, then bag). In order: the
 * highest tier, the one already in the main hand, a staff before a wand, the most durability left, the first cell. */
export function bestFocus<T extends CarriedFocus>(carried: readonly T[], offHandFree: boolean): T | undefined {
  const inHand = (cell: T) => (cell.container === 'equipment' ? 1 : 0);
  let best: T | undefined;
  for (const cell of carried) {
    const rule = Object.hasOwn(focuses, cell.itemKind) ? focuses[cell.itemKind] : undefined;
    if (!rule || !cell.quantity || !cell.durability || (rule.hands === 2 && !offHandFree)) continue;
    const than = best && focuses[best.itemKind]!;
    const better = !best || !than ? 1
      : rule.tier - than.tier || inHand(cell) - inHand(best) || rule.hands - than.hands
        || cell.durability - (best.durability ?? 0);
    if (better > 0) best = cell;
  }
  return best;
}
// Wide rain uses the cast power field for its 25-bit mask. Old 3×3 rows only use bits 0–8 of cells.
export const WIDE_RAIN = 1 << 15;
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The tiles of a wall that stands across the way from `from` to `aim`, by their middles, from one
 * end to the other. Authority and painter both read it. */
export const WALL_TILES = 5;
export function wallPlaces(from: Point, aim: Point, tile: number): Point[] {
  const upright = Math.abs(aim.x - from.x) > Math.abs(aim.y - from.y);
  return Array.from({ length: WALL_TILES }, (_, i) => {
    const step = (i - (WALL_TILES - 1) / 2) * tile;
    return upright ? { x: aim.x, y: aim.y + step } : { x: aim.x + step, y: aim.y };
  });
}
/** One strike of a storm: when it falls, where, and the enemy it struck. */
export interface Strike extends Point { readonly tick: number; readonly npc: string }
/** Strikes travel in the `subject` of a cast, one after the other. */
export const writeStrikes = (strikes: readonly Strike[]): string => strikes.map(({ tick, x, y, npc }) => `${tick}:${x}:${y}:${npc}`).join(',');
export const readStrikes = (subject: string): Strike[] => subject === '' ? [] : subject.split(',').map(part => {
  const [tick, x, y, npc = ''] = part.split(':');
  return { tick: Number(tick), x: Number(x), y: Number(y), npc };
});
