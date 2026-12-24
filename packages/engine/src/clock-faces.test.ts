import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import type { LoadedAsset } from '@orchard/ui';
import { CLOCK_FACES, FORECAST_FACES, clockFace, forecastFace } from './clock-faces.js';

const tickAt = (hour: number, minute = 0) => BigInt(AUTHORITY_TICKS_PER_DAY * 3 + Math.ceil(AUTHORITY_TICKS_PER_DAY * dayProgressAtClockTime(hour, minute)));
const clock = (faces: number) => ({ metadata: { animations: {}, states: {}, variants: faces === 0 ? {} : { [CLOCK_FACES]: Array.from({ length: faces }, () => ({})) } } }) as unknown as LoadedAsset;

it('turns the hands with the calendar, twice round the dial a day', () => {
  const frame = (hour: number, minute = 0) => clockFace(clock(24), tickAt(hour, minute))?.frame;
  expect([frame(0), frame(0, 31), frame(3), frame(6), frame(9, 45), frame(11, 59)]).toEqual([0, 1, 6, 12, 19, 23]);
  expect([frame(12), frame(15), frame(23, 59)]).toEqual([0, 6, 23]);
});

it('leaves everything without faces alone', () => expect(clockFace(clock(0), tickAt(9))).toBeNull());

it.each(['rustic_round', 'townhouse_longcase'])('has a face for every half hour of the %s clock, each its own', name => {
  const source = JSON.parse(readFileSync(new URL(`../../assets/props/prop_cf_furniture_${name}_clock.sprite.json`, import.meta.url), 'utf8')) as { frames: Record<string, readonly unknown[]> };
  expect(source.frames[CLOCK_FACES]).toHaveLength(24);
  expect(new Set(source.frames[CLOCK_FACES]!.map(face => JSON.stringify(face))).size).toBe(24);
});

it('sets the water and the arrow of a weather glass by the forecast', () => {
  const source = JSON.parse(readFileSync(new URL('../../assets/props/prop_weather_glass.sprite.json', import.meta.url), 'utf8')) as { frames: Record<string, readonly unknown[]> };
  const faces = source.frames[FORECAST_FACES]!, glass = { metadata: { animations: {}, states: {}, variants: { [FORECAST_FACES]: faces } } } as unknown as LoadedAsset;
  expect(faces).toHaveLength(24);
  expect(forecastFace(glass, { sky: 'dry', rain: null, wind: 0, winds: [0, 0, 0] })?.frame).toBe(0);
  expect(forecastFace(glass, { sky: 'rain', rain: [9, 17], wind: 3, winds: [3, 3, 3] })?.frame).toBe(19);
  expect(forecastFace(clock(24), { sky: 'dry', rain: null, wind: 0, winds: [0, 0, 0] })).toBeNull();
});
