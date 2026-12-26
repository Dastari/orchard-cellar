import { table, t } from 'spacetimedb/server';
import { AUTHORITY_HZ, besideThread, FIXED_UNITS_PER_PIXEL, THREAD_SECONDS, threadedAreas, type ContentRegistry, type PrivateAreaDefinition } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** A thread in a door frame: who has found it, and who is behind it. The rule stands at `thread` in the content of a private area. */
export const door_thread = table({ name: 'door_thread' }, {
  identity: t.identity().primaryKey(), area: t.string(), /** Since when they stand low and still beside it; 0 while they do not. */ sinceTick: t.u64(), /** They have found it. */ seen: t.bool(), inside: t.bool(),
});
type Identity = Context['sender'];
interface Walker { readonly identity: Identity; readonly spaceId: number; readonly low: boolean; readonly moving: boolean }

/**
 * One look at one player. `closed` are the areas in which they should not be now, so nobody who may be there pulls anything. It returns the area whose thread they
 * have just pulled. `excused`: they did not walk in, they came back into the game there, or it closed around them.
 */
export function stepThread(ctx: Context, registry: ContentRegistry, tick: bigint, one: Walker, feet: { readonly x: number; readonly y: number }, closed: readonly PrivateAreaDefinition[], excused: boolean): PrivateAreaDefinition | null {
  const before = ctx.db.door_thread.identity.find(one.identity), threads = threadedAreas(registry, one.spaceId);
  const within = threads.find(({ id }) => closed.some(area => area.id === id)), beside = within ?? threads.find(({ thread }) => besideThread(thread, feet));
  const area = beside ?? threads.find(({ id }) => id === before?.area);
  if (area === undefined) return null;
  const known = before?.area === area.id ? before : null, looks = within === undefined && beside !== undefined && one.low && !one.moving;
  const sinceTick = !looks ? 0n : known !== null && known.sinceTick !== 0n ? known.sinceTick : tick;
  const seen = known?.seen === true || (looks && tick >= sinceTick + BigInt(THREAD_SECONDS * AUTHORITY_HZ)), next = { identity: one.identity, area: area.id, sinceTick, seen, inside: within !== undefined };
  if (before === null) ctx.db.door_thread.insert(next);
  else if (before.area !== next.area || before.sinceTick !== sinceTick || before.seen !== seen || before.inside !== next.inside) ctx.db.door_thread.identity.update(next);
  return next.inside && known?.inside !== true && !excused && !(seen && one.low) ? area : null;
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
