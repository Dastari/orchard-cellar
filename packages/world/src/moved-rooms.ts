import { FIXED_UNITS_PER_PIXEL, type ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { chunkAt } from './world-rules.js';

/** Where a room went that has become part of a house: how far its old corner lies from the corner of the house, in pixels. The numbers of old rooms are not used again. */
interface Moved { readonly house: `space:${string}`; readonly x: number; readonly y: number }
type Person = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
const COUNTRY_HOUSE = 'space:country_house';
export const MOVED_ROOMS: ReadonlyMap<number, Moved> = new Map([
  [65_500, { house: COUNTRY_HOUSE, x: 240, y: 288 }],
  [65_501, { house: COUNTRY_HOUSE, x: 16, y: 288 }],
  [65_502, { house: COUNTRY_HOUSE, x: -64, y: 64 }],
  [65_503, { house: COUNTRY_HOUSE, x: 416, y: 320 }],
  [65_504, { house: COUNTRY_HOUSE, x: 544, y: 320 }],
  [65_505, { house: COUNTRY_HOUSE, x: 552, y: 128 }],
]);

/**
 * Moves whoever and whatever is still in a room that has become part of a house, to the same spot of the same room, and takes the doors between the old rooms
 * away. Runs with every connection and finds something to do only once; until the content knows the house, nothing happens.
 */
export function moveIntoHouses(ctx: Pick<Context, 'db'>, registry: Pick<ContentRegistry, 'spaces'>, /** The one writer of people, which keeps children whole. */ writePerson: (row: Person) => void): void {
  const old = [...ctx.db.space_portal.iter()].filter(({ fromSpace, toSpace }) => [fromSpace, toSpace].some(room => MOVED_ROOMS.has(room) && registry.spaces.has(MOVED_ROOMS.get(room)!.house)));
  if (old.length === 0) return;
  for (const { id } of old) ctx.db.space_portal.id.delete(id);
  for (const [room, { house, x, y }] of MOVED_ROOMS) {
    const spaceId = registry.spaces.get(house)?.spaceId; if (spaceId === undefined) continue;
    const there = <T extends { x: number; y: number }>(row: T) => { const at = { x: row.x + x * FIXED_UNITS_PER_PIXEL, y: row.y + y * FIXED_UNITS_PER_PIXEL }; return { ...row, ...at, spaceId, chunkX: chunkAt(at.x), chunkY: chunkAt(at.y) }; };
    for (const row of [...ctx.db.player_position.iter()]) if (row.spaceId === room) { ctx.db.player_seat.identity.delete(row.identity); ctx.db.player_position.identity.update(there(row)); }
    for (const row of [...ctx.db.world_npc.by_space.filter(room)]) writePerson({ ...there(row), homeX: row.homeX + x * FIXED_UNITS_PER_PIXEL, homeY: row.homeY + y * FIXED_UNITS_PER_PIXEL });
    for (const row of [...ctx.db.world_item.by_space.filter(room)]) ctx.db.world_item.id.update(there(row));
  }
}
