import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime, REAL_MINUTES_PER_GAME_DAY, REAL_QUARTER_TICKS } from './time.js';

/**
 * When it rains on a day that has rain, and when the wind turns. People wait for both by their own clock, so a longer day
 * has more showers and more turns of the wind, not longer ones: at 200 minutes three showers of a quarter of an hour in spring
 * and autumn and two in summer and winter, with ten grey minutes between. A day of 46 minutes has the one it always had.
 */
export interface Shower { /** Calendar ticks since six in the morning, both of them still wet. */ readonly from: number; readonly until: number }

const DAY = AUTHORITY_TICKS_PER_DAY, GREY_TICKS = REAL_QUARTER_TICKS * 10 / 15;
const at = (hour: number, minute = 0) => Math.round(dayProgressAtClockTime(hour, minute) * DAY);
/** The hours in which rain may fall, spring first. */
const RAIN_HOURS: readonly Shower[] = [
  { from: at(9), until: at(17) }, { from: at(10, 24), until: at(15, 36) }, { from: at(9), until: at(17) }, { from: at(9, 36), until: at(14, 24) },
];

const known = new Map<string, readonly Shower[]>();
/** The showers of a rain day of this season (0 is spring). Only the first begins with the hours of rain; the rest follow. */
export function showersOfDay(season: number, dayMinutes = REAL_MINUTES_PER_GAME_DAY): readonly Shower[] {
  const key = `${season}:${dayMinutes}`, before = known.get(key);
  if (before !== undefined) return before;
  const hours = RAIN_HOURS[season]!, calendar = (realTicks: number) => realTicks * REAL_MINUTES_PER_GAME_DAY / dayMinutes;
  const wet = calendar(REAL_QUARTER_TICKS), grey = calendar(GREY_TICKS);
  const count = Math.floor((hours.until - hours.from + grey) / (wet + grey) + 1e-9);
  const showers = count < 2 ? [hours] : Array.from({ length: count }, (_, index) => {
    const from = hours.from + index * (wet + grey); return { from: Math.round(from), until: Math.round(from + wet) };
  });
  known.set(key, showers);
  return showers;
}
export const showerFalls = (season: number, tickOfDay: number, dayMinutes?: number): boolean =>
  showersOfDay(season, dayMinutes).some(({ from, until }) => tickOfDay >= from && tickOfDay <= until);

/** The wind turns three times on a day of 46 minutes: at 06:00, 14:00 and 22:00 (World-D4). */
const WIND_TURNS_PER_DAY = 3n;
/** Which turn of the wind this is, counted from the first day on: three on each day of 46 minutes, as many in the same real
 * time on a longer one. */
export function windTurnAt(calendarTick: bigint, dayMinutes = REAL_MINUTES_PER_GAME_DAY): bigint {
  const safe = calendarTick < 0n ? 0n : calendarTick;
  return safe * WIND_TURNS_PER_DAY * BigInt(dayMinutes) / BigInt(DAY * REAL_MINUTES_PER_GAME_DAY);
}
