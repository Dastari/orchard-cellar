import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';

/** The bell on the green of Willowharbour. The calendar of the world alone says when it rings, so everybody hears and sees the same. */
export const TOWN_BELL = { asset: 'prop_willow_bell', tileX: 176, tileY: 385, ringing: 'ring' } as const;

/** When it rings, how often it strikes, and the seconds from one stroke to the next. Each hour has a way of its own. */
export const BELL_HOURS = [
  { hour: 7, strokes: 3, every: 1.8 },
  { hour: 12, strokes: 6, every: 2.2 },
  { hour: 18, strokes: 3, every: 3.4 },
  { hour: 21, strokes: 1, every: 1.8 },
] as const;

const PICTURES = 8, TICKS_PER_PICTURE = AUTHORITY_HZ / 5;
/** The clapper strikes in the third picture of a swing, when the bell is out as far as it goes. */
const STRIKES_AT = 2 * TICKS_PER_PICTURE;

const PEALS = BELL_HOURS.map(({ hour, strokes, every }) =>
  Array.from({ length: strokes }, (_, stroke) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY + stroke * every * AUTHORITY_HZ)));
/** The ticks of the day at which the bell strikes, from six in the morning on. */
export const BELL_STROKES: readonly number[] = PEALS.flat();

/** The picture of the bell in its swing at this tick of the day, or null while it hangs still. */
export function bellPicture(tick: number): number | null {
  for (const stroke of BELL_STROKES) {
    const since = tick - stroke + STRIKES_AT;
    if (since >= 0 && since < PICTURES * TICKS_PER_PICTURE) return Math.floor(since / TICKS_PER_PICTURE);
  }
  return null;
}

/** The calendar has leapt when it is so far ahead: three seconds. */
const LEAP = 3 * AUTHORITY_HZ;

/**
 * The time by which the bell rings. The calendar comes from the world, and a busy world counts unevenly: a bell that followed
 * it would stumble. So the calendar only says when the bell begins, and from there on it keeps its own even time.
 */
export class BellRhythm {
  private since: { readonly peal: number; readonly tick: number; readonly nowMs: number } | null = null;

  /** The tick of the day for the bell, from the one of the calendar. */
  at(nowMs: number, calendar: number): number {
    const peal = PEALS.findIndex(strokes => calendar >= strokes[0]! - STRIKES_AT && calendar < strokes.at(-1)! + 2 * PICTURES * TICKS_PER_PICTURE);
    if (peal < 0) { this.since = null; return calendar; }
    if (this.since?.peal === peal) {
      const own = this.since.tick + (nowMs - this.since.nowMs) / 1000 * AUTHORITY_HZ;
      if (own >= this.since.tick && calendar - own < LEAP) return own;
    }
    this.since = { peal, tick: calendar, nowMs };
    return calendar;
  }
}
