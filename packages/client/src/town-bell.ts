import type { ContentRegistry } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { TOPSIDE_SPACE_ID } from '@orchard/sim/spaces';
import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim/time';
import type { WorldSound } from '@orchard/engine/audio/recorded';
import { BELL_STROKES, bellPicture, BellRhythm, TOWN_BELL } from '@orchard/engine/town-bell';

/** One stroke of the large bell, as loud as it is on the green. The small bell of the buoys and the ferry is another. */
const STROKE: WorldSound = { action: 'detail', recording: 'town_bell', gain: .6 };
/** How far one hears it: from the green to the last houses of the town, and not to the farms. */
const REACH = 100;
/** Inside a house of the town it comes through the walls, from nowhere in particular. */
const INDOORS = .3;
/** A stroke that is later than this is not made up for: a tab that slept, or somebody who only just came. */
const LATE = AUTHORITY_HZ / 2;

/** Is this a house of Willowharbour, in which one hears the bell? */
export function hearsTownBell(registry: Pick<ContentRegistry, 'spaces'>, spaceId: number): boolean {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId) return space.id.startsWith('space:willow_');
  return false;
}

/** The one bell: what one hears and what one sees go by the same time. */
const rhythm = new BellRhythm();
export const townBellPicture = (nowMs: number, calendarTick: bigint): number | null =>
  bellPicture(rhythm.at(nowMs, Number(calendarTick % BigInt(AUTHORITY_TICKS_PER_DAY))));

/** The strokes of the town bell, each at its own time of the day and once. */
export class TownBell {
  private last: number | null = null;
  constructor(private readonly time = rhythm) {}

  /** `day` is the part of the day that is over; the listener stands at `x` and `y`, in tiles. */
  hear(nowMs: number, day: number, spaceId: number, x: number, y: number, registry?: Pick<ContentRegistry, 'spaces'>): WorldSound | null {
    const now = this.time.at(nowMs, Math.round(day * AUTHORITY_TICKS_PER_DAY)), before = this.last;
    this.last = now;
    if (before === null || !BELL_STROKES.some(stroke => stroke > before && stroke <= now && now - stroke <= LATE)) return null;
    if (spaceId !== TOPSIDE_SPACE_ID) return registry !== undefined && hearsTownBell(registry, spaceId) ? { ...STROKE, gain: INDOORS, occluded: true } : null;
    const away = { x: TOWN_BELL.tileX + .5 - x, y: TOWN_BELL.tileY + .5 - y };
    return Math.hypot(away.x, away.y) < REACH ? { ...STROKE, ...away, reach: REACH } : null;
  }
}
