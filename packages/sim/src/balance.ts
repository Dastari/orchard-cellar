export function repeatCost(base: number, owned: number, growth: number): number {
  return Math.ceil(base * growth ** owned);
}

export function treeMilestoneMultiplier(count: number): number {
  if (count >= 25) return 24;
  if (count >= 15) return 8;
  if (count >= 10) return 4;
  if (count >= 5) return 2;
  return 1;
}

export function equipmentMilestoneMultiplier(count: number): number {
  if (count >= 10) return 12;
  if (count >= 6) return 4;
  if (count >= 3) return 2;
  return 1;
}

export function diminishingPowerReward(total: number, divisor: number, exponent: number,
  scale: number, alreadyHeld = 0): number {
  return Math.max(0, Math.floor((total / divisor) ** exponent * scale) - alreadyHeld);
}

export function soften(cap: number, base: number, sum: number): number {
  return cap - (cap - base) * Math.exp(-sum / (cap - base));
}

/** wiki: Systems/Economy: permanent room expansions, preserving current bottle income. */
export const RESIDENCE_EXPANSION_COSTS_BRONZE = [60_000n, 180_000n] as const;

/** Roadmap/Fine Food and Wine. A finished blend keeps the normal bottle prices.
 * The fruit limits keep its price within the value of the young wines poured. */
export const VINTNER = {
  pairFruitLimit: 2, tripleFruitLimit: 4, effectPercent: 70,
  fairFruit: 3, fairStars: 3, prizeBronze: 100_000n,
} as const;
