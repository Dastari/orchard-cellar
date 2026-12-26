import {
  AUTHORITY_TICKS_PER_DAY,
  DAYS_PER_SEASON,
  GAME_HOURS_PER_DAY,
  LEGACY_AUTHORITY_TICKS_PER_DAY,
  LEGACY_DAYS_PER_SEASON,
  authorityDayIndex,
  authorityDayProgress,
  dayProgressAtClockTime,
} from './time.js';
import { showerFalls, showersOfDay, windTurnAt } from './showers.js';

export const WEATHER_MODES = ['auto', 'rain', 'clear', 'cloudy', 'wind'] as const;
/** What a world stores. `auto` is the first 7-day fixed calendar; `auto_varied` is the 7-day varied calendar;
 * `auto_short` is the 3-day-season varied calendar (5 rain days per 12-day year, World-D4). A world changes over at the
 * start of a day (`weatherModeAtTick`), so nothing jumps in the middle of one. */
export type WeatherMode = (typeof WEATHER_MODES)[number] | 'auto_varied' | 'auto_short';
export const WIND_DIRECTION_MODES = ['auto', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type WindDirectionMode = (typeof WIND_DIRECTION_MODES)[number];

export interface WeatherVisualState {
  readonly raining: boolean;
  /** Opacity multiplier for authored cloud-shadow sprites. */
  readonly cloudShadow: number;
  /** Cloud amount before the legacy daylight-only shadow fade; also attenuates moonlight. */
  readonly cloudCover?: number;
  /** Normalized strength used by wind gusts and vegetation particles. */
  readonly wind: number;
  /** Normalized top-down direction shared by shadows, vegetation, and debris. */
  readonly windDirectionX: number;
  readonly windDirectionY: number;
}

const DIAGONAL = Math.SQRT1_2;
const WIND_VECTORS: Readonly<Record<Exclude<WindDirectionMode, 'auto'>, readonly [number, number]>> = {
  n: [0, -1], ne: [DIAGONAL, -DIAGONAL], e: [1, 0], se: [DIAGONAL, DIAGONAL],
  s: [0, 1], sw: [-DIAGONAL, DIAGONAL], w: [-1, 0], nw: [-DIAGONAL, -DIAGONAL],
};

export function isWindDirectionMode(value: string): value is WindDirectionMode {
  return WIND_DIRECTION_MODES.includes(value as WindDirectionMode);
}

export function nextWindDirectionMode(mode: WindDirectionMode): WindDirectionMode {
  const index = WIND_DIRECTION_MODES.indexOf(mode);
  return WIND_DIRECTION_MODES[(index + 1) % WIND_DIRECTION_MODES.length] ?? 'auto';
}

/** The way the wind blows on one of its turns, counted from the first day on. */
export function windVectorOfTurn(turn: bigint): readonly [number, number] {
  const automatic = WIND_DIRECTION_MODES[1 + Number(turn % BigInt(WIND_DIRECTION_MODES.length - 1))] ?? 'e';
  return automatic === 'auto' ? WIND_VECTORS.e : WIND_VECTORS[automatic];
}
export const windVectorAtTick = (authorityTick: bigint, dayMinutes?: number): readonly [number, number] =>
  windVectorOfTurn(windTurnAt(authorityTick, dayMinutes));

export function windVectorForMode(
  mode: WindDirectionMode,
  authorityTick: bigint,
  dayMinutes?: number,
): readonly [number, number] {
  return mode === 'auto' ? windVectorAtTick(authorityTick, dayMinutes) : WIND_VECTORS[mode];
}

export function isWeatherMode(value: string): value is WeatherMode {
  return value === 'auto_varied' || value === 'auto_short' || (WEATHER_MODES as readonly string[]).includes(value);
}

/** The name people see: all automatic calendars are simply the weather of the day. */
export function weatherModeName(mode: string): string {
  return mode === 'auto_varied' || mode === 'auto_short' ? 'auto' : mode;
}

/** What to store when somebody picks a weather by its name. A world that already has an older calendar keeps it until
 * its next morning. */
export function weatherModeToStore(mode: WeatherMode, stored?: string): WeatherMode {
  if (mode !== 'auto') return mode;
  return stored === 'auto' || stored === 'auto_varied' ? stored : 'auto_short';
}

/** The mode in force from this tick on. The first game hour is always dry in every calendar. */
export function weatherModeAtTick(mode: WeatherMode, authorityTick: bigint): WeatherMode {
  return (mode === 'auto' || mode === 'auto_varied')
    && authorityDayProgress(authorityTick) < 1 / GAME_HOURS_PER_DAY
    ? 'auto_short'
    : mode;
}

export function nextWeatherMode(mode: WeatherMode): WeatherMode {
  const index = (WEATHER_MODES as readonly string[]).indexOf(weatherModeName(mode));
  return WEATHER_MODES[(index + 1) % WEATHER_MODES.length] ?? 'auto';
}

/** The rain days of each season in the first 7-day calendar, spring first, counted from 0. */
const FIXED_RAIN_DAYS = [[1, 4], [3], [1, 5], [4]] as const;
/** Two rain days of one 7-day season never follow each other. */
const LEGACY_RAIN_DAY_PAIRS = Array.from({ length: LEGACY_DAYS_PER_SEASON }, (_, first) =>
  Array.from({ length: LEGACY_DAYS_PER_SEASON }, (_, second) => [first, second] as const))
  .flat().filter(([first, second]) => second - first > 1);
/** Two rain days of one 3-day season never follow each other (only days 0 and 2). */
const SHORT_RAIN_DAY_PAIRS = Array.from({ length: DAYS_PER_SEASON }, (_, first) =>
  Array.from({ length: DAYS_PER_SEASON }, (_, second) => [first, second] as const))
  .flat().filter(([first, second]) => second - first > 1);

/** A whole number from year and season alone, the same on every machine. */
function yearDraw(year: number, season: number): number {
  let mixed = Math.imul(year + 1, 0x9e3779b1) ^ Math.imul(season + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x7feb352d);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x846ca68b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

/** The rain days of one legacy 7-day season of one year, counted from 0. */
export function variedRainDays(year: number, season: number): readonly number[] {
  const draw = yearDraw(year, season);
  return FIXED_RAIN_DAYS[season]?.length === 2
    ? LEGACY_RAIN_DAY_PAIRS[draw % LEGACY_RAIN_DAY_PAIRS.length]!
    : [draw % LEGACY_DAYS_PER_SEASON];
}

/** Five rain days per 12-day year (World-D4): spring and autumn share three (alternating 2 and 1 by year draw),
 * summer gets one and winter gets one, keeping outdoor crops wet ~26% of the time with no adjacent rain days. */
export function shortSeasonRainDays(year: number, season: number): readonly number[] {
  const draw = yearDraw(year, season);
  const wettestIsSpring = (yearDraw(year, 4) & 1) === 0;
  const twoDays = (season === 0 && wettestIsSpring) || (season === 2 && !wettestIsSpring);
  return twoDays ? SHORT_RAIN_DAY_PAIRS[draw % SHORT_RAIN_DAY_PAIRS.length]! : [draw % DAYS_PER_SEASON];
}

export function scheduledRainAtTick(
  authorityTick: bigint,
  mode: 'auto' | 'auto_varied' | 'auto_short',
  seasonDays = DAYS_PER_SEASON,
  dayMinutes?: number,
): boolean {
  const day = authorityDayIndex(authorityTick);
  const daysInSeason = BigInt(seasonDays);
  const season = Number((day / daysInSeason) % 4n);
  const dayOfSeason = Number(day % daysInSeason);
  const year = Number(day / (daysInSeason * 4n));
  const rainDays: readonly number[] = mode === 'auto'
    ? FIXED_RAIN_DAYS[season]!
    : mode === 'auto_varied'
      ? variedRainDays(year, season)
      : shortSeasonRainDays(year, season);
  const safe = authorityTick < 0n ? 0n : authorityTick;
  return rainDays.includes(dayOfSeason) && showerFalls(season, Number(safe % BigInt(AUTHORITY_TICKS_PER_DAY)), dayMinutes);
}

/** Every rule that asks for rain says how long a day lasts, for a longer day has more showers (`showers.ts`). */
export function rainForWeatherMode(mode: WeatherMode, authorityTick: bigint, dayMinutes?: number): boolean {
  return weatherVisualState(mode, authorityTick, 'auto', dayMinutes).raining;
}

/** Legacy 15-minute / 7-day-season rain check, used solely when settling pre-World-D4 epochs during migration. */
export function legacyRainForWeatherMode(mode: WeatherMode, authorityTick: bigint): boolean {
  if (mode === 'rain') return true;
  if (mode === 'clear' || mode === 'cloudy' || mode === 'wind') return false;
  const safe = authorityTick < 0n ? 0n : authorityTick;
  const oldDay = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
  const day = safe / oldDay;
  const progress = Number(safe % oldDay) / LEGACY_AUTHORITY_TICKS_PER_DAY;
  const seasonDays = BigInt(LEGACY_DAYS_PER_SEASON);
  const season = Number((day / seasonDays) % 4n);
  const dayOfSeason = Number(day % seasonDays);
  const year = Number(day / (seasonDays * 4n));
  const rainDays: readonly number[] = mode === 'auto' ? FIXED_RAIN_DAYS[season]! : variedRainDays(year, season);
  const [begin, end] = season === 1
    ? [dayProgressAtClockTime(10, 24), dayProgressAtClockTime(15, 36)]
    : season === 3
      ? [dayProgressAtClockTime(9, 36), dayProgressAtClockTime(14, 24)]
      : [dayProgressAtClockTime(9), dayProgressAtClockTime(17)];
  return rainDays.includes(dayOfSeason) && progress >= begin && progress <= end;
}

function smoothStep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

/** Smoothly enters, holds, then leaves a weather window within one game day. */
function weatherWindow(
  progress: number,
  begin: number,
  fullAt: number,
  fadeAt: number,
  end: number,
): number {
  if (progress <= begin || progress >= end) return 0;
  if (progress < fullAt) return smoothStep((progress - begin) / (fullAt - begin));
  if (progress <= fadeAt) return 1;
  return smoothStep((end - progress) / (end - fadeAt));
}

/**
 * Resolves all cosmetic weather from persisted mode plus the authoritative clock.
 * Nothing random is stored client-side, so every player sees the same weather phase.
 */
export function weatherVisualState(
  mode: WeatherMode,
  authorityTick: bigint,
  windDirection: WindDirectionMode = 'auto',
  dayMinutes?: number,
): WeatherVisualState {
  const progress = authorityDayProgress(authorityTick);
  const [windDirectionX, windDirectionY] = windVectorForMode(windDirection, authorityTick, dayMinutes);
  const directed = (state: Omit<WeatherVisualState, 'windDirectionX' | 'windDirectionY'>): WeatherVisualState => ({
    ...state,
    cloudCover: state.cloudShadow,
    windDirectionX,
    windDirectionY,
  });
  const daylight = weatherWindow(
    progress,
    dayProgressAtClockTime(7),
    dayProgressAtClockTime(8),
    dayProgressAtClockTime(19, 36),
    dayProgressAtClockTime(21, 12),
  );
  const daylightClouds = (state: WeatherVisualState): WeatherVisualState => ({
    ...state,
    // There is no visible cloud sprite: these are ground shadows, so suppress them
    // outside sunlit hours unless rain is actively providing overcast shading.
    cloudShadow: state.raining ? state.cloudShadow : state.cloudShadow * daylight,
  });
  if (mode === 'clear') return directed({ raining: false, cloudShadow: 0, wind: 0.05 });
  if (mode === 'cloudy') return daylightClouds(directed({ raining: false, cloudShadow: 0.78, wind: 0.22 }));
  if (mode === 'wind') return daylightClouds(directed({ raining: false, cloudShadow: 0.42, wind: 1 }));
  if (mode === 'rain') return directed({ raining: true, cloudShadow: 0.9, wind: 0.58 });

  const day = authorityDayIndex(authorityTick);
  const season = Number((day / BigInt(DAYS_PER_SEASON)) % 4n);
  const seasonal = season === 0
    ? { cloudBase: 0.1, cloudPulse: 0.18, windBase: 0.08, windPulse: 0.12, rainWind: 0.34 }
    : season === 1
      ? { cloudBase: 0.05, cloudPulse: 0.14, windBase: 0.06, windPulse: 0.09, rainWind: 0.28 }
      : season === 2
        ? { cloudBase: 0.14, cloudPulse: 0.3, windBase: 0.12, windPulse: 0.26, rainWind: 0.42 }
        : { cloudBase: 0.1, cloudPulse: 0.22, windBase: 0.09, windPulse: 0.16, rainWind: 0.3 };
  const fairWeather = weatherWindow(
    progress,
    dayProgressAtClockTime(10, 48),
    dayProgressAtClockTime(12, 48),
    dayProgressAtClockTime(16, 24),
    dayProgressAtClockTime(18, 24),
  );
  const dayStart = day * BigInt(AUTHORITY_TICKS_PER_DAY);
  const rainDay = scheduledRainAtTick(
    dayStart + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * dayProgressAtClockTime(12))),
    mode,
  );
  const rainBuildUp = rainDay ? weatherWindow(
    progress,
    dayProgressAtClockTime(7, 36),
    dayProgressAtClockTime(8, 48),
    dayProgressAtClockTime(17, 12),
    dayProgressAtClockTime(19, 36),
  ) : 0;
  const raining = scheduledRainAtTick(authorityTick, mode, DAYS_PER_SEASON, dayMinutes);
  const showers = showersOfDay(season, dayMinutes), tickOfDay = Number(authorityTick < 0n ? 0n : authorityTick % BigInt(AUTHORITY_TICKS_PER_DAY));
  // Between two showers the sky stays grey.
  const between = rainDay && !raining && tickOfDay > showers[0]!.from && tickOfDay < showers.at(-1)!.until;
  return daylightClouds(directed({
    raining,
    cloudShadow: raining
      ? 0.86
      : between ? 0.7 : seasonal.cloudBase + Math.max(fairWeather * seasonal.cloudPulse, rainBuildUp * 0.38),
    wind: raining
      ? seasonal.rainWind
      : seasonal.windBase + Math.max(
        fairWeather * seasonal.windPulse,
        rainBuildUp * Math.max(0, seasonal.rainWind - seasonal.windBase),
      ),
  }));
}
