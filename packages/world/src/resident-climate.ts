import {
  DAYS_PER_SEASON,
  SEASONS,
  authorityDayIndex,
  authorityDayProgress,
  clockMinutesAtDayProgress,
  isWeatherMode,
  rainForWeatherMode,
  type Season,
  type SpaceEnvironment,
} from '@orchard/sim';

export interface ResidentLocation {
  /** Actual occupied space, independent of the planned destination. */
  environment: SpaceEnvironment;
  biome?: string | undefined;
  /** Effective rain permission after per-space overrides. */
  weather?: boolean;
}

export interface ResidentClimate {
  season: Season;
  temperatureC: number;
  raining: boolean;
  hot: boolean;
  cold: boolean;
  sheltered: boolean;
}

// Gameplay tuning. The seasonal baseline is the early afternoon high.
const highs = { spring: 21, summer: 32, autumn: 18, winter: 7 };

export function residentClimate(
  calendarTick: bigint,
  weatherMode: string,
  location: ResidentLocation,
  dayMinutes?: number,
): ResidentClimate {
  const tick = calendarTick < 0n ? 0n : calendarTick;
  const season =
    SEASONS[Number((authorityDayIndex(tick) / BigInt(DAYS_PER_SEASON)) % BigInt(SEASONS.length))]!;
  if (location.environment !== 'outdoor') {
    return { season, temperatureC: 20, raining: false, hot: false, cold: false, sheltered: true };
  }
  const mode = isWeatherMode(weatherMode) ? weatherMode : 'auto';
  const raining = location.weather !== false && rainForWeatherMode(mode, tick, dayMinutes);
  const minute = clockMinutesAtDayProgress(authorityDayProgress(tick));
  const hoursFromPeak = Math.abs(minute / 60 - 14);
  const cooling = Math.round(Math.min(hoursFromPeak, 24 - hoursFromPeak));
  const biome = location.biome;
  const regional =
    biome === 'desert' || biome?.startsWith('desert_')
      ? 9
      : biome === 'savanna'
        ? 5
        : biome === 'highland'
          ? -8
          : 0;
  const temperatureC = highs[season] + regional - cooling - (raining ? 4 : mode === 'cloudy' ? 2 : 0);
  return {
    season,
    temperatureC,
    raining,
    hot: temperatureC >= 30,
    cold: temperatureC <= 8,
    sheltered: false,
  };
}
