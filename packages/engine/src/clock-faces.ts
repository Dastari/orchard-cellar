import { authorityDayProgress, clockMinutesAtDayProgress } from '@orchard/sim/time';
import type { WeatherForecast } from '@orchard/sim/weather-forecast';
import type { LoadedAsset } from '@orchard/ui';

/** The group of a clock's drawing with its face at every step of twelve hours, from twelve o'clock on. */
export const CLOCK_FACES = 'time';

/** The drawing of a clock that shows this time of day, or null when the thing has no such faces. */
export function clockFace(asset: LoadedAsset, calendarTick: bigint): { readonly animation: string; readonly frame: number } | null {
  const faces = asset.metadata.variants?.[CLOCK_FACES]?.length ?? 0;
  if (faces === 0) return null;
  const minutes = clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) % (12 * 60);
  return { animation: CLOCK_FACES, frame: Math.floor(minutes * faces / (12 * 60)) };
}

/** The group of a weather glass: the water low, half or high, and for each the eight winds clockwise from north. */
export const FORECAST_FACES = 'forecast';
const WATER = ['dry', 'clouds', 'rain'] as const;

/** The drawing of a weather glass that shows this forecast, or null when the thing has no such faces. */
export function forecastFace(asset: LoadedAsset, { sky, wind }: WeatherForecast): { readonly animation: string; readonly frame: number } | null {
  return asset.metadata.variants?.[FORECAST_FACES]?.length === WATER.length * 8
    ? { animation: FORECAST_FACES, frame: WATER.indexOf(sky) * 8 + wind } : null;
}
