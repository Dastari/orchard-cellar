import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';

/** The bell on the green of Willowharbour. It rings by the calendar of the world alone, so everybody hears and sees the same stroke. */
export const TOWN_BELL = { asset: 'prop_willow_bell', tileX: 176, tileY: 385 } as const;

/** When it rings, how often it strikes, and the seconds from one stroke to the next. Each hour has a way of its own. */
export const BELL_HOURS = [
  { hour: 7, strokes: 3, every: 1.8 },
  { hour: 12, strokes: 6, every: 2.2 },
  { hour: 18, strokes: 3, every: 3.4 },
  { hour: 21, strokes: 1, every: 1.8 },
] as const;

const SWING = 'ring', PICTURES = 8, TICKS_PER_PICTURE = AUTHORITY_HZ / 5;
/** The clapper strikes in the third picture of a swing, when the bell is out as far as it goes. */
const STRIKES_AT = 2 * TICKS_PER_PICTURE;

/** The ticks of the day at which the bell strikes, from six in the morning on. */
export const BELL_STROKES: readonly number[] = BELL_HOURS.flatMap(({ hour, strokes, every }) =>
  Array.from({ length: strokes }, (_, stroke) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY + stroke * every * AUTHORITY_HZ)));

/** The picture of the bell in its swing at this tick of the calendar, or null while it hangs still. */
export function bellSwing(assetName: string, calendarTick: bigint): { readonly name: typeof SWING; readonly frameIndex: number } | null {
  if (assetName !== TOWN_BELL.asset) return null;
  const tick = Number(calendarTick % BigInt(AUTHORITY_TICKS_PER_DAY));
  for (const stroke of BELL_STROKES) {
    const since = tick - stroke + STRIKES_AT;
    if (since >= 0 && since < PICTURES * TICKS_PER_PICTURE) return { name: SWING, frameIndex: Math.floor(since / TICKS_PER_PICTURE) };
  }
  return null;
}
