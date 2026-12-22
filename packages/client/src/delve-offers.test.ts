import { describe, expect, it } from 'vitest';
import { delveOffers } from './delve-offers.js';

describe('delve offers', () => {
  it('hands the reward window plain offers in slot order, without the 64-bit run id of a world row', () => {
    const row = (slot: number, upgradeId: string) => ({ id: `2:${slot}`, runId: 2n, slot, upgradeId, rarity: 'common', magnitudePermille: 120, cost: 0 });
    const offers = delveOffers([row(1, 'quick_hands'), row(0, 'fletchers_eye')]);
    expect(offers.map(offer => offer.upgradeId)).toEqual(['fletchers_eye', 'quick_hands']);
    expect(() => JSON.stringify(offers)).not.toThrow();
  });
});
