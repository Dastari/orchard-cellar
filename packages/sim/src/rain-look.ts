/** How hard it rains and how wet the land is (wiki: Roadmap/Rain and Cloud Shadows). It follows from the weather mode and the clock of the world
 * alone, so every player sees the same rain, and nothing of it is stored. It is only for the eye: crops and fires ask `weather.ts` whether it rains. */
import { showersOfDay } from './showers.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, GAME_HOURS_PER_DAY, REAL_MINUTES_PER_GAME_DAY, authorityDayIndex, authorityDayProgress, dayProgressAtClockTime } from './time.js';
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
/** In hours of a day of 46 minutes: the ground is wet after one, puddles take two to fill. One sees at once that it rains, so on a longer day both keep
 * their real time (two and four minutes). After the rain the sun dries the ground in two and a half hours of any day, and the puddles last three. */
export const WETTING_HOURS = 1, FILLING_HOURS = 2, DRYING_HOURS = 2.5, DRAINING_HOURS = 3;
/** How full the puddles get in light rain, steady rain and a downpour. */
const POOLS = [.3, .62, 1] as const;

/** The showers of a rain day of this season, as parts of the day (`showers.ts`). */
const windowsOf = (season: number, dayMinutes: number): readonly (readonly [number, number])[] =>
  showersOfDay(season, dayMinutes).map(({ from, until }) => [from / AUTHORITY_TICKS_PER_DAY, until / AUTHORITY_TICKS_PER_DAY]);

function draw(day: bigint, salt: number): number {
  let h = Math.imul(Number(day % 0x7fffffffn) + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 0x1_0000_0000;
}
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
/** From 0 at `from` to 1 at `to`. */
const rise = (value: number, from: number, to: number): number => clamp((value - from) / (to - from));

/** One shower: a quarter only drizzle, half are steady rain, and a quarter have a downpour in the middle. */
export function rainOfShower(day: bigint, shower = 0): RainForce {
  const at = draw(day, 1 + shower * 16);
  return at < .25 ? 'light' : at < .75 ? 'steady' : 'downpour';
}
/** `at`: 0 when the rain begins, 1 when it ends. Every rain begins and ends light. */
function forceAt(kind: RainForce, at: number): number {
  if (kind === 'light') return 0;
  const steady = Math.min(rise(at, .14, .2), 1 - rise(at, .8, .86));
  return kind === 'steady' ? steady : steady + Math.min(rise(at, .36, .42), 1 - rise(at, .62, .68));
}
const amountAt = (at: number, share: number): number => at <= 0 || at >= 1 ? 0 : clamp(.15 + .85 * Math.min(at, 1 - at) / share);

/** Rain that somebody has switched on goes on day and night: every four real minutes another force. */
function forcedLook(tick: bigint, dayMinutes: number): RainLook {
  const hours = Number(tick) / AUTHORITY_TICKS_PER_DAY * GAME_HOURS_PER_DAY * dayMinutes / REAL_MINUTES_PER_GAME_DAY, block = Math.floor(hours / 2);
  const of = (n: number): number => { const at = draw(BigInt(Math.max(0, n)), 2); return at < .3 ? 0 : at < .75 ? 1 : 2; };
  const now = of(block), before = of(block - 1), force = before + (now - before) * rise(hours / 2 - block, 0, .1);
  return { force, amount: 1, wet: 1, pools: poolsFor(force) };
}
const poolsFor = (force: number): number => force <= 1 ? POOLS[0] + (POOLS[1] - POOLS[0]) * force : POOLS[1] + (POOLS[2] - POOLS[1]) * (force - 1);

/** The days of rain, by the calendar that is in force; the season of the day says when on that day. */
function showersOn(mode: 'auto' | 'auto_varied' | 'auto_short', day: bigint, dayMinutes: number): readonly (readonly [number, number])[] {
  const noon = day * BigInt(AUTHORITY_TICKS_PER_DAY) + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * dayProgressAtClockTime(12)));
  return scheduledRainAtTick(noon, mode) ? windowsOf(Number(day / BigInt(DAYS_PER_SEASON) % 4n), dayMinutes) : [];
}

