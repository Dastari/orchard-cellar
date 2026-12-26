import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { positionCollides } from './movement.js';
import { roomPlanProblems } from './room-plan.js';
import { roomPlanCollisionForSpace, roomPlanForSpace, roomPlanRescueTile } from './room-plan-space.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';

const COUNTRY_HOUSE_IDS = [
  'space:country_house_dining',
  'space:country_house_entrance',
  'space:country_house_great_hall',
  'space:country_house_library',
  'space:country_house_music',
  'space:country_house_winter_garden',
] as const;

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

describe('the six rooms of the country house', () => {
  const registry = bootstrapContentRegistry();
  const spaces = [...registry.spaces.values()].filter(space => space.id.startsWith('space:country_house_'));
  const allPortals = [...registry.spaces.values()].flatMap(space => space.portals ?? []);

  it('defines the six public rooms with indoor sound and clean plans', () => {
    expect(spaces.map(space => space.id).sort()).toEqual([...COUNTRY_HOUSE_IDS]);
    for (const space of spaces) {
      expect(space.ownerOnly).not.toBe(true);
      expect(space.generator).toBe('room_plan');
      expect(space.environment).toBe('indoor');
      expect(space.weather).toBe(false);
      expect(space.audioBed).toBe('homestead');
      expect(space.roomPlan?.dark).toBe(true);
      expect(roomPlanProblems(space.roomPlan!, space.sizeTiles)).toEqual([]);
      expect(space.roomPlan!.rooms).toHaveLength(1);
      // Every room has at least one window that responds to day and night.
      expect((space.roomPlan!.things ?? []).some(thing => thing.object.includes('_window'))).toBe(true);
    }
  });

  it('connects the island front door and all six rooms both ways without leaking outside walls', () => {
    const ids = new Set<string>(COUNTRY_HOUSE_IDS);
    const housePortals = allPortals.filter(portal => ids.has(portal.fromSpace) || ids.has(portal.toSpace));

    const entry = housePortals.filter(portal => !ids.has(portal.fromSpace));
    expect(entry.map(portal => [portal.fromSpace, portal.fromTileX, portal.fromTileY, portal.toSpace])).toEqual([
      ['space:island', 452, 453, 'space:country_house_entrance'],
    ]);

    const exit = housePortals.filter(portal => !ids.has(portal.toSpace));
    expect(exit.map(portal => [portal.fromSpace, portal.toSpace, portal.toTileX, portal.toTileY])).toEqual([
      ['space:country_house_entrance', 'space:island', 452, 454],
    ]);

    // Every doorway between two country house rooms works both ways.
    const internalPairs = housePortals
      .filter(portal => ids.has(portal.fromSpace) && ids.has(portal.toSpace))
      .map(portal => `${portal.fromSpace}->${portal.toSpace}`);
    expect(internalPairs.sort()).toEqual([
      'space:country_house_dining->space:country_house_entrance',
      'space:country_house_dining->space:country_house_music',
      'space:country_house_entrance->space:country_house_dining',
      'space:country_house_entrance->space:country_house_great_hall',
      'space:country_house_great_hall->space:country_house_entrance',
      'space:country_house_great_hall->space:country_house_library',
      'space:country_house_library->space:country_house_great_hall',
      'space:country_house_music->space:country_house_dining',
      'space:country_house_music->space:country_house_winter_garden',
      'space:country_house_winter_garden->space:country_house_music',
    ]);

    // Every landing tile and every outgoing doorway threshold is reachable inside each room.
    for (const id of COUNTRY_HOUSE_IDS) {
      const space = registry.spaces.get(id)!;
      const plan = roomPlanForSpace(registry, space.spaceId)!.plan;
      const map = roomPlanCollisionForSpace(registry, space.spaceId)!;
      const middle = (tx: number, ty: number) => [tx * 16 + 8, ty * 16 + 8] as const;
      const result = walk(map, ...middle(plan.arrival[0], plan.arrival[1]));
      expect(result.outside, id).toBe(false);
      expect(result.reached(...middle(plan.exit[0], plan.exit[1])), `${id} exit`).toBe(true);

      for (const portal of housePortals) {
        if (portal.toSpace === id) {
          expect(result.reached(...middle(portal.toTileX, portal.toTileY)), `${portal.portalKind} landing`).toBe(true);
        }
        if (portal.fromSpace === id) {
          const nearby = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => [portal.fromTileX + dx, portal.fromTileY + dy] as const));
          expect(
            nearby.some(([tx, ty]) => tx >= 0 && ty >= 0 && tx < space.sizeTiles && ty < space.sizeTiles && result.reached(...middle(tx, ty))),
            `${portal.portalKind} approach`,
          ).toBe(true);
        }
      }
    }
  });

  it('rescues a returning player safely to the room arrival tile and names the country house on the island', () => {
    for (const id of COUNTRY_HOUSE_IDS) {
      const space = registry.spaces.get(id)!;
      const [ax, ay] = space.roomPlan!.arrival;
      expect(roomPlanRescueTile(registry, {
        spaceId: space.spaceId,
        x: 16 * FIXED_UNITS_PER_PIXEL,
        y: 16 * FIXED_UNITS_PER_PIXEL,
      })).toEqual({ tileX: ax, tileY: ay });
      expect(roomPlanRescueTile(registry, {
        spaceId: space.spaceId,
        x: (ax + 0.5) * TILE_SIZE_FIXED,
        y: (ay + 0.5) * TILE_SIZE_FIXED,
      })).toBeNull();
    }

    const place = registry.places.get('place:country_house');
    expect(place).toBeDefined();
    expect(place?.name).toBe('The Country House');
    expect(place?.space).toBe('space:island');
  });
});
