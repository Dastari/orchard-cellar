import { table, t } from 'spacetimedb/server';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import { newRoomAt } from '@orchard/sim/room-dark';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import type { WorldReducerContext as Context } from './index.js';

/** The rooms a character has been in, for places whose plan is `dark` (wiki: Roadmap/Dark Rooms). One row for each such place. */
export const player_rooms_seen = table(
  { name: 'player_rooms_seen', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), spaceId: t.u16(), rooms: t.array(t.string()) },
);
export const ownRoomsSeenRow = t.object('OwnRoomsSeenRecord', { spaceId: t.u16(), rooms: t.array(t.string()) });

type Place = { readonly spaceId: number; readonly x: number; readonly y: number };
const tile = (at: number): number => Math.floor(at / TILE_SIZE_FIXED);

/** Somebody took a step. Rooms are looked up only when it led to another tile, and rows only in a dark place. */
export function rememberRoom(ctx: Context, registry: ContentRegistry, identity: Context['sender'], from: Place, to: Omit<Place, 'spaceId'>): void {
  if (tile(from.x) === tile(to.x) && tile(from.y) === tile(to.y)) return;
  const plan = roomPlanForSpace(registry, from.spaceId)?.plan;
  if (plan?.dark !== true) return;
  const id = JSON.stringify([identity.toHexString(), from.spaceId]), row = ctx.db.player_rooms_seen.id.find(id);
  const room = newRoomAt(plan, new Set(row?.rooms), to.x / FIXED_UNITS_PER_PIXEL, to.y / FIXED_UNITS_PER_PIXEL);
  if (room === null) return;
  // Rooms that the place no longer has are forgotten here.
  const next = { id, identity, spaceId: from.spaceId, rooms: [...(row?.rooms ?? []).filter(known => plan.rooms.some(({ id: here }) => here === known)), room] };
  if (row === null) ctx.db.player_rooms_seen.insert(next); else ctx.db.player_rooms_seen.id.update(next);
}

export const ownRoomsSeenRows = (ctx: Pick<Context, 'db' | 'sender'>): { spaceId: number; rooms: string[] }[] =>
  [...ctx.db.player_rooms_seen.by_identity.filter(ctx.sender)].map(({ spaceId, rooms }) => ({ spaceId, rooms }));
