vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import { PLAYER_HITBOX_FOOT_OFFSET as FOOT, terrainPlaneCollisionBytesForElevationGrid, TILE_SIZE_FIXED as TILE, type CollisionMap } from '@orchard/sim';
import { hangRope, ropeSteps, takeRope, type RopeServices } from './climbing-rope.js';

type Row = Record<string, unknown>;
const SIZE = 40, middle = (x: number, y: number) => ({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 + FOOT });
/** A hill of so many steps in the middle: columns and rows 10 to 29. */
function hill(steps: number): CollisionMap {
  const elevations = Int16Array.from({ length: SIZE * SIZE }, (_, index) => { const x = index % SIZE, y = Math.floor(index / SIZE); return x >= 10 && x < 30 && y >= 10 && y < 30 ? steps : 0; });
  return { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), elevations, terrainTransitions: [], terrainMinimumElevation: 0, obstacles: [],
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, [], 'stone_1') };
}
const person = (name: string) => { const one = { name, isEqual: (other: unknown) => other === one }; return one; };
const hazel = person('hazel'), rowan = person('rowan');

function world(steps = 5) {
  const ropes: Row[] = [], places = new Map<object, Row>(), bags = new Map([[hazel, 3], [rowan, 0]]), state = { map: hill(steps), rank: 0, throws: 2, room: true, busy: false, ready: true };
  let next = 1n;
  const db = {
    world_clock: { id: { find: () => ({ authorityTick: 77n }) } }, player_position: { identity: { find: (who: object) => places.get(who) ?? null } },
    climbing_rope: {
      insert: (row: Row) => { const kept = { ...row, id: next++ }; ropes.push(kept); return kept; },
      id: { find: (id: bigint) => ropes.find(row => row.id === id) ?? null, delete: (id: bigint) => { ropes.splice(ropes.findIndex(row => row.id === id), 1); } },
      by_owner: { filter: (who: object) => ropes.filter(({ owner }) => owner === who) },
      by_place: { filter: ([space, x, y]: number[]) => ropes.filter(row => row.spaceId === space && row.tileX === x && row.tileY === y) },
    },
  };
  let who = hazel; const add = (by: number) => { bags.set(who, bags.get(who)! + by); };
  const services: RopeServices = {
    requireReady: () => { if (!state.ready) throw new Error('combat_recovery'); }, busyHands: () => state.busy, collision: () => state.map, climberRank: () => state.rank, throwSteps: () => state.throws,
    take: () => { if (bags.get(who) === 0) throw new Error('build_item_missing'); add(-1); }, give: () => { if (state.room) add(1); return state.room; }, keep: () => add(1),
  };
  const as = (one: typeof hazel, x: number, y: number, facing: string, spaceId = 0) => { who = one; places.set(one, { identity: one, ...middle(x, y), facing, spaceId }); return { sender: one, db } as never; };
  return { ropes, bags, state, services, db: db as never, as };
}

describe('hanging and taking a rope', () => {
  it('takes one from the bag and hangs it where the player looks', () => {
    const w = world(); hangRope(w.as(hazel, 20, 29, 'down'), w.services);
    expect(w.ropes).toEqual([{ id: 1n, owner: hazel, spaceId: 0, chunkX: 1, chunkY: 1, tileX: 20, tileY: 29, direction: 'up', steps: 5, hungTick: 77n }]);
    expect(w.bags.get(hazel)).toBe(2);
  });
  it('lets everybody up at its foot, and nobody beside it', () => {
    const w = world(); hangRope(w.as(hazel, 20, 29, 'down'), w.services);
    expect(ropeSteps(w.db, 0, middle(20, 30), 'up')).toBe(5);
    expect([ropeSteps(w.db, 0, middle(21, 30), 'up'), ropeSteps(w.db, 0, middle(20, 30), 'left'), ropeSteps(w.db, 4, middle(20, 30), 'up')]).toEqual([0, 0, 0]);
  });
  it('is thrown as high as the arm is trained and no higher', () => {
    const low = world(3); expect(() => hangRope(low.as(hazel, 20, 30, 'up'), low.services)).toThrow('rope_no_wall');
    low.state.throws = 3; hangRope(low.as(hazel, 20, 30, 'up'), low.services); expect(low.ropes).toMatchObject([{ tileX: 20, tileY: 29, steps: 3 }]);
    const high = world(9); high.state.throws = 20; expect(() => hangRope(high.as(hazel, 20, 30, 'up'), high.services)).toThrow('rope_no_wall');
    expect([high.ropes, high.bags.get(hazel)]).toEqual([[], 3]);
  });
  it('hangs one for each player and two for whoever can climb; the oldest comes back', () => {
    const w = world(); for (const x of [15, 18]) hangRope(w.as(hazel, x, 29, 'down'), w.services);
    expect([w.ropes.map(({ tileX }) => tileX), w.bags.get(hazel)]).toEqual([[18], 2]);
    w.state.rank = 1; for (const x of [21, 24]) hangRope(w.as(hazel, x, 29, 'down'), w.services);
    expect([w.ropes.map(({ tileX }) => tileX), w.bags.get(hazel)]).toEqual([[21, 24], 1]);
    // Whoever forgets the skill keeps one.
    w.state.rank = 0; hangRope(w.as(hazel, 27, 29, 'down'), w.services);
    expect([w.ropes.map(({ tileX }) => tileX), w.bags.get(hazel)]).toEqual([[27], 2]);
  });
  it('does not hang twice in one place, without a rope, or where somebody may not', () => {
    const w = world(); hangRope(w.as(hazel, 20, 29, 'down'), w.services); w.bags.set(rowan, 1);
    expect(() => hangRope(w.as(rowan, 20, 29, 'down'), w.services)).toThrow('rope_hangs_here'); expect(w.bags.get(rowan)).toBe(1);
    w.bags.set(rowan, 0); expect(() => hangRope(w.as(rowan, 22, 29, 'down'), w.services)).toThrow('build_item_missing');
    expect(() => hangRope(w.as(hazel, 22, 29, 'down', 6), w.services)).toThrow('rope_outdoors_only');
    w.state.busy = true; expect(() => hangRope(w.as(hazel, 22, 29, 'down'), w.services)).toThrow('hands_occupied');
    w.state.ready = false; expect(() => hangRope(w.as(hazel, 22, 29, 'down'), w.services)).toThrow('combat_recovery');
    expect(w.ropes).toHaveLength(1);
  });
  it('gives it back to its owner alone, from either end, if there is room', () => {
    const w = world(); hangRope(w.as(hazel, 20, 29, 'down'), w.services);
    expect(() => takeRope(w.as(rowan, 20, 30, 'up'), w.services, 1n)).toThrow('rope_of_somebody_else');
    expect(() => takeRope(w.as(hazel, 20, 33, 'up'), w.services, 1n)).toThrow('out_of_range');
    w.state.room = false; expect(() => takeRope(w.as(hazel, 20, 30, 'up'), w.services, 1n)).toThrow('inventory_full'); expect(w.ropes).toHaveLength(1);
    w.state.room = true; takeRope(w.as(hazel, 20, 30, 'up'), w.services, 1n);
    expect([w.ropes, w.bags.get(hazel)]).toEqual([[], 3]);
    expect(() => takeRope(w.as(hazel, 20, 30, 'up'), w.services, 1n)).toThrow('rope_gone');
  });
});
