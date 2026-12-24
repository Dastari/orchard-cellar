import { AUTHORITY_TICKS_PER_DAY, authorityDayIndex, clockMinutesAtDayProgress } from './time.js';
import { weatherModeAtTick, weatherVisualState, windVectorForMode, type WeatherMode, type WindDirectionMode } from './weather.js';

export interface WeatherForecast {
  readonly sky: 'dry' | 'clouds' | 'rain';
  /** Full hours of the clock between which it rains; null when it stays dry or rains all day. */
  readonly rain: readonly [from: number, until: number] | null;
  /** The compass point the wind blows to at dawn (06:00), clockwise from north in eighths of a turn. */
  readonly wind: number;
  /** The three wind turns of tomorrow: at 06:00, 14:00 and 22:00 (World-D4). */
  readonly winds: readonly [morning: number, afternoon: number, night: number];
}

/** The weather changes only on these steps, twelve game minutes long. */
const STEPS = 120;
const CLOUDY = 0.4;

function forecastForDay(mode: WeatherMode, day: bigint, windDirection: WindDirectionMode): WeatherForecast {
  const ticks = BigInt(AUTHORITY_TICKS_PER_DAY), dayStart = day * ticks;
  // The first calendar ends with the day it is found on.
  const inForce = weatherModeAtTick(mode, dayStart);
  let clouds = 0, first = -1, last = -1, wet = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const state = weatherVisualState(inForce, dayStart + ticks * BigInt(step) / BigInt(STEPS), windDirection);
    clouds = Math.max(clouds, state.cloudCover ?? state.cloudShadow);
    if (!state.raining) continue;
    if (first < 0) first = step;
    last = step;
    wet += 1;
  }
  const compassAt = (at: bigint) => {
    const [x, y] = windVectorForMode(windDirection, at);
    return (Math.round(Math.atan2(x, -y) / (Math.PI / 4)) + 8) % 8;
  };
  const winds: readonly [number, number, number] = [
    compassAt(dayStart),
    compassAt(dayStart + ticks / 3n),
    compassAt(dayStart + (ticks * 2n) / 3n),
  ];
  const wind = winds[0];
  if (wet === 0) return { sky: clouds >= CLOUDY ? 'clouds' : 'dry', rain: null, wind, winds };
  const hour = (step: number) => clockMinutesAtDayProgress(step / STEPS) / 60;
  return { sky: 'rain', rain: wet === STEPS ? null : [Math.floor(hour(first)), Math.ceil(hour(last))], wind, winds };
}

let latest: { readonly key: string; readonly forecast: WeatherForecast } | null = null;

/** What a weather glass shows: tomorrow, by the very rules that will make tomorrow's weather. Only an owner who sets the
 * weather, the wind or the calendar can change it, and then the glass follows at once. */
export function forecastForTomorrow(mode: WeatherMode, calendarTick: bigint, windDirection: WindDirectionMode): WeatherForecast {
  const day = authorityDayIndex(calendarTick < 0n ? 0n : calendarTick) + 1n, key = `${mode}:${day}:${windDirection}`;
  if (latest?.key !== key) latest = { key, forecast: forecastForDay(mode, day, windDirection) };
  return latest.forecast;
}
