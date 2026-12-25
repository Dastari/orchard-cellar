import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, SEASONS, type Season } from './time.js';

/** Seasons and years of a calendar tick (the clock of the world with its offset), without the rest of the calendar. */
const SEASON_TICKS = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON), YEAR_TICKS = SEASON_TICKS * BigInt(SEASONS.length);

export function seasonAtCalendarTick(calendarTick: bigint): Season {
  return SEASONS[Number((calendarTick > 0n ? calendarTick : 0n) % YEAR_TICKS / SEASON_TICKS)]!;
}
export function yearAtCalendarTick(calendarTick: bigint): number {
  return Number((calendarTick > 0n ? calendarTick : 0n) / YEAR_TICKS) + 1;
}
/** How far the season is, from 0 to just under 1. */
export const seasonPart = (calendarTick: bigint): number => Number((calendarTick > 0n ? calendarTick : 0n) % SEASON_TICKS) / Number(SEASON_TICKS);
/** When the first of these seasons begins after this moment. */
export function nextSeasonTick(seasons: readonly Season[], calendarTick: bigint): bigint {
  const start = (calendarTick > 0n ? calendarTick : 0n) / SEASON_TICKS;
  for (let ahead = 1n; ahead <= BigInt(SEASONS.length); ahead += 1n) {
    if (seasons.includes(seasonAtCalendarTick((start + ahead) * SEASON_TICKS))) return (start + ahead) * SEASON_TICKS;
  }
  return calendarTick;
}
