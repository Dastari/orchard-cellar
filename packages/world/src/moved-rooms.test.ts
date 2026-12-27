import { bootstrapContentRegistry, positionCollides, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { describe, expect, it } from 'vitest';
import { MOVED_ROOMS, moveIntoHouses } from './moved-rooms.js';
import { chunkAt } from './world-rules.js';

type Row = Record<string, unknown>;
const registry = bootstrapContentRegistry(), house = registry.spaces.get('space:country_house')!;
/** A table with one key, as far as the move asks for it. */
const table = (key: string, rows: Row[]) => ({
  rows, iter: () => rows.values(), by_space: { filter: (spaceId: number) => rows.filter(row => row.spaceId === spaceId).values() },
  [key]: { delete: (value: unknown) => { const at = rows.findIndex(row => row[key] === value); if (at >= 0) rows.splice(at, 1); return at >= 0; }, update: (next: Row) => { rows[rows.findIndex(row => row[key] === next[key])] = next; return next; } },
});
const at = (tileX: number, tileY: number) => ({ x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });
const world = () => ({
  space_portal: table('id', [{ id: 1, fromSpace: 0, toSpace: house.spaceId }, { id: 2, fromSpace: 65_500, toSpace: 65_501 }, { id: 3, fromSpace: 65_501, toSpace: 65_500 }, { id: 4, fromSpace: 0, toSpace: 65_520 }]),
  player_position: table('identity', [{ identity: 'reads', spaceId: 65_502, ...at(10, 15) }, { identity: 'away', spaceId: 0, ...at(10, 15) }]), player_seat: table('identity', [{ identity: 'reads' }, { identity: 'away' }]),
  world_npc: table('id', [{ id: 7n, spaceId: 65_503, ...at(7, 11), homeX: at(7, 11).x, homeY: at(7, 11).y }]), world_item: table('id', [{ id: 9n, spaceId: 65_500, ...at(11, 15) }]),
});
const run = (db: ReturnType<typeof world>, known: Pick<ContentRegistry, 'spaces'> = registry) => moveIntoHouses({ db } as never, known, row => { db.world_npc.rows[db.world_npc.rows.findIndex(({ id }) => id === row.id)] = row as never; });

describe('rooms that have become part of a house', () => {
  it('are left for the same spot of the house, together with what lies in them, and lose their doors', () => {
    const db = world(); run(db);
    expect(db.space_portal.rows.map(({ id }) => id)).toEqual([1, 4]);
    const reader = db.player_position.rows[0]!; expect(reader).toEqual({ identity: 'reads', spaceId: house.spaceId, ...at(6, 19), chunkX: chunkAt(at(6, 19).x), chunkY: chunkAt(at(6, 19).y) });
    expect(db.player_position.rows[1]).toMatchObject({ spaceId: 0, ...at(10, 15) }); expect(db.player_seat.rows).toEqual([{ identity: 'away' }]);
    expect(db.world_npc.rows[0]).toMatchObject({ spaceId: house.spaceId, ...at(33, 31), homeX: at(33, 31).x, homeY: at(33, 31).y }); expect(db.world_item.rows[0]).toMatchObject({ spaceId: house.spaceId, ...at(26, 33) });
    const once = structuredClone(db.player_position.rows); run(db); expect(db.player_position.rows).toEqual(once);
  });
  it('stay as they are until the content knows the house', () => {
    const db = world(), before = structuredClone(db.player_position.rows); run(db, { spaces: new Map([...registry.spaces].filter(([id]) => id !== house.id)) } as never);
    expect(db.space_portal.rows).toHaveLength(4); expect(db.player_position.rows).toEqual(before);
  });
  it('keep their numbers to themselves, and somebody who came in by an old door stands on free floor', () => {
    const numbers = new Set([...registry.spaces.values()].map(({ spaceId }) => spaceId)), ground = roomPlanCollisionForSpace(registry, house.spaceId)!;
    const arrivals: Readonly<Record<number, readonly [number, number]>> = { 65_500: [11, 15], 65_501: [18, 12], 65_502: [10, 15], 65_503: [7, 11], 65_504: [8, 11], 65_505: [11, 15] };
    for (const [room, { x, y }] of MOVED_ROOMS) {
      expect(numbers.has(room), String(room)).toBe(false);
      const [tileX, tileY] = arrivals[room]!, old = at(tileX, tileY); expect(positionCollides({ x: old.x + x * 16, y: old.y + y * 16 }, ground), String(room)).toBe(false);
    }
  });
});
