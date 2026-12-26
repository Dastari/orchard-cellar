import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, authorityDayIndex, clockMinutesAtDayProgress } from './time.js';
import { DAY_MINUTES } from './calendar-pace.js';
import { showersOfDay, windTurnAt } from './showers.js';
import { weatherModeAtTick, weatherVisualState, windVectorForMode, windVectorOfTurn, type WeatherMode, type WindDirectionMode } from './weather.js';

export interface WeatherForecast {
  readonly sky: 'dry' | 'clouds' | 'rain';
  /** Full hours of the clock between which it rains; null when it stays dry or rains all day. */
  readonly rain: readonly [from: number, until: number] | null;
  /** It rains in showers, with dry minutes between. */
  readonly showers?: true;
  /** The first of `winds`. */
  readonly wind: number;
  /** On a longer day the wind turns too often to tell of tomorrow: `winds` are then the one that blows now and the next two. */
  readonly windsFromNow?: true;
  /** Three compass points the wind blows to, clockwise from north in eighths of a turn: tomorrow at 06:00, 14:00 and 22:00 (World-D4). */
  readonly winds: readonly [morning: number, afternoon: number, night: number];
}

/** The weather changes only on these steps, twelve game minutes long. */
const STEPS = 120;
const CLOUDY = 0.4;

function forecastForDay(mode: WeatherMode, day: bigint, windDirection: WindDirectionMode, now: bigint, dayMinutes: number): WeatherForecast {
  const ticks = BigInt(AUTHORITY_TICKS_PER_DAY), dayStart = day * ticks;
  // The first calendar ends with the day it is found on.
  const inForce = weatherModeAtTick(mode, dayStart);
  let clouds = 0, first = -1, last = -1, wet = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const state = weatherVisualState(inForce, dayStart + ticks * BigInt(step) / BigInt(STEPS), windDirection, dayMinutes);
    clouds = Math.max(clouds, state.cloudCover ?? state.cloudShadow);
    if (!state.raining) continue;
    if (first < 0) first = step;
    last = step;
    wet += 1;
  }
  const compass = ([x, y]: readonly [number, number]) => (Math.round(Math.atan2(x, -y) / (Math.PI / 4)) + 8) % 8;
  const compassAt = (at: bigint) => compass(windVectorForMode(windDirection, at));
  const turn = windTurnAt(now, dayMinutes), windsFromNow = dayMinutes !== DAY_MINUTES;
  const compassOf = (one: bigint) => windDirection === 'auto' ? compass(windVectorOfTurn(one)) : compassAt(now);
  const winds: readonly [number, number, number] = windsFromNow ? [compassOf(turn), compassOf(turn + 1n), compassOf(turn + 2n)] : [
    compassAt(dayStart),
    compassAt(dayStart + ticks / 3n),
    compassAt(dayStart + (ticks * 2n) / 3n),
  ];
  const wind = winds[0], turns = { wind, winds, ...(windsFromNow ? { windsFromNow } as const : {}) };
  if (wet === 0) return { sky: clouds >= CLOUDY ? 'clouds' : 'dry', rain: null, ...turns };
  const hour = (step: number) => clockMinutesAtDayProgress(step / STEPS) / 60;
  return { sky: 'rain', rain: wet === STEPS ? null : [Math.floor(hour(first)), Math.ceil(hour(last))], ...turns,
    ...(wet < STEPS && showersOfDay(Number(day / BigInt(DAYS_PER_SEASON) % 4n), dayMinutes).length > 1 ? { showers: true } as const : {}) };
}

let latest: { readonly key: string; readonly forecast: WeatherForecast } | null = null;

/** What a weather glass shows: tomorrow, by the very rules that will make tomorrow's weather. Only an owner who sets the
 * weather, the wind or the calendar can change it, and then the glass follows at once. */
export function forecastForTomorrow(mode: WeatherMode, calendarTick: bigint, windDirection: WindDirectionMode, dayMinutes: number = DAY_MINUTES): WeatherForecast {
  const day = authorityDayIndex(calendarTick < 0n ? 0n : calendarTick) + 1n, turn = dayMinutes === DAY_MINUTES ? '' : windTurnAt(calendarTick, dayMinutes);
  const key = `${mode}:${day}:${windDirection}:${dayMinutes}:${turn}`;
  if (latest?.key !== key) latest = { key, forecast: forecastForDay(mode, day, windDirection, calendarTick, dayMinutes) };
  return latest.forecast;
}