/** What the rain and the ground look like at this tick. */
export function rainLookAt(mode: WeatherMode, authorityTick: bigint, dayMinutes = REAL_MINUTES_PER_GAME_DAY): RainLook {
  const tick = authorityTick < 0n ? 0n : authorityTick;
  if (mode === 'rain') return forcedLook(tick, dayMinutes);
  if (mode === 'clear' || mode === 'cloudy' || mode === 'wind') return DRY;
  const day = authorityDayIndex(tick), showers = showersOn(mode, day, dayMinutes), progress = authorityDayProgress(tick);
  if (showers.length === 0 || progress <= showers[0]![0]) return DRY;
  // An hour of a day of 46 minutes, as a part of this one. A tenth of it is a finer step than anybody can see.
  const hour = HOUR * REAL_MINUTES_PER_GAME_DAY / dayMinutes, fine = hour / 10;
  // No rain goes on over midnight, so what is wet now came from today.
  let wet = 0, pools = 0, dryFrom = showers[0]![0];
  const dry = (until: number): void => { const hours = Math.max(0, until - dryFrom) * GAME_HOURS_PER_DAY; wet = Math.max(0, wet - hours / DRYING_HOURS); pools = Math.max(0, pools - hours / DRAINING_HOURS); };
  for (const [index, [begin, end]] of showers.entries()) {
    if (progress <= begin) break;
    dry(begin);
    const kind = rainOfShower(day, index), length = end - begin, until = Math.min(progress, end);
    for (let time = begin; time < until; time += fine) {
      const hours = Math.min(fine, until - time) / hour, full = poolsFor(forceAt(kind, (time - begin) / length));
      wet = Math.min(1, wet + hours / WETTING_HOURS);
      // A puddle does not shrink because a downpour turns into a steady rain.
      if (pools < full) pools = Math.min(full, pools + hours / FILLING_HOURS);
    }
    const at = (progress - begin) / length;
    if (at < 1) return { force: forceAt(kind, at), amount: amountAt(at, hour / 2 / length), wet, pools };
    dryFrom = end;
  }
  dry(progress);
  return { force: 0, amount: 0, wet, pools };
}
export const rainForceName = ({ force }: Pick<RainLook, 'force'>): RainForce => RAIN_FORCES[Math.round(force)]!;

/** The look that a client shows. It is the look of the clock, but a weather that somebody switches does not wet or dry the land at once. */
export class ShownRain {
  private shown: RainLook | null = null;
  private last = 0;
  private lastReal = 0;
  /** `hours`: the clock of the world in game hours, by which the sun dries the land. `real`: the hours of days that all last 46 minutes, by which rain comes
   * and wets it. Either may step back a little when the server puts it right. */
  follow(target: RainLook, hours: number, real = hours): RainLook {
    const before = this.shown, gone = before === null ? 0 : hours - this.last, goneReal = before === null ? 0 : real - this.lastReal;
    const passed = Math.max(0, gone), rained = Math.max(0, goneReal), jumped = (by: number): boolean => by < -.2 || by > 1;
    // The first look, and the one after a skipped night, is simply how it is.
    if (before === null || jumped(gone) || jumped(goneReal)) { this.last = hours; this.lastReal = real; return this.shown = target; }
    this.last = Math.max(this.last, hours); this.lastReal = Math.max(this.lastReal, real);
    const toward = (from: number, to: number, up: number, down: number): number => to > from ? Math.min(to, from + rained / up) : Math.max(to, from - down);
    // A little faster than the clock wets and dries by itself, so that this never lags behind it.
    return this.shown = { force: toward(before.force, target.force, .1, rained / .1), amount: toward(before.amount, target.amount, .25, rained / .25),
      wet: toward(before.wet, target.wet, WETTING_HOURS * .8, passed / (DRYING_HOURS * .8)), pools: toward(before.pools, target.pools, FILLING_HOURS * .8, passed / (DRAINING_HOURS * .8)) };
  }
}
