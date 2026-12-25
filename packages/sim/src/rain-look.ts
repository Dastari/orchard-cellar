/** How hard it rains and how wet the land is (wiki: Roadmap/Rain and Cloud Shadows). It follows from the weather mode and the clock of the world
 * alone, so every player sees the same rain, and nothing of it is stored. It is only for the eye: crops and fires ask `weather.ts` whether it rains. */
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, GAME_HOURS_PER_DAY, authorityDayIndex, authorityDayProgress, dayProgressAtClockTime } from './time.js';
import { scheduledRainAtTick, type WeatherMode } from './weather.js';

export const RAIN_FORCES = ['light', 'steady', 'downpour'] as const;
export type RainForce = typeof RAIN_FORCES[number];
export interface RainLook {
  /** 0 light, 1 steady, 2 downpour, and all between them. */
  readonly force: number;
  /** 0 to 1: how much of that rain falls. It begins and ends thin. */
  readonly amount: number;
  /** 0 to 1: how dark the wet ground and the wet roofs are. */
  readonly wet: number;
  /** 0 to 1: how far the puddles have filled. */
  readonly pools: number;
}
export const DRY: RainLook = { force: 0, amount: 0, wet: 0, pools: 0 };

const HOUR = 1 / GAME_HOURS_PER_DAY;
/** In game hours: the ground is wet after one, puddles take two to fill; after the rain the ground dries in two and a half and the puddles last three. */
export const WETTING_HOURS = 1, FILLING_HOURS = 2, DRYING_HOURS = 2.5, DRAINING_HOURS = 3;
/** How full the puddles get in light rain, steady rain and a downpour. */
const POOLS = [.3, .62, 1] as const;

/** When it rains on a rain day of spring, summer, autumn and winter (`scheduledRainAtTick`). */
export const RAIN_WINDOWS: readonly (readonly [number, number])[] = [
  [dayProgressAtClockTime(9), dayProgressAtClockTime(17)], [dayProgressAtClockTime(10, 24), dayProgressAtClockTime(15, 36)],
  [dayProgressAtClockTime(9), dayProgressAtClockTime(17)], [dayProgressAtClockTime(9, 36), dayProgressAtClockTime(14, 24)]];

function draw(day: bigint, salt: number): number {
  let h = Math.imul(Number(day % 0x7fffffffn) + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 0x1_0000_0000;
}
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
/** From 0 at `from` to 1 at `to`. */
const rise = (value: number, from: number, to: number): number => clamp((value - from) / (to - from));

/** The rain of one day: a quarter of the rain days only drizzle, half have steady rain, and a quarter a downpour in the middle. */
export function rainOfDay(day: bigint): RainForce {
  const at = draw(day, 1);
  return at < .25 ? 'light' : at < .75 ? 'steady' : 'downpour';
}
/** `at`: 0 when the rain begins, 1 when it ends. Every rain begins and ends light. */
function forceAt(kind: RainForce, at: number): number {
  if (kind === 'light') return 0;
  const steady = Math.min(rise(at, .14, .2), 1 - rise(at, .8, .86));
  return kind === 'steady' ? steady : steady + Math.min(rise(at, .36, .42), 1 - rise(at, .62, .68));
}
const amountAt = (at: number, share: number): number => at <= 0 || at >= 1 ? 0 : clamp(.15 + .85 * Math.min(at, 1 - at) / share);

/** Rain that somebody has switched on goes on day and night: every two hours of the clock another force. */
function forcedLook(tick: bigint): RainLook {
  const hours = Number(tick) / AUTHORITY_TICKS_PER_DAY * GAME_HOURS_PER_DAY, block = Math.floor(hours / 2);
  const of = (n: number): number => { const at = draw(BigInt(Math.max(0, n)), 2); return at < .3 ? 0 : at < .75 ? 1 : 2; };
  const now = of(block), before = of(block - 1), force = before + (now - before) * rise(hours / 2 - block, 0, .1);
  return { force, amount: 1, wet: 1, pools: poolsFor(force) };
}
const poolsFor = (force: number): number => force <= 1 ? POOLS[0] + (POOLS[1] - POOLS[0]) * force : POOLS[1] + (POOLS[2] - POOLS[1]) * (force - 1);

/** The days of rain, by the calendar that is in force; the season of the day says when on that day. */
function windowOf(mode: 'auto' | 'auto_varied' | 'auto_short', day: bigint): readonly [number, number] | null {
  const noon = day * BigInt(AUTHORITY_TICKS_PER_DAY) + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * dayProgressAtClockTime(12)));
  if (!scheduledRainAtTick(noon, mode)) return null;
  return RAIN_WINDOWS[Number(day / BigInt(DAYS_PER_SEASON) % 4n)]!;
}

