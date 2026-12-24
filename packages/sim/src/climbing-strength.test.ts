import { describe, expect, it } from 'vitest';
import { climbHungerCenti, climbingBalance, climbOutcome, climbOutcomeTicks, climbStepCostCenti, slipHeight, throwSteps } from './climbing-strength.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { hungerCostForSprintVigour } from './food.js';
import { resolveStats, createBaseAttributes } from './stats.js';

const balance = climbingBalance(bootstrapContentRegistry());
/** Somebody rested, with these attributes: throw, Vigour for a step and whole steps in one go. */
const rested = (dex: number, con: number) => {
  const { attributes, maxVigourCenti } = resolveStats(createBaseAttributes({ dex, con })), cost = climbStepCostCenti(balance, attributes, 10);
  return [throwSteps(balance, attributes.dex), cost, climbOutcome(99, maxVigourCenti, cost).climbed];
};

describe('the strength for climbing', () => {
  it('has its numbers in the content', () => {
    expect(balance).toEqual({ vigourPerStep: 35, dexterityPerStep: 5, highestThrow: 8, hungerPercent: 2 });
    const row = (value: number, retired = false) => ({ value, retired }), balances = new Map([['balance:climb_vigour_per_step', row(20)], ['balance:climb_highest_throw', row(3, true)], ['balance:climb_hunger_percent', row(0)]]);
    expect(climbingBalance({ balances } as never)).toEqual({ vigourPerStep: 20, dexterityPerStep: 5, highestThrow: 8, hungerPercent: 0 });
  });
  it('lets a new player throw and climb two steps, and the best up any wall', () => {
    expect(rested(10, 10)).toEqual([2, 3500, 2]);
    expect(rested(14, 12)).toEqual([2, 2084, 5]);
    expect(rested(22, 12)).toEqual([4, 1326, 9]);
    // No wall is higher than eight steps, and nobody is meant to have much more Dexterity than 22.
    expect(rested(20, 12)).toEqual([4, 1459, 8]);
  });
  it('makes hungry like running, unless the content says otherwise', () => {
    expect([climbHungerCenti(balance, 7000), hungerCostForSprintVigour(7000)]).toEqual([140, 140]);
    expect(climbHungerCenti({ ...balance, hungerPercent: 0 }, 7000)).toBe(0);
  });
  it('never makes a throw less than one step or more than the highest', () => {
    expect([1, 5, 9, 10, 15, 40, 200].map(dex => throwSteps(balance, dex))).toEqual([1, 1, 1, 2, 3, 8, 8]);
  });
  it('says beforehand how a climb ends', () => {
    expect(climbOutcome(2, 7000, 3500)).toEqual({ climbed: 2, reaches: true, costCenti: 7000 });
    expect(climbOutcome(2, 6999, 3500)).toEqual({ climbed: 1, reaches: false, costCenti: 3500 });
    expect(climbOutcome(4, 3499, 3500)).toEqual({ climbed: 0, reaches: false, costCenti: 0 });
  });
  it('takes one second for each step up and a quarter of it for each step back', () => {
    expect(climbOutcomeTicks({ climbed: 3, reaches: true, costCenti: 0 })).toBe(60);
    const ticks = climbOutcomeTicks({ climbed: 2, reaches: false, costCenti: 0 }); expect(ticks).toBe(50);
    expect([100, 120, 140, 145, 150, 151].map(tick => slipHeight(100, 100 + ticks, tick))).toEqual([0, 1, 2, 1, 0, null]);
  });
});
