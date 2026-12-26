import { TOWN_ALARM, type ContentRegistry } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { TOPSIDE_SPACE_ID } from '@orchard/sim/spaces';
import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim/time';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { ALARM_SECONDS, ALARM_STROKES, ALARM_SWING, alarmPicture, BELL_STROKES, bellPicture, BellRhythm, TOWN_BELL } from '@orchard/engine/town-bell';

/** One stroke of the large bell, as loud as it is on the green. The small bell of the buoys and the ferry is another. */
const STROKE = { action: 'detail', recording: 'town_bell', gain: .6 } as const satisfies WorldSound;
/** How far one hears it: from the green to the last houses of the town, and not to the farms. */
const REACH = 100;
/** Inside a house of the town it comes through the walls, half as loud and from nowhere in particular. */
const INDOORS = .5;
/** A stroke that is later than this is not made up for: a tab that slept, or somebody who only just came. */
const LATE = AUTHORITY_HZ / 2;

/** Is this a house of Willowharbour, or a room of its castle, in which one hears the bell? */
export function hearsTownBell(registry: Pick<ContentRegistry, 'spaces'>, spaceId: number): boolean {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId) return /^space:(?:willow|castle)_/u.test(space.id);
  return false;
}

/** Where somebody stands who may hear it, in tiles. */
export interface Listener { readonly spaceId: number; readonly x: number; readonly y: number; readonly registry: Pick<ContentRegistry, 'spaces'> | undefined }
/** How a stroke reaches them, or null where the bell is not heard. */
function reaching(stroke: WorldSound & { readonly gain: number }, { spaceId, x, y, registry }: Listener): WorldSound | null {
  if (spaceId !== TOPSIDE_SPACE_ID) return registry !== undefined && hearsTownBell(registry, spaceId) ? { ...stroke, gain: stroke.gain * INDOORS, occluded: true } : null;
  const away = { x: TOWN_BELL.tileX + .5 - x, y: TOWN_BELL.tileY + .5 - y };
  return Math.hypot(away.x, away.y) < REACH ? { ...stroke, ...away, reach: REACH } : null;
}

interface Spoken { readonly id: bigint; readonly kind: string; readonly body: string; readonly createdTick: bigint }
/** The alarm the watch rings. The world says once that it begins, and from there on it keeps an even time of its own. */
export class TownAlarm {
  private known: bigint | null = null;
  private firstMs = Number.NEGATIVE_INFINITY;

  /** Looks for an alarm in what is spoken. Returns its words when one begins that this listener hears. */
  watch(spoken: Iterable<Spoken>, tick: bigint, nowMs: number, listener: Listener): string | null {
    for (const line of spoken) {
      if (line.kind !== TOWN_ALARM.speech || line.id === this.known) continue;
      this.known = line.id;
      const since = Math.max(0, Number(tick - line.createdTick) / AUTHORITY_HZ);
      // Whoever comes while it rings hears what is left of it, and whoever comes later hears nothing.
      if (since >= ALARM_SWING + ALARM_SECONDS) return null;
      this.firstMs = nowMs + (ALARM_SWING - since) * 1000;
      return reaching(STROKE, listener) === null ? null : line.body;
    }
    return null;
  }

  /** Seconds from its first stroke, less than nothing while the bell is being pulled, and null when it does not ring. */
  at(nowMs: number): number | null {
    const seconds = (nowMs - this.firstMs) / 1000;
    return seconds >= -ALARM_SWING && seconds < ALARM_SECONDS ? seconds : null;
  }
}

/** The one bell: what one hears and what one sees go by the same time. */
const rhythm = new BellRhythm();
export const townAlarm = new TownAlarm();
export const townBellPicture = (nowMs: number, calendarTick: bigint): number | null => {
  const alarm = townAlarm.at(nowMs);
  return alarm === null ? bellPicture(rhythm.at(nowMs, Number(calendarTick % BigInt(AUTHORITY_TICKS_PER_DAY)))) : alarmPicture(alarm);
};

/** A stroke of the alarm is ordered this many seconds ahead. So it comes in time even where a picture takes long. One that is later still is left out. */
const AHEAD = .3, BEHIND = .1;

/** The strokes of the town bell, each at its own time and once. */
export class TownBell {
  private last: number | null = null;
  private struck = Number.NEGATIVE_INFINITY;
  constructor(private readonly time = rhythm, private readonly alarm = townAlarm) {}

  /** `day` is the part of the day that is over; the listener stands at `x` and `y`, in tiles. */
  hear(nowMs: number, day: number, spaceId: number, x: number, y: number, registry?: Pick<ContentRegistry, 'spaces'>): WorldSound | null {
    const now = this.time.at(nowMs, Math.round(day * AUTHORITY_TICKS_PER_DAY)), before = this.last, listener = { spaceId, x, y, registry }, alarm = this.alarm.at(nowMs);
    this.last = now;
    // It is one bell: while it calls the town it does not tell the hour.
    if (alarm !== null) return this.call(alarm, listener);
    this.struck = Number.NEGATIVE_INFINITY;
    if (before === null || !BELL_STROKES.some(stroke => stroke > before && stroke <= now && now - stroke <= LATE)) return null;
    return reaching(STROKE, listener);
  }

  private call(alarm: number, listener: Listener): WorldSound | null {
    const next = ALARM_STROKES.find(({ at }) => at > this.struck && at <= alarm + AHEAD && alarm - at <= BEHIND);
    if (next === undefined) return null;
    this.struck = next.at;
    return reaching({ action: 'detail', recording: next.recording, take: next.take, gain: STROKE.gain * next.gain, delay: Math.max(0, next.at - alarm) }, listener);
  }
}
