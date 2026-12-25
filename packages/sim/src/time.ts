import { SIM_TICKS_PER_SECOND } from './state.js';
import { SIM_STEPS_PER_AUTHORITY_TICK } from './net-timing.js';

export const REAL_MINUTES_PER_GAME_DAY = 46;
export const TICKS_PER_DAY = SIM_TICKS_PER_SECOND * 60 * REAL_MINUTES_PER_GAME_DAY;
export const AUTHORITY_TICKS_PER_DAY = TICKS_PER_DAY / SIM_STEPS_PER_AUTHORITY_TICK;
/** Fifteen real minutes. Growth, watering, fruit, brewing, machines and all that a player may do "once in a while" count
 * in these, never in game days: a change of the length of the day must not change them (World-D4). */
export const REAL_QUARTER_SIM_TICKS = SIM_TICKS_PER_SECOND * 60 * 15;
export const REAL_QUARTER_TICKS = REAL_QUARTER_SIM_TICKS / SIM_STEPS_PER_AUTHORITY_TICK;
export const LEGACY_AUTHORITY_TICKS_PER_DAY = REAL_QUARTER_TICKS;
export const LEGACY_DAYS_PER_SEASON = 7;
export const GAME_DAY_START_HOUR = 6;
export const GAME_HOURS_PER_DAY = 24;
export const DAYS_PER_SEASON = 3;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const LUNAR_CYCLE_DAYS_NUMERATOR = 19;
export const LUNAR_CYCLE_DAYS_DENOMINATOR = 2;
export const MOON_PHASES = [
  'full_moon',
  'waning_gibbous',
  'last_quarter',
  'waning_crescent',
  'new_moon',
  'waxing_crescent',
  'first_quarter',
  'waxing_gibbous',
] as const;
export type MoonPhase = (typeof MOON_PHASES)[number];

/** Illumination at each phase center, in per mille. Intermediate ticks use
 * fixed-point linear interpolation so two clients always agree exactly. */
export const LUNAR_ILLUMINATION_ANCHORS = [1000, 854, 500, 146, 0, 146, 500, 854] as const;

export interface CalendarTime {
  readonly totalDay: number;
  readonly year: number;
  readonly season: Season;
  readonly dayOfSeason: number;
  readonly tickOfDay: number;
  readonly dayProgress: number;
  readonly hour: number;
  readonly minute: number;
}

export function clockMinutesAtDayProgress(dayProgress: number): number {
  const normalized = ((dayProgress % 1) + 1) % 1;
  return (GAME_DAY_START_HOUR * 60 + Math.floor(normalized * GAME_HOURS_PER_DAY * 60 + 1e-9))
    % (GAME_HOURS_PER_DAY * 60);
}

/** Converts a wall-clock time to progress through the named game day, whose
 * boundary remains 06:00. Times before 06:00 therefore live at its far end. */
export function dayProgressAtClockTime(hour: number, minute = 0): number {
  const minutesPerDay = GAME_HOURS_PER_DAY * 60;
  const clockMinutes = Math.floor(hour * 60 + minute);
  const sinceDayStart = ((clockMinutes - GAME_DAY_START_HOUR * 60) % minutesPerDay + minutesPerDay)
    % minutesPerDay;
  return sinceDayStart / minutesPerDay;
}

/** Hours on the clock at a tick of the calendar, counted on over the days: 33 is nine in the morning of the second day.
 * The first day begins at `GAME_DAY_START_HOUR`, not at midnight. Take the rest by 24 for the hour people see. */
export const clockHoursAtCalendarTick = (calendarTick: bigint): number =>
  GAME_DAY_START_HOUR + Number(calendarTick > 0n ? calendarTick : 0n) * GAME_HOURS_PER_DAY / AUTHORITY_TICKS_PER_DAY;

export function calendarAtTick(tick: number): CalendarTime {
  const safeTick = Math.max(0, Math.floor(tick));
  const totalDay = Math.floor(safeTick / TICKS_PER_DAY);
  const tickOfDay = safeTick % TICKS_PER_DAY;
  const dayProgress = tickOfDay / TICKS_PER_DAY;
  const gameMinutes = clockMinutesAtDayProgress(dayProgress);
  const seasonIndex = Math.floor(totalDay / DAYS_PER_SEASON) % SEASONS.length;
  return {
    totalDay,
    year: Math.floor(totalDay / (DAYS_PER_SEASON * SEASONS.length)) + 1,
    season: SEASONS[seasonIndex] ?? 'spring',
    dayOfSeason: (totalDay % DAYS_PER_SEASON) + 1,
    tickOfDay,
    dayProgress,
    hour: Math.floor(gameMinutes / 60),
    minute: gameMinutes % 60,
  };
}

/** The calendar of a tick as the world counts and stores them, which are fewer than the steps of the simulation. */
export function calendarAtAuthorityTick(tick: bigint): CalendarTime {
  return calendarAtTick(Number(tick) * SIM_STEPS_PER_AUTHORITY_TICK);
}

export function nextDayTick(tick: number): number {
  return (Math.floor(Math.max(0, tick) / TICKS_PER_DAY) + 1) * TICKS_PER_DAY;
}

export function authorityDayIndex(authorityTick: bigint): bigint {
  return authorityTick / BigInt(AUTHORITY_TICKS_PER_DAY);
}

export function authorityDayProgress(authorityTick: bigint): number {
  const tickOfDay = authorityTick % BigInt(AUTHORITY_TICKS_PER_DAY);
  return Number(tickOfDay) / AUTHORITY_TICKS_PER_DAY;
}

function positiveModulo(value: bigint, divisor: bigint): bigint {
  const remainder = value % divisor;
  return remainder < 0n ? remainder + divisor : remainder;
}

