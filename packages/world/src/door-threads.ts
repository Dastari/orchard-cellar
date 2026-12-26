import { table, t } from 'spacetimedb/server';
import { AUTHORITY_HZ, besideThread, FIXED_UNITS_PER_PIXEL, THREAD_SECONDS, threadedAreas, mayBeThere, type AreaThread, type Welcome, type ContentRegistry, type PrivateAreaDefinition } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** A thread in a door frame: who has found it, and who is behind it. The rule stands at `thread` in the content of a private area. */
export const door_thread = table({ name: 'door_thread' }, {
  identity: t.identity().primaryKey(), area: t.string(), /** Since when they stand low and still beside it; 0 while they do not. */ sinceTick: t.u64(), /** They have found it. */ seen: t.bool(), x: t.i32(), y: t.i32(),
});
type Identity = Context['sender'];
interface Walker { readonly identity: Identity; readonly spaceId: number; readonly low: boolean; readonly moving: boolean }

interface Point { readonly x: number; readonly y: number }

/** Intersect the footstep with the short line between the pins, in either direction. */
function crosses([left, top, right, bottom]: AreaThread, from: Point, to: Point): boolean {
  const vertical = left === right, line = (vertical ? left : top) * FIXED_UNITS_PER_PIXEL;
  const start = vertical ? from.x : from.y, end = vertical ? to.x : to.y;
  if ((start < line) === (end < line)) return false;
  const fraction = (line - start) / (end - start);
  const along = (vertical ? from.y + fraction * (to.y - from.y) : from.x + fraction * (to.x - from.x)) / FIXED_UNITS_PER_PIXEL;
  const a = vertical ? top : left, b = vertical ? bottom : right;
  return along >= Math.min(a, b) && along <= Math.max(a, b);
}

/** A room can extend past its door frame. Only crossing the thread itself rings it. */
export function stepThread(ctx: Context, registry: ContentRegistry, tick: bigint, one: Walker, feet: Point, hour: number, welcome: Welcome, excused: boolean): PrivateAreaDefinition | null {
  const threads = threadedAreas(registry, one.spaceId);
  if (!threads.length) return null;
  const before = ctx.db.door_thread.identity.find(one.identity);
  const beside = threads.find(({ thread }) => besideThread(thread, feet));
  const area = beside ?? threads.find(({ id }) => id === before?.area);
  if (area === undefined) return null;
  const known = before?.area === area.id ? before : null;
  const looks = beside !== undefined && one.low && !one.moving;
  const sinceTick = !looks ? 0n : known !== null && known.sinceTick !== 0n ? known.sinceTick : tick;
  const seen = known?.seen === true || (looks && tick >= sinceTick + BigInt(THREAD_SECONDS * AUTHORITY_HZ));
  const next = { identity: one.identity, area: area.id, sinceTick, seen, x: feet.x, y: feet.y };
  if (before === null) ctx.db.door_thread.insert(next);
  else if (known === null || known.sinceTick !== sinceTick || known.seen !== seen || known.x !== feet.x || known.y !== feet.y) ctx.db.door_thread.identity.update(next);
  if (known === null || excused || (seen && one.low) || mayBeThere(area, hour, welcome)) return null;
  return crosses(area.thread, known, feet) ? area : null;
}
/** Whoever leaves the house, or the game, has to find it again. */
export function forgetThreads(ctx: Context, registry: ContentRegistry, players: readonly Walker[]): void {
  for (const { identity } of [...ctx.db.door_thread.iter()]) {
    const one = players.find(player => player.identity.isEqual(identity));
    if (one === undefined || threadedAreas(registry, one.spaceId).length === 0) ctx.db.door_thread.identity.delete(identity);
  }
}
/** The middle of it, in the units of a position: there somebody goes to look. */
export function threadAt({ thread }: Pick<PrivateAreaDefinition, 'thread'>): { readonly x: number; readonly y: number } | null {
  return thread === undefined ? null : { x: Math.round((thread[0] + thread[2]) / 2 * FIXED_UNITS_PER_PIXEL), y: Math.round((thread[1] + thread[3]) / 2 * FIXED_UNITS_PER_PIXEL) };
}
