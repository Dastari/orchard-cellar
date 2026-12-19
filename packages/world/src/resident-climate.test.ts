import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from '@orchard/sim';
import { createResident, stepResident, type Opportunity } from '../../sim/src/living/intentions.js';
import { hourTicks, initialWellbeing, settleNeeds, type Circumstances } from '../../sim/src/living/needs.js';
import { residentClimate } from './resident-climate.js';

const day = BigInt(AUTHORITY_TICKS_PER_DAY);
const season = day * BigInt(DAYS_PER_SEASON);
const peak = day / 3n; // 14:00, eight hours after dawn
const outdoors = { environment: 'outdoor' } as const;
const indoors = { environment: 'indoor' } as const;
const winter = season * 3n;
const wet = residentClimate(winter, 'rain', outdoors);
const home = residentClimate(winter, 'rain', indoors);

it('uses authority calendar boundaries, local terrain and the daily temperature cycle', () => {
  expect(residentClimate(season - 1n, 'clear', outdoors).season).toBe('spring');
  expect(residentClimate(season, 'clear', outdoors)).toMatchObject({ season: 'summer', hot: false });
  expect(residentClimate(season + peak, 'clear', outdoors).hot).toBe(true);
  expect(residentClimate(season + peak, 'clear', { ...outdoors, biome: 'highland' }).hot).toBe(false);
  expect(residentClimate(peak, 'clear', { ...outdoors, biome: 'desert' }).hot).toBe(true);
  expect(residentClimate(4n * season, 'clear', outdoors)).toEqual(residentClimate(0n, 'clear', outdoors));
});

it('resolves scheduled rain, weather overrides and actual cover', () => {
  const noon = day + day / 4n;
  expect(residentClimate(noon, 'auto', outdoors).raining).toBe(true);
  expect(residentClimate(noon, 'clear', outdoors).raining).toBe(false);
  expect(residentClimate(noon, 'invalid', outdoors).raining).toBe(true);
  expect(wet).toMatchObject({ cold: true, raining: true, sheltered: false });
  expect(residentClimate(winter, 'rain', { ...outdoors, weather: false })).toMatchObject({
    cold: true,
    raining: false,
    sheltered: false,
  });
  expect(home).toMatchObject({ hot: false, cold: false, raining: false, sheltered: true });
});

function hour(context: Circumstances, sleeping = false) {
  let state = initialWellbeing();
  for (let i = 0; i < hourTicks; i++) state = settleNeeds(state, context, sleeping, !sleeping, {});
  return state.levels;
}

it('adds thirst in heat and stacks cold and wet losses while preserving legacy rates', () => {
  expect(hour({}).hydration).toBe(735);
  expect(hour(residentClimate(season + peak, 'clear', outdoors)).hydration).toBe(705);
  expect(hour(residentClimate(winter, 'clear', outdoors)).warmth).toBe(700);
  expect(hour(wet).warmth).toBe(620);
  expect(hour(home).warmth).toBe(950);
  expect(hour(home, true).warmth).toBe(950);
  expect(hour({ raining: true }, true).warmth).toBe(800);
  expect(settleNeeds(initialWellbeing(), {}, false, false, { warmth: 300 }).levels.warmth).toBe(1000);
});

it('leaves work for shelter, earns no warmth en route, then resumes work after indoor recovery on replay', () => {
  const offers: Opportunity[] = [
    { id: 'post', activity: 'service', durationTicks: 60, commitment: 100 },
    { id: 'home', activity: 'shelter', durationTicks: 2 },
  ];
  const start = createResident(3, { warmth: 150 });
  start.current = { offer: offers[0]!, endTick: 60 };
  start.remainder.warmth = -hourTicks + 1;
  const first = stepResident(start, { ...wet, day: 1, offers });
  expect(first.interrupted).toBe('post');
  expect(first.resident.current?.offer.activity).toBe('shelter');
  function replay(state: typeof start) {
    for (const climate of [wet, wet, home, home]) {
      state = stepResident(state, { ...climate, day: 1, offers }).resident;
      if (!climate.sheltered) expect(state.levels.warmth).toBe(149);
    }
    return state;
  }
  const end = replay(first.resident);
  expect(end.levels.warmth).toBe(449);
  expect(end.current?.offer.activity).toBe('service');
  expect(replay(JSON.parse(JSON.stringify(first.resident)))).toEqual(end);
});
