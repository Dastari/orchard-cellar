import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { positionCollides } from './movement.js';
import { roomPlanProblems } from './room-plan.js';
import { roomPlanCollisionForSpace } from './room-plan-space.js';
import { FIXED_UNITS_PER_PIXEL, type CollisionMap } from './state.js';

const TILE = 16;
const middle = (tile: number): number => tile * TILE + 8;

/** Every pixel one can stand on when one comes in at this tile. */
function walk(map: CollisionMap, tileX: number, tileY: number): (tileX: number, tileY: number) => boolean {
  const size = map.width * TILE, seen = new Uint8Array(size * size), queue = [middle(tileY) * size + middle(tileX)];
  seen[queue[0]!] = 1;
  while (queue.length > 0) {
    const at = queue.pop()!, x = at % size, y = Math.floor(at / size);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const index = (y + dy) * size + x + dx;
      if (seen[index] === 1 || positionCollides({ x: (x + dx) * FIXED_UNITS_PER_PIXEL, y: (y + dy) * FIXED_UNITS_PER_PIXEL }, map)) continue;
      seen[index] = 1; queue.push(index);
    }
  }
  return (toX, toY) => seen[middle(toY) * size + middle(toX)] === 1;
}

describe('the rooms of the castle', () => {
  const registry = bootstrapContentRegistry();
  const spaces = [...registry.spaces.values()].filter(space => space.id.startsWith('space:castle_'));
  const portals = [...registry.spaces.values()].flatMap(space => space.portals ?? []).filter(({ fromSpace, toSpace }) => fromSpace.startsWith('space:castle_') || toSpace.startsWith('space:castle_'));

  it('has a way in and a way back for every door and stair, and leaves no floor without one', () => {
    for (const portal of portals) expect(portals.some(back => back.fromSpace === portal.toSpace && back.toSpace === portal.fromSpace
      && Math.hypot(back.fromTileX - portal.toTileX, back.fromTileY - portal.toTileY) < 2), portal.portalKind).toBe(true);
    const reached = new Set<string>(['space:island']);
    for (let before = 0; before < reached.size;) { before = reached.size; for (const portal of portals) if (reached.has(portal.fromSpace)) reached.add(portal.toSpace); }
    expect(spaces.filter(space => !reached.has(space.id)).map(space => space.id)).toEqual([]);
    expect(spaces).toHaveLength(8);
  });

  it('lets one walk from every landing to every room and to every way out', () => {
    for (const space of spaces) {
      const plan = space.roomPlan!, map = roomPlanCollisionForSpace(registry, space.spaceId)!;
      expect(roomPlanProblems(plan, space.sizeTiles), space.id).toEqual([]);
      const reached = walk(map, ...plan.arrival);
      for (const portal of portals) {
        if (portal.toSpace === space.id) expect(reached(portal.toTileX, portal.toTileY), `${portal.portalKind} landing`).toBe(true);
        if (portal.fromSpace === space.id) expect([0, 1].some(below => reached(portal.fromTileX, portal.fromTileY + below)), `${portal.portalKind} way out`).toBe(true);
      }
      for (const room of plan.rooms) {
        const [left, top, right, bottom] = room.shapes[0] as readonly [number, number, number, number], tiles: boolean[] = [];
        for (let y = Math.ceil(top / TILE); y < Math.floor(bottom / TILE); y++) for (let x = Math.ceil(left / TILE); x < Math.floor(right / TILE); x++) tiles.push(reached(x, y));
        expect(tiles.some(Boolean), `${space.id} ${room.id}`).toBe(true);
      }
    }
  });
});