function lunarScaledTick(authorityTick: bigint): readonly [bigint, bigint] {
  const cycle = BigInt(AUTHORITY_TICKS_PER_DAY * LUNAR_CYCLE_DAYS_NUMERATOR);
  return [positiveModulo(authorityTick * BigInt(LUNAR_CYCLE_DAYS_DENOMINATOR), cycle), cycle];
}

export function lunarCycleProgressAtAuthorityTick(authorityTick: bigint): number {
  const [tick, cycle] = lunarScaledTick(authorityTick);
  return Number(tick) / Number(cycle);
}

export function lunarPhaseIndexAtAuthorityTick(authorityTick: bigint): number {
  const [tick, cycle] = lunarScaledTick(authorityTick);
  const nearestCenter = (tick * BigInt(MOON_PHASES.length) + cycle / 2n) / cycle;
  return Number(nearestCenter % BigInt(MOON_PHASES.length));
}

export function lunarPhaseAtAuthorityTick(authorityTick: bigint): MoonPhase {
  return MOON_PHASES[lunarPhaseIndexAtAuthorityTick(authorityTick)] ?? 'full_moon';
}

export function lunarIlluminationAtAuthorityTick(authorityTick: bigint): number {
  const [tick, cycle] = lunarScaledTick(authorityTick);
  const phasePosition = tick * BigInt(MOON_PHASES.length);
  const leftIndex = Number(phasePosition / cycle);
  const remainder = phasePosition % cycle;
  const rightIndex = (leftIndex + 1) % MOON_PHASES.length;
  const left = BigInt(LUNAR_ILLUMINATION_ANCHORS[leftIndex] ?? 1000);
  const right = BigInt(LUNAR_ILLUMINATION_ANCHORS[rightIndex] ?? 1000);
  const weighted = left * (cycle - remainder) + right * remainder;
  return Number((weighted + cycle / 2n) / cycle);
}

export function authorityTickAtDayProgress(authorityTick: bigint, progress: number): bigint {
  const ticksPerDay = BigInt(AUTHORITY_TICKS_PER_DAY);
  const day = authorityTick / ticksPerDay;
  const safeProgress = Math.max(0, Math.min(1, progress));
  const tickOfDay = BigInt(Math.min(
    AUTHORITY_TICKS_PER_DAY - 1,
    Math.round(safeProgress * (AUTHORITY_TICKS_PER_DAY - 1)),
  ));
  return day * ticksPerDay + tickOfDay;
}

export function shiftAuthorityDay(authorityTick: bigint, days: number): bigint {
  const ticksPerDay = BigInt(AUTHORITY_TICKS_PER_DAY);
  const shifted = authorityTick + BigInt(Math.trunc(days)) * ticksPerDay;
  return shifted < 0n ? authorityTick % ticksPerDay : shifted;
}

export function simTickOfDayAtAuthorityTick(authorityTick: bigint): number {
  const authorityTickOfDay = authorityTick % BigInt(AUTHORITY_TICKS_PER_DAY);
  return Number(authorityTickOfDay) * SIM_STEPS_PER_AUTHORITY_TICK;
}

/** Converts a legacy 15-minute / 7-day-season calendar tick to the new 46-minute / 3-day-season calendar,
 * keeping the same year, season, relative position within the season, and time of day (World-D4). */
export function mapLegacyCalendarTick(oldCalendarTick: bigint): {
  readonly calendarTick: bigint;
  readonly oldTotalDay: bigint;
  readonly newTotalDay: bigint;
} {
  const safe = oldCalendarTick < 0n ? 0n : oldCalendarTick;
  const oldDayTicks = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
  const oldSeasonDays = BigInt(LEGACY_DAYS_PER_SEASON);
  const oldYearDays = oldSeasonDays * BigInt(SEASONS.length);
  const newDayTicks = BigInt(AUTHORITY_TICKS_PER_DAY);
  const newSeasonDays = BigInt(DAYS_PER_SEASON);
  const newYearDays = newSeasonDays * BigInt(SEASONS.length);
  const oldTotalDay = safe / oldDayTicks;
  const oldTickOfDay = safe % oldDayTicks;
  const year = oldTotalDay / oldYearDays;
  const season = (oldTotalDay / oldSeasonDays) % BigInt(SEASONS.length);
  const oldDayOfSeason = oldTotalDay % oldSeasonDays;
  const newDayOfSeason = (oldDayOfSeason * newSeasonDays) / oldSeasonDays;
  const newTotalDay = year * newYearDays + season * newSeasonDays + newDayOfSeason;
  const newTickOfDay = (oldTickOfDay * newDayTicks) / oldDayTicks;
  return { calendarTick: newTotalDay * newDayTicks + newTickOfDay, oldTotalDay, newTotalDay };
}

/** Scales an intra-day authority tick (such as a shift start or end) from the legacy 15-minute day to the 46-minute day,
 * preserving its exact wall-clock hour and minute. */
export function scaleLegacyTickOfDay(oldTickOfDay: number): number {
  const clamped = Math.max(0, Math.min(LEGACY_AUTHORITY_TICKS_PER_DAY, Math.round(oldTickOfDay)));
  return Math.round((clamped * AUTHORITY_TICKS_PER_DAY) / LEGACY_AUTHORITY_TICKS_PER_DAY);
}

/** Maps a stored "last done on day N" watermark across the calendar cutover so anything already done today stays done
 * today (never paid twice) and anything done before today remains eligible today (never skipped). */
export function mapLegacyDoneDay(storedDay: number, oldCurrentDay: number, newCurrentDay: number): number {
  if (storedDay < 0) return storedDay;
  if (storedDay >= oldCurrentDay) return newCurrentDay + (storedDay - oldCurrentDay);
  return newCurrentDay - 1;
}
