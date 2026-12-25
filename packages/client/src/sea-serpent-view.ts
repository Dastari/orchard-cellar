import type { SeaSight } from '@orchard/engine/sea-life';
import { HUNT_TICKS, huntWarning, ramTicks } from '@orchard/sim/sea-serpent';
import type { TravelPace } from '@orchard/sim/travel-pace';

export const SERPENT = 'sea_serpent';
/** What the client knows of a hunt: the row of the world. */
export interface HuntRow { readonly npcId: bigint; readonly boatId: bigint; readonly spaceId: number; readonly phase: string; readonly sinceTick: bigint; readonly fromX: number; readonly fromY: number; readonly toX: number; readonly toY: number; readonly maximumHealth: number }
interface Spot { readonly x: number; readonly y: number }
/** Map tiles between two coils, how many there are, and how long the way is that is remembered. */
const APART = 1.55, COILS = 4, TAIL = 1.3, KEPT = APART * COILS + TAIL + 1, STEP = .12;
const WAYS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'] as const;
const wayOf = (x: number, y: number): number => (Math.round(Math.atan2(y, x) / (Math.PI / 4)) + 8) % 8;
/** How far its head is out of the water: it comes up at the start and sinks at the end. */
const risen = (phase: string, age: number): number => phase === 'rise' ? Math.min(1, age / (HUNT_TICKS.rise * .7)) : phase === 'dive' ? Math.max(0, 1 - age / (HUNT_TICKS.dive * .8)) : phase === 'gone' ? 0 : 1;

/** The serpents on the screen. The coils lie along the way the head came, so the body follows it through every turn. */
export class SerpentView {
  private readonly ways = new Map<bigint, { path: Spot[]; way: number }>();

  /** Forgets those that have gone. */
  keep(alive: ReadonlySet<bigint>): void { for (const id of this.ways.keys()) if (!alive.has(id)) this.ways.delete(id); }

  /** `head` in map tiles, `tick` of the world and `seconds` for whatever only moves for the eye. */
  sights(row: HuntRow, head: Spot, tick: number, seconds: number): readonly SeaSight[] {
    let known = this.ways.get(row.npcId);
    if (known === undefined) this.ways.set(row.npcId, known = { path: [{ x: head.x, y: head.y }, { x: head.x + KEPT, y: head.y + .4 }], way: 4 });
    const last = known.path[0]!, moved = Math.hypot(head.x - last.x, head.y - last.y);
    // After a leap of the picture (a reload, a long wait) the body begins anew behind the head.
    if (moved > 8) known.path = [{ ...head }, { x: head.x + KEPT, y: head.y + .4 }];
    else if (moved > STEP) { known.path.unshift({ ...head }); known.way = wayOf(head.x - last.x, head.y - last.y); }
    const aims = row.phase === 'warn' || row.phase === 'ram' ? wayOf(row.toX - row.fromX, row.toY - row.fromY) : known.way, up = risen(row.phase, tick - Number(row.sinceTick)), alpha = Math.min(1, up * 1.6);
    if (up <= 0) return [];
    const mood = row.phase === 'warn' ? 'rear' : row.phase === 'ram' ? 'ram' : row.phase === 'dazed' ? 'dazed' : 'swim', name = WAYS[aims]!, still = mood === 'rear' || mood === 'dazed';
    const sights: SeaSight[] = [{ asset: 'sea_serpent_head', group: `${mood}_${name}`, frame: Math.floor(seconds * (mood === 'ram' ? 10 : 6)), x: head.x, y: head.y, up: 0, alpha }];
    let gone = 0, next = APART, one = 0, from: Spot = head;
    for (let at = 0; at < known.path.length; at += 1) {
      const to = known.path[at]!, long = Math.hypot(to.x - from.x, to.y - from.y);
      while (long > 0 && gone + long >= next && one <= COILS) {
        const part = (next - gone) / long, x = from.x + (to.x - from.x) * part, y = from.y + (to.y - from.y) * part, way = wayOf(from.x - to.x, from.y - to.y);
        if (one === COILS) sights.push({ asset: 'sea_serpent_tail', group: `tip_${WAYS[way]!}`, frame: Math.floor(seconds * 5), x, y, up: 0, alpha });
        else {
          // The waves run from the head to the tail; a serpent that lies still only breathes.
          const wave = .5 + .5 * Math.sin(seconds * (still ? 1.6 : 5) - one * 1.45), high = Math.min(1, (still ? .35 + wave * .25 : wave) * (1 - one * .12)) * up, axis = way % 4;
          sights.push({ asset: 'sea_serpent_coil', group: `arch_${WAYS[axis]!}`, frame: Math.round(high * 5), x, y, up: 0, alpha });
        }
        one += 1; next += one === COILS ? TAIL : APART;
      }
      gone += long; from = to;
      if (one > COILS) { known.path.length = Math.min(known.path.length, at + 2); break; }
    }
    return sights;
  }
}

/** The line of a ram, in the form in which every enemy shows where it will strike; null while there is none. */
export function ramLine({ phase, sinceTick, fromX, fromY, toX, toY }: HuntRow, pace: Pick<TravelPace, 'sailing'>): { readonly sequence: bigint; readonly pattern: 'charge'; readonly originX: number; readonly originY: number; readonly targetX: number; readonly targetY: number; readonly startedTick: bigint; readonly tellTicks: number; readonly activeTicks: number; readonly recoveryTicks: number } | null {
  if (phase !== 'warn' && phase !== 'ram') return null;
  const tellTicks = huntWarning(pace), startedTick = phase === 'warn' ? sinceTick : sinceTick - BigInt(tellTicks);
  return { sequence: startedTick, pattern: 'charge', originX: fromX, originY: fromY, targetX: toX, targetY: toY, startedTick, tellTicks, activeTicks: ramTicks(pace), recoveryTicks: 0 };
}
/** What the crew calls out as the hunt turns; `mine` is the ship under one's feet. */
export class SerpentCalls {
  private phase = 'gone'; private missed = 0;
  tell(row: (HuntRow & { readonly missed: number; readonly struck: boolean }) | null, name: string): string | null {
    const before = this.phase, phase = row?.phase ?? 'gone', missed = row?.missed ?? 0, more = missed > this.missed;
    this.phase = phase; this.missed = missed;
    if (phase === before) return null;
    if (phase === 'rise') return `${name}! It circles the ship`;
    if (phase === 'warn') return missed === 0 ? 'It is going to ram. Steer out of its line' : null;
    if (phase === 'dazed' && more) return missed === 1 ? 'Missed! It lies dazed: now is the time to shoot' : null;
    return phase === 'dive' && before !== 'gone' ? before === 'dazed' ? 'It has had enough. Something floats where it was' : 'It dives and is gone' : null;
  }
}
