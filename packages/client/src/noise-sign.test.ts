import { describe, expect, it } from 'vitest';
import { LOUD_SHOWN_MS, OwnNoise, type OwnDeeds } from './noise-sign.js';

const still = { moving: false, low: true, actionKind: 'none', actionStartedTick: 0n }, TILE = 256;
const deeds: OwnDeeds = { tick: 1_000n, running: false, ridesHorse: false, picksLock: false, ground: 'soft', raining: false, casts: [] };

describe('how loud one is oneself', () => {
  const now = (own: Partial<typeof still>, more: Partial<OwnDeeds> = {}) => { const { reach, loud } = new OwnNoise().observe({ ...still, ...own }, { ...deeds, ...more }, 0); return [reach / TILE, loud]; };
  it('follows the rule of the world: pace, ground, rain, spells and picks', () => {
    expect([now({}), now({ moving: true }), now({ moving: true }, { ground: 'hard' }), now({ moving: true, low: false }), now({ moving: true, low: false }, { raining: true })])
      .toEqual([[0, false], [1, false], [1.6015625, false], [3, false], [1.5, false]]);
    expect([now({}, { casts: [{ release: 0n }] }), now({}, { picksLock: true }), now({ moving: true, low: false }, { ridesHorse: true })]).toEqual([[6, false], [2, false], [8, false]]);
  });
  it('is loud after a blow, a shout and a hook, and stays so for a second', () => {
    expect([now({}, { shoutedTick: 998n }), now({}, { threwTick: 1_000n }), now({}, { shoutedTick: 900n })]).toEqual([[14, true], [12, true], [0, false]]);
    const noise = new OwnNoise(), axe = { ...still, low: false, actionKind: 'swing_axe', actionStartedTick: 995n };
    expect(noise.observe(axe, deeds, 5_000)).toEqual({ reach: 10 * TILE, loud: true });
    expect(noise.observe(still, deeds, 5_000 + LOUD_SHOWN_MS - 1)).toEqual({ reach: 10 * TILE, loud: true });
    expect(noise.observe(still, deeds, 5_000 + LOUD_SHOWN_MS)).toEqual({ reach: 0, loud: false });
  });
});
