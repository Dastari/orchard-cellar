import { table, t } from 'spacetimedb/server';
import { FIXED_UNITS_PER_PIXEL, PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import { registryAt } from './private-places.js';
import { unknownRoomAt } from '@orchard/sim/room-dark';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import type { WorldReducerContext as Context } from './index.js';

/** The rooms a character has been in, for places whose plan is `dark` (wiki: Roadmap/Dark Rooms) or where one sees
 * only what the eye reaches (wiki: Decisions/World-D6). One row for each such place. */
export const player_rooms_seen = table(
  { name: 'player_rooms_seen', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), spaceId: t.u16(), rooms: t.array(t.string()) },
);
export const ownRoomsSeenRow = t.object('OwnRoomsSeenRecord', { spaceId: t.u16(), rooms: t.array(t.string()) });

type Place = { readonly spaceId: number; readonly x: number; readonly y: number };
const tile = (at: number): number => Math.floor(at / TILE_SIZE_FIXED);
const footY = (at: number): number => at - PLAYER_HITBOX_FOOT_OFFSET - 1;

/** Somebody took a step or arrived in a space. Rooms are looked up only when they changed spaces or stepped onto another tile, and rows only in such a place. */
export function rememberRoom(ctx: Context, registry: ContentRegistry, identity: Context['sender'], from: Place, to: Place | Omit<Place, 'spaceId'>): void {
  const spaceId = 'spaceId' in to ? to.spaceId : from.spaceId;
  if (spaceId === from.spaceId && tile(from.x) === tile(to.x) && tile(footY(from.y)) === tile(footY(to.y))) return;
  const place = roomPlanForSpace(registryAt(ctx, registry, spaceId), spaceId), plan = place?.plan;
  if (plan === undefined || plan.dark !== true && place?.sight !== 'full') return;
  const id = JSON.stringify([identity.toHexString(), spaceId]), row = ctx.db.player_rooms_seen.id.find(id);
  const room = unknownRoomAt(plan, new Set(row?.rooms), to.x / FIXED_UNITS_PER_PIXEL, footY(to.y) / FIXED_UNITS_PER_PIXEL);
  if (room === null) return;
  // Rooms that the place no longer has are forgotten here.
  const next = { id, identity, spaceId, rooms: [...(row?.rooms ?? []).filter(known => plan.rooms.some(({ id: here }) => here === known)), room] };
  if (row === null) ctx.db.player_rooms_seen.insert(next); else ctx.db.player_rooms_seen.id.update(next);
}

export const ownRoomsSeenRows = (ctx: Pick<Context, 'db' | 'sender'>): { spaceId: number; rooms: string[] }[] =>
  [...ctx.db.player_rooms_seen.by_identity.filter(ctx.sender)].map(({ spaceId, rooms }) => ({ spaceId, rooms }));
