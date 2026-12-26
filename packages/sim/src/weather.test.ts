import { describe, expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from './time.js';
import { isWeatherMode, isWindDirectionMode, nextWeatherMode, nextWindDirectionMode, rainForWeatherMode, scheduledRainAtTick, shortSeasonRainDays, variedRainDays, weatherModeAtTick, weatherModeName, weatherModeToStore, weatherVisualState, windVectorAtTick } from './weather.js';

describe('shared server weather', () => {
  it('validates and cycles all persisted modes', () => {
    expect(isWeatherMode('auto')).toBe(true);
    expect(isWeatherMode('storm')).toBe(false);
    expect(nextWeatherMode('auto')).toBe('rain');
    expect(nextWeatherMode('rain')).toBe('clear');
    expect(nextWeatherMode('clear')).toBe('cloudy');
    expect(nextWeatherMode('cloudy')).toBe('wind');
    expect(nextWeatherMode('wind')).toBe('auto');
    expect(isWeatherMode('auto_varied')).toBe(true);
    expect(nextWeatherMode('auto_varied')).toBe('rain');
    expect(weatherModeName('auto_varied')).toBe('auto');
  });

  it('resolves forced weather before the deterministic automatic schedule', () => {
    const scheduledRain = BigInt(AUTHORITY_TICKS_PER_DAY) + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 0.25));
    expect(rainForWeatherMode('auto', scheduledRain)).toBe(true);
    expect(rainForWeatherMode('clear', scheduledRain)).toBe(false);
    expect(rainForWeatherMode('rain', 0n)).toBe(true);
  });

  it('maps forced modes to integrated rain, shadow, and wind visuals', () => {
    const midday = BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 0.4));
    expect(weatherVisualState('clear', midday)).toMatchObject({ raining: false, cloudShadow: 0, wind: 0.05 });
    expect(weatherVisualState('cloudy', midday)).toMatchObject({ raining: false, cloudShadow: 0.78, wind: 0.22 });
    expect(weatherVisualState('wind', midday)).toMatchObject({ raining: false, cloudShadow: 0.42, wind: 1 });
    expect(weatherVisualState('rain', 0n)).toMatchObject({ raining: true, cloudShadow: 0.9, wind: 0.58 });
  });

  it('turns the wind three times per slow day (06:00, 14:00, 22:00) with normalized vectors', () => {
    const first = windVectorAtTick(0n);
    const sameSlot = windVectorAtTick(BigInt(AUTHORITY_TICKS_PER_DAY / 3 - 1));
    const secondSlot = windVectorAtTick(BigInt(AUTHORITY_TICKS_PER_DAY / 3));
    const thirdSlot = windVectorAtTick(BigInt((AUTHORITY_TICKS_PER_DAY * 2) / 3));
    const nextDay = windVectorAtTick(BigInt(AUTHORITY_TICKS_PER_DAY));
    expect(sameSlot).toEqual(first);
    expect(secondSlot).not.toEqual(first);
    expect(thirdSlot).not.toEqual(secondSlot);
    expect(nextDay).not.toEqual(thirdSlot);
    expect(Math.hypot(...first)).toBeCloseTo(1, 2);
    expect(weatherVisualState('wind', 0n)).toMatchObject({
      windDirectionX: first[0],
      windDirectionY: first[1],
    });
  });

  it('has grey minutes between two showers of a longer day, and dry fields only then', () => {
    const day = shortSeasonRainDays(0, 0)[0]!, at = (hour: number, minute = 0) => BigInt(Math.round((day + dayProgressAtClockTime(hour, minute)) * AUTHORITY_TICKS_PER_DAY));
    const sky = (hour: number, minute = 0) => weatherVisualState('auto_short', at(hour, minute), 'auto', 200);
    expect(sky(10)).toMatchObject({ raining: true, cloudShadow: 0.86 });
    expect(sky(11, 30)).toMatchObject({ raining: false, cloudShadow: 0.7 });
    expect(rainForWeatherMode('auto_short', at(11, 30))).toBe(true); expect(rainForWeatherMode('auto_short', at(11, 30), 200)).toBe(false);
    expect(sky(18).cloudShadow).toBeLessThan(0.5);
  });

  it('validates, cycles, and applies owner wind direction overrides', () => {
    expect(isWindDirectionMode('auto')).toBe(true);
    expect(isWindDirectionMode('sideways')).toBe(false);
    expect(nextWindDirectionMode('auto')).toBe('n');
    expect(nextWindDirectionMode('n')).toBe('ne');
    expect(nextWindDirectionMode('nw')).toBe('auto');
    expect(weatherVisualState('wind', 0n, 'sw')).toMatchObject({
      windDirectionX: -Math.SQRT1_2,
      windDirectionY: Math.SQRT1_2,
    });
  });

  it('shows non-rain cloud shadows only while the sun can cast them', () => {
    const midday = BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 0.4));
    const night = BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 0.9));
    expect(weatherVisualState('cloudy', midday).cloudShadow).toBe(0.78);
    expect(weatherVisualState('cloudy', night).cloudShadow).toBe(0);
    expect(weatherVisualState('cloudy', night).cloudCover).toBe(0.78);
    expect(weatherVisualState('clear', night).cloudCover).toBe(0);
    expect(weatherVisualState('wind', night).wind).toBe(1);
    expect(weatherVisualState('rain', night).cloudShadow).toBe(0.9);
  });

  it('uses restrained season-aware automatic weather instead of forced wind', () => {
    const midday = BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 0.4));
    // 3-day seasons: summer is days 3..5, autumn is days 6..8 (day 6 is dry in auto).
    const summer = weatherVisualState('auto', BigInt(AUTHORITY_TICKS_PER_DAY) * 4n + midday);
    const autumn = weatherVisualState('auto', BigInt(AUTHORITY_TICKS_PER_DAY) * 6n + midday);
    expect(autumn.wind).toBeGreaterThan(summer.wind);
    expect(autumn.cloudShadow).toBeGreaterThan(summer.cloudShadow);
    expect(autumn.raining).toBe(false);
    for (let day = 0; day < 12; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const tick = BigInt(day * AUTHORITY_TICKS_PER_DAY
          + Math.floor(hour / 24 * AUTHORITY_TICKS_PER_DAY));
        expect(weatherVisualState('auto', tick).wind).toBeLessThanOrEqual(0.42);
      }
    }
  });

  it('rains as often in every year, on other days', () => {
    const years = Array.from({ length: 400 }, (_, year) => [0, 1, 2, 3].map(season => variedRainDays(year, season)));
    for (const year of years) {
      expect(year.map(days => days.length)).toEqual([2, 1, 2, 1]);
      for (const days of year) {
        for (const day of days) expect(day >= 0 && day < 7).toBe(true);
        if (days.length === 2) expect(days[1]! - days[0]!).toBeGreaterThan(1);
      }
    }
    years.slice(1).forEach((year, index) => expect(year).not.toEqual(years[index]));
    // No day is spared, and none is a favourite.
    for (const season of [0, 1, 2, 3]) for (let day = 0; day < 7; day += 1) {
      const share = years.filter(year => year[season]!.includes(day)).length / years.length;
      expect(share).toBeGreaterThan(season % 2 === 0 ? 0.2 : 0.09);
      expect(share).toBeLessThan(season % 2 === 0 ? 0.4 : 0.2);
    }
  });

  it('changes a running world over in the dry first hour of a day, never in the middle of one', () => {
    const ticks = BigInt(AUTHORITY_TICKS_PER_DAY);
    for (let day = 0n; day < 36n; day += 1n) {
      for (let step = 0n; step < 24n; step += 1n) {
        const tick = day * ticks + step * ticks / 24n;
        expect(weatherModeAtTick('auto', tick)).toBe(step === 0n ? 'auto_short' : 'auto');
        expect(weatherModeAtTick('auto_varied', tick)).toBe(step === 0n ? 'auto_short' : 'auto_varied');
        if (step === 0n) expect(weatherVisualState('auto', tick)).toEqual(weatherVisualState('auto_short', tick));
      }
      for (const mode of ['auto', 'auto_varied', 'auto_short'] as const) expect(scheduledRainAtTick(day * ticks + ticks / 24n, mode)).toBe(false);
    }
    expect(weatherModeAtTick('rain', 0n)).toBe('rain');
    expect([weatherModeToStore('auto', 'rain'), weatherModeToStore('auto', 'auto'), weatherModeToStore('auto', 'auto_varied'), weatherModeToStore('clear', 'auto')]).toEqual(['auto_short', 'auto', 'auto_varied', 'clear']);
  });
});
