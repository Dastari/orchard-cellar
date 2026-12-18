import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
  PLAYER_HITBOX_FOOT_OFFSET,
  AUTHORITY_TICKS_PER_DAY as day,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { residentAttending, residentRoster, tickResidents } from '../packages/world/src/residents.js';
import { present, site } from '../packages/world/src/resident-route.js';

const registry = bootstrapContentRegistry();
const plans = residentRoster(registry);
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => {
  const p = portals.find((row) => row.runtimeId === id);
  return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
};
const fixture = process.env.ORCHARD_RESIDENT_MAP;
function island(): CollisionMap {
  if (!fixture)
    return { width: 512, height: 512, blocked: new Uint8Array(512 * 512), elevations: new Int16Array(512 * 512) };
  const doc = parseMapDocumentV3(readFileSync(fixture, 'utf8'));
  return {
    ...collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc))),
    obstacles: liveMapObjectCollisionObstacles(doc).filter(
      (o) =>
        o.left < 230 * TILE_SIZE_FIXED &&
        o.right > 90 * TILE_SIZE_FIXED &&
        o.top < 490 * TILE_SIZE_FIXED &&
        o.bottom > 340 * TILE_SIZE_FIXED,
    ),
  };
}
function spawn(p: (typeof plans)[number]) {
  return {
    ...p.post,
    y: p.post.y - PLAYER_HITBOX_FOOT_OFFSET,
    id: p.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  };
}
it('takes all twelve from existing spawns through work, relief and exclusive overnight occupancy', () => {
  const maps = new Map<number, CollisionMap>([[0, island()]]);
  const collision = (space: number) => {
    if (!maps.has(space)) maps.set(space, hearthInteriorCollision(registry, space)!);
    return maps.get(space)!;
  };
  expect(new Set(plans.map((p) => p.home!.id)).size).toBe(12);
  const actors = new Map(plans.map((p) => [p.id, spawn(p)]));
  const saves = new Map<string, { role: string; state: string }>();
  const activities = new Map(plans.map((p) => [p.id, new Set<string>()]));
  const save = (row: { role: string; state: string }) => saves.set(row.role, row);
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      resident_routine: { role: { find: (role: string) => saves.get(role) ?? null, update: save }, insert: save },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: { find: lookup } },
    },
  } as unknown as Parameters<typeof tickResidents>[0];
  for (let tick = 0; tick < day * 2; tick++) {
    const time = BigInt(tick);
    tickResidents(
      ctx,
      registry,
      time,
      time,
      collision,
      (next) => {
        const before = actors.get(next.id)!;
        if (next.moving && Math.hypot(next.x - before.x, next.y - before.y) >= TILE_SIZE_FIXED)
          throw Error('Unbudgeted step');
        if (
          next.spaceId !== before.spaceId &&
          !portals.some(
            (p) =>
              p.fromSpaceId === before.spaceId &&
              p.toSpaceId === next.spaceId &&
              present(before, site(p.fromSpaceId, p.fromTileX, p.fromTileY)) &&
              present(next, site(p.toSpaceId, p.toTileX, p.toTileY)),
          )
        )
          throw Error('Not a portal');
        actors.set(next.id, next);
        activities.get(next.id)!.add(next.wanderDirection);
        if (next.wanderDirection === 'working' && !residentAttending(ctx, registry, next.id, time))
          throw Error('Ghost worker');
      },
      true,
    );
    if (tick % day === day - 1) {
      expect(saves.size).toBe(12);
      for (const p of plans) {
        expect([...activities.get(p.id)!], p.role).toEqual(
          expect.arrayContaining(['walking', 'working', 'break', 'sleep']),
        );
        expect(JSON.parse(saves.get(p.role)!.state).bed).toBe(p.home!.id);
        expect(present(actors.get(p.id)!, p.home!.position)).toBe(true);
        activities.get(p.id)!.clear();
      }
    }
  }
}, 60000);
