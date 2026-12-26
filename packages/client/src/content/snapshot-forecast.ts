import { isWeatherMode, isWindDirectionMode } from '@orchard/sim/weather';
import { forecastForTomorrow, type WeatherForecast } from '@orchard/sim/weather-forecast';
import { dayMinutesOf } from '@orchard/sim/calendar-pace';
import { calendarTickForSnapshot, cropCalendarOffsetForSnapshot, type TimingClockSnapshot } from './timing-clock.js';

type ForecastSnapshot = TimingClockSnapshot & {
  readonly environment: { readonly weatherMode?: string } | null;
  readonly wind: { readonly direction: string } | null;
};

/** Tomorrow's weather, from the same rows that make today's. */
export function forecastForSnapshot(snapshot: ForecastSnapshot): WeatherForecast {
  const mode = snapshot.environment?.weatherMode ?? 'auto', wind = snapshot.wind?.direction ?? 'auto';
  return forecastForTomorrow(isWeatherMode(mode) ? mode : 'auto', calendarTickForSnapshot(snapshot), isWindDirectionMode(wind) ? wind : 'auto', dayMinutesOf(cropCalendarOffsetForSnapshot(snapshot)));
}
