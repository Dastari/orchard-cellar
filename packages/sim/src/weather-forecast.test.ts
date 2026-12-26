import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, clockMinutesAtDayProgress } from './time.js';
import { forecastForTomorrow } from './weather-forecast.js';
import { shortSeasonRainDays, WEATHER_MODES, WIND_DIRECTION_MODES, weatherModeAtTick, weatherVisualState, windVectorForMode, type WeatherMode } from './weather.js';

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY);

/** Lives through the day after `tick` as a world does, and compares every quarter of an hour with the forecast. */
function check(stored: WeatherMode, tick: bigint, wind: (typeof WIND_DIRECTION_MODES)[number]): void {
  const forecast = forecastForTomorrow(stored, tick, wind), start = (tick / DAY + 1n) * DAY;
  let mode = stored, rained = false;
  for (let quarter = 0n; quarter < 96n; quarter += 1n) {
    const now = start + quarter * DAY / 96n, hour = clockMinutesAtDayProgress(Number(quarter) / 96) / 60;
    mode = weatherModeAtTick(mode, now);
    const { raining } = weatherVisualState(mode, now, wind);
    rained ||= raining;
    if (raining && forecast.rain) expect(hour >= forecast.rain[0] && hour <= forecast.rain[1]).toBe(true);
    if (!raining) expect(forecast.sky !== 'rain' || forecast.rain !== null).toBe(true);
  }
  expect(forecast.sky === 'rain').toBe(rained);
  for (let slot = 0; slot < 3; slot += 1) {
    const [x, y] = windVectorForMode(wind, start + (DAY * BigInt(slot)) / 3n);
    const angle = forecast.winds[slot]! * Math.PI / 4;
    expect(x).toBeCloseTo(Math.sin(angle), 5);
    expect(y).toBeCloseTo(-Math.cos(angle), 5);
  }
  expect(forecast.wind).toBe(forecast.winds[0]);
}

it('is right on every day of five years, over each turn of the year', () => {
  for (let day = 0n; day < 140n; day += 1n) {
    check('auto_varied', day * DAY + day * 37n % DAY, 'auto');
    // The day on which a running world still has the first calendar.
    check('auto', day * DAY + DAY / 2n, 'auto');
  }
});

it('is right in every weather and wind an owner can set', () => {
  for (const mode of WEATHER_MODES) for (const wind of WIND_DIRECTION_MODES) for (const day of [0n, 2n, 11n]) check(mode, day * DAY + DAY - 1n, wind);
  expect(forecastForTomorrow('rain', 0n, 'se')).toEqual({ sky: 'rain', rain: null, wind: 3, winds: [3, 3, 3] });
  expect(forecastForTomorrow('clear', 0n, 'n')).toEqual({ sky: 'dry', rain: null, wind: 0, winds: [0, 0, 0] });
  expect(forecastForTomorrow('cloudy', 0n, 'w').sky).toBe('clouds');
});

it('gives the hours of rain and follows a change at once', () => {
  const day = Array.from({ length: 28 }, (_, index) => BigInt(index)).find(index => forecastForTomorrow('auto_varied', index * DAY, 'auto').sky === 'rain')!;
  expect(forecastForTomorrow('auto_varied', day * DAY, 'auto').rain).toEqual([9, 17]);
  expect(forecastForTomorrow('clear', day * DAY, 'auto').sky).toBe('dry');
});

it('tells on a day of 200 minutes of showers tomorrow and of the wind from now on', () => {
  const day = BigInt(AUTHORITY_TICKS_PER_DAY), eve = BigInt(shortSeasonRainDays(0, 0)[0]!) * day - day / 2n, now = eve < 0n ? eve + day * 12n : eve;
  const forecast = forecastForTomorrow('auto_short', now, 'auto', 200);
  if (eve >= 0n) expect(forecast).toMatchObject({ sky: 'rain', rain: [9, 17], showers: true });
  expect(forecast.windsFromNow).toBe(true);
  // A quarter of an hour later the second wind blows.
  const later = forecastForTomorrow('auto_short', now + day * 46n / 600n, 'auto', 200);
  expect(later.winds.slice(0, 2)).toEqual(forecast.winds.slice(1));
  expect(forecastForTomorrow('auto_short', now, 'n', 200).winds).toEqual([0, 0, 0]);
  expect(forecastForTomorrow('auto_short', now, 'auto')).not.toHaveProperty('windsFromNow');
});
