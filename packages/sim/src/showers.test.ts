import { describe, expect, it } from 'vitest';
import { showerFalls, showersOfDay, windTurnAt } from './showers.js';
import { AUTHORITY_TICKS_PER_DAY, clockMinutesAtDayProgress } from './time.js';
import { scheduledRainAtTick, shortSeasonRainDays, windSlotAtTick } from './weather.js';

const DAY = AUTHORITY_TICKS_PER_DAY;
const clock = (tick: number) => { const at = clockMinutesAtDayProgress(tick / DAY); return `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`; };
const words = (season: number, minutes: number) => showersOfDay(season, minutes).map(({ from, until }) => `${clock(from)}-${clock(until)}`);
const real = (ticks: number, minutes: number) => ticks * minutes / DAY;

describe('showers', () => {
  it('rains at 46 minutes on every tick as it always did', () => {
    for (let season = 0; season < 4; season += 1) {
      const day = season * 3 + shortSeasonRainDays(0, season)[0]!;
      for (let tick = 0; tick < DAY; tick += 23) expect(showerFalls(season, tick)).toBe(scheduledRainAtTick(BigInt(day * DAY + tick), 'auto_short'));
      for (const edge of showersOfDay(season).flatMap(({ from, until }) => [from - 1, from, until, until + 1])) {
        expect(showerFalls(season, edge)).toBe(scheduledRainAtTick(BigInt(day * DAY + edge), 'auto_short'));
      }
    }
  });

  it('gives a day of 200 minutes three showers in spring and autumn, two in summer and winter', () => {
    expect(words(0, 200)).toEqual(['9:00-10:48', '12:00-13:48', '15:00-16:48']);
    expect(words(2, 200)).toEqual(words(0, 200));
    expect(words(1, 200)).toEqual(['10:24-12:12', '13:24-15:12']);
    expect(words(3, 200)).toEqual(['9:36-11:24', '12:36-14:24']);
  });

  it('keeps a shower at a quarter of an hour and the grey between at ten minutes, inside the hours of rain', () => {
    for (const minutes of [120, 190, 200, 288, 450, 700]) for (let season = 0; season < 4; season += 1) {
      const showers = showersOfDay(season, minutes), hours = showersOfDay(season)[0]!;
      expect(showers.at(-1)!.until).toBeLessThanOrEqual(hours.until);
      if (showers.length < 2) continue;
      for (const [index, { from, until }] of showers.entries()) {
        expect(real(until - from, minutes)).toBeCloseTo(15, 1);
        if (index > 0) expect(real(from - showers[index - 1]!.until, minutes)).toBeCloseTo(10, 1);
      }
    }
  });

  it('turns the wind as often in real time on a longer day', () => {
    for (let tick = 0; tick < DAY * 3; tick += 997) expect(windTurnAt(BigInt(tick))).toBe(windSlotAtTick(BigInt(tick)));
    // 46 real minutes of a day of 200 are 12,696 ticks of the calendar.
    expect(windTurnAt(12_696n * 10n, 200)).toBe(30n);
  });
});
