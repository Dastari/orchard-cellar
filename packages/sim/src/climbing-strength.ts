/**
 * What climbing asks of somebody (wiki: Decisions/Vision-D5): Dexterity says how high a rope or a hook can be thrown, and every step up a wall costs
 * Vigour, less with Dexterity and Constitution. Whoever has too little for the whole wall slides back to the foot, unhurt. Down is free. All of it is
 * settled when the climb begins, so the game can say beforehand how it will end.
 */
import { climbTicks, CLIMB_TICKS_PER_STEP } from './climb.js';
import type { ContentRegistry } from './content/registry.js';
import type { Attributes } from './stats.js';

export interface ClimbingBalance {
  /** Vigour for one step, for whoever has every attribute at its ordinary value. */ readonly vigourPerStep: number;
  /** This many points of Dexterity throw one step high. */ readonly dexterityPerStep: number;
  readonly highestThrow: number;
  /** So much of the spent Vigour is hunger as well; 0 for none. */ readonly hungerPercent: number;
}
const USUAL: ClimbingBalance = { vigourPerStep: 35, dexterityPerStep: 5, highestThrow: 8, hungerPercent: 2 };

export function climbingBalance(registry: Pick<ContentRegistry, 'balances'>): ClimbingBalance {
  const read = (id: string, usual: number, least = 1): number => {
    const row = registry.balances.get(`balance:${id}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && value >= least ? value : usual;
  };
  return { vigourPerStep: read('climb_vigour_per_step', USUAL.vigourPerStep), dexterityPerStep: read('climb_dexterity_per_thrown_step', USUAL.dexterityPerStep),
    highestThrow: read('climb_highest_throw', USUAL.highestThrow), hungerPercent: read('climb_hunger_percent', USUAL.hungerPercent, 0) };
}

/** How many steps up somebody throws from the foot of a wall. The smallest wall is never too high. */
export const throwSteps = (balance: ClimbingBalance, dexterity: number): number =>
  Math.max(1, Math.min(balance.highestThrow, Math.floor(dexterity / balance.dexterityPerStep)));

/** Vigour for each step up, in hundredths. Twice the Dexterity halves it, and so does twice the Constitution. */
export const climbStepCostCenti = (balance: ClimbingBalance, { dex, con }: Pick<Attributes, 'dex' | 'con'>, usual: number): number =>
  Math.ceil(balance.vigourPerStep * 100 * usual * usual / (Math.max(1, dex) * Math.max(1, con)));

/** Hunger for the Vigour a climb took, in hundredths. */
export const climbHungerCenti = (balance: ClimbingBalance, vigourCenti: number): number => Math.ceil(vigourCenti * balance.hungerPercent / 100);

export interface ClimbOutcome {
  /** Whole steps before the strength is gone; 0 when it does not even do for the first. */ readonly climbed: number;
  readonly reaches: boolean;
  readonly costCenti: number;
}
/** How a climb of so many steps ends for whoever has this much Vigour now. */
export function climbOutcome(steps: number, vigourCenti: number, stepCostCenti: number): ClimbOutcome {
  const climbed = Math.max(0, Math.min(steps, Math.floor(vigourCenti / Math.max(1, stepCostCenti))));
  return { climbed, reaches: climbed === steps, costCenti: climbed * stepCostCenti };
}

/** Sliding down goes four times as fast as climbing. */
const SLIDE_TICKS_PER_STEP = CLIMB_TICKS_PER_STEP / 4;
/** World ticks of a climb that does not reach the top: up as far as it goes, and back to the foot. */
export const slipTicks = (climbed: number): number => climbed * (CLIMB_TICKS_PER_STEP + SLIDE_TICKS_PER_STEP);
/** Ticks on the wall for either end. */
export const climbOutcomeTicks = ({ climbed, reaches }: ClimbOutcome): number => reaches ? climbTicks(0, climbed) : slipTicks(climbed);
/** How many steps above the foot somebody hangs who will not reach the top. Null when they stand on the ground again. */
export function slipHeight(startedTick: number, untilTick: number, tick: number): number | null {
  if (tick > untilTick || untilTick <= startedTick) return null;
  const top = (untilTick - startedTick) / slipTicks(1);
  return Math.max(0, Math.min(top, (tick - startedTick) / CLIMB_TICKS_PER_STEP, (untilTick - tick) / SLIDE_TICKS_PER_STEP));
}
