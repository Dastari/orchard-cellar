import { describe, expect, it } from 'vitest';
import {
  activeHearthInteriors, bootstrapContentRegistry, fixtureObstacles, interiorFixtureObstacles, runtimeActorCollision, runtimeSpacePortalPlans,
  OBJECT_BOUNDS, OBJECT_BOUNDS_KINDS,
  TOPSIDE_SPACE_ID, type CollisionMap,
} from '@orchard/sim';
import { createAuthoritySpaceCollisionMap } from '../packages/world/src/world-rules.js';
import { LEGACY_LANDMARK_ASSET_NAMES } from '../packages/engine/src/legacy-landmark-assets.js';
import { overworldPoiDecorationDepthY } from '../packages/engine/src/overworld-art.js';
import { walkMap } from './object-bounds-walk.js';

const registry = bootstrapContentRegistry(), portals = runtimeSpacePortalPlans(registry);
const rooms = [...registry.spaces.values()].filter(space => space.spaceId !== TOPSIDE_SPACE_ID && portals.some(portal => portal.toSpaceId === space.spaceId));
function room(spaceId: number): CollisionMap {
  const map = createAuthoritySpaceCollisionMap(registry, spaceId, [], [], 'ground', [], null, []);
  const generator = registry.spaces.get(rooms.find(space => space.spaceId === spaceId)!.id)!.generator;
  const table = generator === 'marlow_tent' ? fixtureObstacles('marlow_tent_table', 8, 9)! : [];
  return runtimeActorCollision(registry, { ...map, obstacles: [...map.obstacles ?? [], ...interiorFixtureObstacles(generator), ...table] }, { kind: 'placement', medium: 'ground' }, 0n);
}
/** A player's position with their feet in the middle of a tile. */
const standing = (tileX: number, tileY: number) => ({ x: tileX * 16 + 8, y: tileY * 16 + 14 });
/** How near, in pixels, a reached position comes to a point. */
function nearest(state: Uint8Array, size: number, x: number, y: number): number {
  let best = Infinity;
  for (let dy = -40; dy <= 40; dy += 1) for (let dx = -40; dx <= 40; dx += 1) if (state[(y + dy) * size + x + dx] === 2) best = Math.min(best, Math.hypot(dx, dy));
  return best;
}

describe('rooms after the ground areas of their furniture', () => {
  it('has rooms to look at', () => { expect(rooms.length).toBeGreaterThan(10); });
  it.each(rooms.map(space => [space.id, space.spaceId] as const))('%s can be walked from its door to its door, its people and its furniture', (_id, spaceId) => {
    const map = room(spaceId), arrivals = portals.filter(portal => portal.toSpaceId === spaceId).map(portal => standing(portal.toTileX, portal.toTileY));
    const { state, size } = walkMap(map, arrivals.slice(0, 1));
    for (const { x, y } of arrivals) expect(state[y * size + x], 'arrival is free and joined').toBe(2);
    for (const exit of portals.filter(portal => portal.fromSpaceId === spaceId)) {
      const { x, y } = standing(exit.fromTileX, exit.fromTileY);
      expect(nearest(state, size, x, y), `door ${exit.fromTileX},${exit.fromTileY}`).toBeLessThanOrEqual(16);
    }
    for (const npc of registry.npcs.values()) if (npc.home.spaceId === spaceId) {
      const { x, y } = standing(npc.home.tileX, npc.home.tileY);
      expect(state[y * size + x], `${npc.id} stands clear`).not.toBe(1);
      expect(nearest(state, size, x, y), `${npc.id} can be spoken to`).toBeLessThanOrEqual(40);
    }
    const unreached: string[] = [];
    for (const item of activeHearthInteriors(registry).find(interior => interior.spaceId === spaceId)?.furniture ?? []) {
      if (nearest(state, size, item.tileX * 16 + 8, item.tileY * 16) > 40) unreached.push(`${item.kind} ${item.tileX},${item.tileY}`);
    }
    expect(unreached, 'furniture beyond reach').toEqual([]);
  });
});

describe('the line where a player changes from behind to in front', () => {
  it('is the one the landmark painter draws by', () => {
    for (const [kind, asset] of Object.entries(OBJECT_BOUNDS_KINDS)) if (Object.hasOwn(LEGACY_LANDMARK_ASSET_NAMES, kind)) {
      expect(overworldPoiDecorationDepthY(kind, 1000) - 1000, kind).toBe(OBJECT_BOUNDS[asset]!.line);
    }
  });
});
