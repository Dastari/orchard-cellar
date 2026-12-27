import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { positionCollides } from './movement.js';
import { newRoomAt, roomsBehindDoors } from './room-dark.js';
import { roomPlanProblems } from './room-plan.js';
import { roomPlanCollisionForSpace, roomPlanRescueTile } from './room-plan-space.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';

const ROOMS = ['entrance', 'great_hall', 'dining', 'music', 'library', 'winter_garden'];

const collides = (map: CollisionMap, x: number, y: number): boolean =>
  positionCollides({ x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL }, map);

function walk(map: CollisionMap, startX: number, startY: number) {
  const size = map.width * 16;
  const seen = new Uint8Array(size * size);
  const queue = [startY * size + startX];
  seen[queue[0]!] = 1;
  let outside = false;
  while (queue.length > 0) {
    const at = queue.pop()!;
    const x = at % size;
    const y = Math.floor(at / size);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const X = x + dx;
      const Y = y + dy;
      if (X < 8 || Y < 8 || X >= size - 8 || Y >= size - 8) {
        outside = true;
        continue;
      }
      if (seen[Y * size + X] === 1 || collides(map, X, Y)) continue;
      seen[Y * size + X] = 1;
      queue.push(Y * size + X);
    }
  }
  return { outside, reached: (x: number, y: number) => seen[y * size + x] === 1 };
}

describe('the country house', () => {
  const registry = bootstrapContentRegistry(), space = registry.spaces.get('space:country_house')!, plan = space.roomPlan!;
  const map = roomPlanCollisionForSpace(registry, space.spaceId)!, portals = [...registry.spaces.values()].flatMap(one => one.portals ?? []);
  const middle = (tx: number, ty: number) => [tx * 16 + 8, ty * 16 + 8] as const;

  it('is one house of six rooms with indoor sound and a clean plan', () => {
    expect([...registry.spaces.keys()].filter(id => id.startsWith('space:country_house'))).toEqual([space.id]);
    expect(space).toMatchObject({ name: 'The Country House', generator: 'room_plan', environment: 'indoor', weather: false, audioBed: 'homestead' });
    expect(space.ownerOnly).not.toBe(true);
    expect(plan.dark).toBe(true);
    expect(roomPlanProblems(plan, space.sizeTiles)).toEqual([]);
    expect(plan.rooms.map(({ id }) => id)).toEqual(ROOMS);
    // Every room has at least one window that responds to day and night.
    for (const { id, shapes } of plan.rooms) {
      const [left, top, right, bottom] = shapes[0] as readonly [number, number, number, number];
      expect((plan.things ?? []).some(({ object, at: [x, y] }) => object.includes('_window') && x >= left && x <= right && y >= top && y <= bottom), id).toBe(true);
    }
  });

  it('has one door to the island, and open doorways between its rooms', () => {
    expect(portals.filter(one => [one.fromSpace, one.toSpace].includes(space.id)).map(one => [one.fromSpace, one.fromTileX, one.fromTileY, one.toSpace, one.toTileX, one.toTileY])).toEqual([
      ['space:island', 452, 453, space.id, ...plan.arrival], [space.id, ...plan.exit, 'space:island', 452, 454],
    ]);
    expect([...roomsBehindDoors(plan).values()].map(rooms => rooms.map(({ id }) => id))).toEqual([
      ['entrance'], ['entrance', 'great_hall'], ['entrance', 'dining'], ['dining', 'music'], ['great_hall', 'library'], ['music', 'winter_garden'],
    ]);
  });

  it('can be walked through from the front door to every room, and out of it only by that door', () => {
    const result = walk(map, ...middle(plan.arrival[0], plan.arrival[1]));
    expect(result.outside).toBe(false);
    expect(result.reached(...middle(plan.exit[0], plan.exit[1]))).toBe(true);
    // One stands well inside every room, where it comes out of the dark.
    for (const { id, shapes } of plan.rooms) {
      const [left, top, right, bottom] = shapes[0] as readonly [number, number, number, number];
      const spots = Array.from({ length: (right - left) * (bottom - top) }, (_, at) => [left + at % (right - left), top + Math.floor(at / (right - left))] as const).filter(([x, y]) => result.reached(x, y));
      expect(spots.length, id).toBeGreaterThan(2000);
      expect(spots.some(([x, y]) => newRoomAt(plan, new Set(), x, y) === id), id).toBe(true);
    }
  });

  it('rescues a returning player safely to the door and names the country house on the island', () => {
    const [ax, ay] = plan.arrival;
    expect(roomPlanRescueTile(registry, { spaceId: space.spaceId, x: 16 * FIXED_UNITS_PER_PIXEL, y: 16 * FIXED_UNITS_PER_PIXEL })).toEqual({ tileX: ax, tileY: ay });
    expect(roomPlanRescueTile(registry, { spaceId: space.spaceId, x: (ax + 0.5) * TILE_SIZE_FIXED, y: (ay + 0.5) * TILE_SIZE_FIXED })).toBeNull();
    expect(registry.places.get('place:country_house')).toMatchObject({ name: 'The Country House', space: 'space:island' });
  });
});
