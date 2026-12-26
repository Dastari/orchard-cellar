import { calendarAt, DAY_MINUTES, dayMinutesOf, tickAtCalendar, type CalendarPace } from './calendar-pace.js';
import {
  AUTHORITY_TICKS_PER_DAY,
  DAYS_PER_SEASON,
  LEGACY_AUTHORITY_TICKS_PER_DAY,
  LEGACY_DAYS_PER_SEASON,
  SEASONS,
  dayProgressAtClockTime,
} from './time.js';
import { legacyRainForWeatherMode, rainForWeatherMode, type WeatherMode } from './weather.js';
import { showersOfDay } from './showers.js';
import type { GrowthEnvironment } from './content/stateful-components.js';
export interface ObjectEnvironmentEpoch {
  readonly atTick: bigint;
  readonly calendarOffset: bigint;
  readonly weatherMode: WeatherMode;
}
export interface ObjectEnvironmentInterval {
  readonly throughTick: bigint;
  readonly environment: GrowthEnvironment;
}
const WEATHER_MINUTES = [0, 9 * 60, 9 * 60 + 36, 10 * 60 + 24, 14 * 60 + 24, 15 * 60 + 36, 17 * 60] as const;

function weatherBoundaries(ticksPerDay: number): readonly bigint[] {
  return WEATHER_MINUTES
    .flatMap(minutes => {
      const tick = BigInt(Math.round(dayProgressAtClockTime(Math.floor(minutes / 60), minutes % 60) * ticksPerDay));
      return [tick, tick + 1n];
    }).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY);
const SEASON = DAY * BigInt(DAYS_PER_SEASON);
const WEATHER_BOUNDARIES = weatherBoundaries(AUTHORITY_TICKS_PER_DAY);
/** A longer day has other showers: the first dry and the first wet steps of all four seasons. */
const showerBoundaries = (dayMinutes: number): readonly bigint[] => [0, 1, ...[0, 1, 2, 3].flatMap(season =>
  showersOfDay(season, dayMinutes).flatMap(({ from, until }) => [from, until + 1]))].sort((a, b) => a - b).map(BigInt);

const LEGACY_DAY = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
const LEGACY_SEASON = LEGACY_DAY * BigInt(LEGACY_DAYS_PER_SEASON);
const LEGACY_WEATHER_BOUNDARIES = weatherBoundaries(LEGACY_AUTHORITY_TICKS_PER_DAY);

function resolveIntervals(
  epochs: readonly ObjectEnvironmentEpoch[],
  from: bigint,
  through: bigint,
  local: GrowthEnvironment,
  limit: number,
  dayTicks: bigint,
  seasonTicks: bigint,
  boundaries: readonly bigint[],
  rainFn: (mode: WeatherMode, calendarTick: bigint, dayMinutes: number) => boolean,
  paces: readonly CalendarPace[] = [],
): readonly ObjectEnvironmentInterval[] {
  if (through <= from) return [];
  if (epochs.length === 0) throw new Error('object_environment_history_missing');
  const ordered = [...epochs].sort((a, b) => a.atTick < b.atTick ? -1 : a.atTick > b.atTick ? 1 : 0);
  // Until the length of the day changed for the first time, the epochs say themselves how far ahead the calendar was.
  const changed = paces[1]?.atTick;
  let cursor = from;
  const result: ObjectEnvironmentInterval[] = [];
  while (cursor < through && result.length < limit) {
    const sampleTick = cursor + 1n;
    const epoch = [...ordered].reverse().find(row => row.atTick <= sampleTick);
    if (epoch === undefined) throw new Error('object_environment_history_missing');
    const paced = changed !== undefined && sampleTick >= changed ? paces.filter(row => row.atTick <= sampleTick) : null;
    const dayMinutes = paced === null ? DAY_MINUTES : dayMinutesOf(paced), edges = dayMinutes === DAY_MINUTES ? boundaries : showerBoundaries(dayMinutes);
    const calendar = calendarAt(paced ?? epoch.calendarOffset, sampleTick);
    const safeCalendar = calendar < 0n ? 0n : calendar;
    const dayStart = safeCalendar / dayTicks * dayTicks;
    const boundary = edges.map(tick => dayStart + tick).find(tick => tick > safeCalendar) ?? dayStart + dayTicks;
    const nextEpoch = ordered.find(row => row.atTick > sampleTick)?.atTick ?? through + 1n;
    const weatherEnd = paced === null || safeCalendar !== calendar ? sampleTick + (boundary - safeCalendar) : tickAtCalendar(paced, boundary);
    const nextPace = paces.find(row => row.atTick > sampleTick)?.atTick ?? through + 1n;
    const end = [through, nextEpoch - 1n, nextPace - 1n, weatherEnd - 1n].reduce((a, b) => a < b ? a : b);
    result.push({ throughTick: end, environment: { ...local,
      season: SEASONS[Number((safeCalendar / seasonTicks) % BigInt(SEASONS.length))]!,
      raining: rainFn(epoch.weatherMode, safeCalendar, dayMinutes) } });
    cursor = end;
  }
  return result;
}

/** Bounded historical intervals. The authority persists throughTick and resumes
 * long offline catch-up in later per-object transactions. Weather is sampled at
 * the completed growth sweep, matching the kernel's discrete growth contract. */
export function objectEnvironmentIntervals(
  epochs: readonly ObjectEnvironmentEpoch[], from: bigint, through: bigint,
  local: GrowthEnvironment = {}, limit = 512, paces: readonly CalendarPace[] = [],
): readonly ObjectEnvironmentInterval[] {
  return resolveIntervals(epochs, from, through, local, limit, DAY, SEASON, WEATHER_BOUNDARIES, rainForWeatherMode, paces);
}

/** Legacy 15-minute / 7-day-season historical intervals, used once during World-D4 migration to settle objects before
 * closing legacy epochs and switching the calendar. */
export function legacyObjectEnvironmentIntervals(
  epochs: readonly ObjectEnvironmentEpoch[], from: bigint, through: bigint,
  local: GrowthEnvironment = {}, limit = 512,
): readonly ObjectEnvironmentInterval[] {
  return resolveIntervals(epochs, from, through, local, limit, LEGACY_DAY, LEGACY_SEASON, LEGACY_WEATHER_BOUNDARIES, legacyRainForWeatherMode);
}