/** Steps of a tenth of a game hour are finer than anybody can see. */
const STEP = HOUR / 10;
/** What the rain and the ground look like at this tick. */
export function rainLookAt(mode: WeatherMode, authorityTick: bigint): RainLook {
  const tick = authorityTick < 0n ? 0n : authorityTick;
  if (mode === 'rain') return forcedLook(tick);
  if (mode === 'clear' || mode === 'cloudy' || mode === 'wind') return DRY;
  const day = authorityDayIndex(tick), window = windowOf(mode, day), progress = authorityDayProgress(tick);
  if (window === null || progress <= window[0]) return DRY;
  const [begin, end] = window, kind = rainOfDay(day), length = end - begin;
  const at = (progress - begin) / length, share = HOUR / 2 / length;
  // No rain goes on over midnight, so what is wet now came from today.
  let wet = 0, pools = 0;
  for (let time = begin; time < progress; time += STEP) {
    const step = Math.min(STEP, progress - time), hours = step * GAME_HOURS_PER_DAY, then = (time - begin) / length;
    if (then < 1) {
      const full = poolsFor(forceAt(kind, then));
      wet = Math.min(1, wet + hours / WETTING_HOURS);
      // A puddle does not shrink because a downpour turns into a steady rain.
      if (pools < full) pools = Math.min(full, pools + hours / FILLING_HOURS);
    } else { wet = Math.max(0, wet - hours / DRYING_HOURS); pools = Math.max(0, pools - hours / DRAINING_HOURS); }
  }
  return { force: at < 1 ? forceAt(kind, at) : 0, amount: amountAt(at, share), wet, pools };
}
export const rainForceName = ({ force }: Pick<RainLook, 'force'>): RainForce => RAIN_FORCES[Math.round(force)]!;

/** The look that a client shows. It is the look of the clock, but a weather that somebody switches does not wet or dry the land at once. */
export class ShownRain {
  private shown: RainLook | null = null;
  private last = 0;
  /** `hours`: the clock of the world in game hours. It may step back a little when the server puts it right. */
  follow(target: RainLook, hours: number): RainLook {
    const before = this.shown, gone = before === null ? 0 : hours - this.last, passed = Math.max(0, gone);
    // The first look, and the one after a skipped night, is simply how it is.
    if (before === null || gone < -.2 || gone > 1) { this.last = hours; return this.shown = target; }
    this.last = Math.max(this.last, hours);
    const toward = (from: number, to: number, up: number, down: number): number => to > from ? Math.min(to, from + passed / up) : Math.max(to, from - passed / down);
    // A little faster than the clock wets and dries by itself, so that this never lags behind it.
    return this.shown = { force: toward(before.force, target.force, .1, .1), amount: toward(before.amount, target.amount, .25, .25),
      wet: toward(before.wet, target.wet, WETTING_HOURS * .8, DRYING_HOURS * .8), pools: toward(before.pools, target.pools, FILLING_HOURS * .8, DRAINING_HOURS * .8) };
  }
}
