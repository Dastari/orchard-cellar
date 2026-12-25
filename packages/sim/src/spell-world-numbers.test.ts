import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { boatSpeedPermille, FAIR_WIND_EFFECT, SAILING_BOAT_KIND } from './sailing-skills.js';
import { fairWindPercent, spellWorldNumbers } from './spell-world-numbers.js';

const shipped = bootstrapContentRegistry(), none = { balances: new Map() } as never;
describe('the numbers of magic that belong to no single spell', () => {
  it('reads them from the content, and has the same ones where the content has none', () => {
    expect(spellWorldNumbers(shipped)).toEqual({ freezeTicks: 30, joltTicks: 14, restTicks: 200, burnTicks: 80, burnEvery: 10, burnCenti: 100, spread: 1, revealTicks: 60, fairWindPercent: 8 });
    expect(spellWorldNumbers(none)).toEqual(spellWorldNumbers(shipped));
  });
  it('takes a changed row, and the usual number for one that makes no sense', () => {
    const with_ = (id: string, value: number) => spellWorldNumbers({ balances: new Map([[`balance:${id}`, { ...shipped.balances.get(`balance:${id}`)!, value }]]) } as never);
    expect(with_('element_freeze_ticks', 12).freezeTicks).toBe(12);
    expect(with_('grass_fire_every_ticks', 0).burnEvery).toBe(10);
  });
});
describe('Fair Wind', () => {
  const blows = [{ effectKind: FAIR_WIND_EFFECT, expiresTick: 100n }], calm = { legs: 0, trim: 0 }, east = [1, 0] as const;
  it('lasts as long as its effect and is nothing without it', () => {
    expect([99n, 100n].map(tick => fairWindPercent(shipped, blows, tick))).toEqual([8, 0]);
    expect(fairWindPercent(shipped, [{ effectKind: 'warm_breeze', expiresTick: 100n }], 5n)).toBe(0);
  });
  it('helps a sail twice as much as oars, on top of what the sailor has learned, and nobody who lies still', () => {
    expect(boatSpeedPermille(calm, 'boat', east, 'right', 8)).toBe(1080);
    expect(boatSpeedPermille(calm, SAILING_BOAT_KIND, east, 'right', 8)).toBe(1160);
    expect(boatSpeedPermille({ ...calm, legs: 3 }, 'boat', east, 'right', 8)).toBe(1230);
    expect(boatSpeedPermille(calm, SAILING_BOAT_KIND, east, null, 8)).toBe(1000);
  });
});
