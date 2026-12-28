/** What others see of somebody's Health and Mana: so many steps, for a tiny bar above the head. The exact numbers stay with their owner. */
export const VITAL_STEPS = 16;
/** Whoever has anything left has at least one step, and only a whole bar has them all. */
export function vitalStep(now: number, whole: number): number {
  if (!(now > 0) || !(whole > 0)) return 0;
  return now >= whole ? VITAL_STEPS : Math.max(1, Math.min(VITAL_STEPS - 1, Math.round(VITAL_STEPS * now / whole)));
}
