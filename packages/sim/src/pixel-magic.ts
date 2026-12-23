export type Point = { x: number; y: number };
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
