import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  hearthLobbyCollision,
  roomPlanCollisionForSpace,
  activeSpaceGroundWalkableTiles,
  runtimeHearthFerryNetwork,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
  PLAYER_HITBOX_FOOT_OFFSET,
  AUTHORITY_TICKS_PER_DAY as day,
  positionCollides,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { tickResidentEconomy } from '../packages/world/src/resident-economy.js';
import type { InnState } from '../packages/world/src/inn-orders.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { townServiceWorker } from '../packages/world/src/town-authority.js';
import { present, site } from '../packages/world/src/resident-route.js';

const registry = bootstrapContentRegistry();
const plans = residentRoster(registry);
/** The sixteen of the first town, five of the bakery and the school, five of the two cottages. */
const RESIDENTS = 30;
const portals = runtimeSpacePortalPlans(registry);
const lookup = (id: number) => {
  const p = portals.find((row) => row.runtimeId === id);
  return p ? { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId } : null;
};
const docks = runtimeHearthFerryNetwork(registry)!.byId;
const ferries = [
  ['willowharbour', 'orchard'],
  ['orchard', 'willowharbour'],
] as const;
const fixture = process.env.ORCHARD_RESIDENT_MAP;
function island(): CollisionMap {
  if (!fixture)
    return {
      width: 512,
      height: 512,
      blocked: new Uint8Array(512 * 512),
      elevations: new Int16Array(512 * 512),
    };
  const doc = parseMapDocumentV3(readFileSync(fixture, 'utf8'));
  const ground = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc)));
  // Studio's island compiler opens the authored dock planks over water.
  for (const { tileX, tileY } of activeSpaceGroundWalkableTiles(registry, 0, doc.landmarks)) {
    ground.blocked[tileY * ground.width + tileX] = 0;
  }
  return {
    ...ground,
    obstacles: liveMapObjectCollisionObstacles(doc).filter(
      (o) =>
        o.left < 512 * TILE_SIZE_FIXED &&
        o.right > 64 * TILE_SIZE_FIXED &&
        o.top < 490 * TILE_SIZE_FIXED &&
        o.bottom > 285 * TILE_SIZE_FIXED,
    ),
  };
}
function spawn(p: (typeof plans)[number]) {
  const { spaceId, tileX, tileY } = registry.npcs.get(p.definition)!.home;
  const start = site(spaceId, tileX, tileY);
  return {
    ...start,
    y: start.y - PLAYER_HITBOX_FOOT_OFFSET,
    id: p.id,
    health: 100,
    moving: false,
    facing: 'down',
    wanderDirection: 'idle',
  };
}
it('leaves everybody a free place at a table to eat, and a free way to stand at the bed', () => {
  const room = (space: number) =>
    hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space)!;
  const shut = plans.flatMap((p) =>
    (['meal', 'sleep'] as const)
      .filter((what) => !p.sites?.[what].some((point) => !positionCollides(point, room(point.spaceId))))
      .map((what) => p.role + ': ' + what),
  );
  expect(shut).toEqual([]);
});

it('takes every resident through two days of work, relief and exclusive overnight occupancy with finite inn stock', () => {
  expect(new Set(plans.map((p) => p.home!.id)).size).toBe(RESIDENTS);
  expect(plans).toHaveLength(RESIDENTS);
  const maps = new Map<number, CollisionMap>([[0, island()]]);
  const actors = new Map(plans.map((p) => [p.id, spawn(p)]));
  const byId = new Map(plans.map((p) => [p.id, p]));
  const marlow = plans.find((p) => p.role === 'marlow')!;
  const crossings = new Map<bigint, number>();
  const activities = new Map(plans.map((p) => [p.id, new Set<string>()]));
  const rows = new Map<string, { key: string; npcId: bigint; state: string }>();
  const saved = new Map<bigint, string>();
  const save = (r: { key: string; npcId: bigint; state: string }) => {
    rows.set(r.key, r);
    saved.set(r.npcId, r.state);
  };
  let inn: { snapshot: string } | null = null;
  const store = (row: { snapshot: string }) => {
    inn = row;
  };
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      resident_routine: { role: { find: () => null } },
      town_routine: { key: { find: (k: string) => rows.get(k) ?? null, update: save }, insert: save },
      area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: { find: lookup } },
      inn_supply: { town: { find: () => inn, update: store }, insert: store },
    },
  } as unknown as Parameters<typeof tickResidentEconomy>[0];
  const served = new Set<bigint>();
  const slept = new Set<bigint>();
  const moods = new Set<string>();
  const collision = (space: number) => {
    if (!maps.has(space))
      maps.set(space, hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space)!);
    return maps.get(space)!;
  };
  for (let t = 0; t < day * 2; ++t) {
    if (t === day) {
      expect(served.size).toBe(RESIDENTS);
      expect(slept.size).toBe(RESIDENTS);
      served.clear();
    }
    tickResidentEconomy(
      ctx,
      registry,
      BigInt(t),
      BigInt(t),
      collision,
      (next) => {
        const before = actors.get(next.id)!;
        if (
          next.spaceId === before.spaceId &&
          Math.hypot(next.x - before.x, next.y - before.y) >= TILE_SIZE_FIXED
        ) {
          const crossing = ferries.some(([from, to]) => {
            const { threshold } = docks.get(from)!;
            const { arrival } = docks.get(to)!;
            return (
              present(before, site(0, threshold.tileX, threshold.tileY)) &&
              present(next, site(0, arrival.tileX, arrival.tileY))
            );
          });
          crossings.set(next.id, (crossings.get(next.id) ?? 0) + 1);
          if (!crossing || next.moving || next.wanderDirection !== 'walking')
            throw Error('Unbudgeted step');
        }
        if (next.wanderDirection === 'sleep' && !present(next, byId.get(next.id)!.home!.position))
          throw Error('Sleeping away from the own bed: ' + byId.get(next.id)!.role);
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
        // At the post, in its hours, and the one who is written down for it.
        if (next.wanderDirection === 'working') {
          const { attending, station } = JSON.parse(saved.get(next.id)!).autonomy;
          if (!attending || !present(next, station.post)) throw Error('Ghost worker');
          // Who carries a meal works at the stops of the delivery, not at a post of the town.
          const carrying = station.role === 'resident_reader' && !present(next, byId.get(next.id)!.post);
          // A shop that stays open into the night keeps its keeper there after the shift, unpaid: nobody is written down for those hours.
          const { end, late } = byId.get(next.id)!, longer = late !== undefined && late.playedTicks === undefined && t % day >= end && t % day < late.end;
          if (!carrying && !longer && townServiceWorker(ctx, registry, station.role, BigInt(t)) !== next.id)
            throw Error('Ghost worker');
        }
        moods.add(next.residentMood);
        if (next.wanderDirection === 'working') served.add(next.id);
        if (next.wanderDirection === 'sleep') slept.add(next.id);
      },
      true,
      false,
    );
    // Extremes of the fire's 06:30/18:30 schedule with ±24 minutes of jitter.
    if ([230, 2070, 27830, 29670].includes(t % day))
      expect(townServiceWorker(ctx, registry, marlow.stationRole, BigInt(t)), 'Marlow at tick ' + t).toBe(marlow.id);
    if (t % day === day - 1) {
      expect(rows.size).toBe(RESIDENTS);
      for (const p of plans) {
        expect([...activities.get(p.id)!], p.role).toEqual(
          expect.arrayContaining(['walking', 'working', 'break', 'sleep']),
        );
        if (p.home?.ferry) expect(crossings.get(p.id) ?? 0, p.role).toBeGreaterThanOrEqual(2);
        crossings.delete(p.id);
        activities.get(p.id)!.clear();
        // Marlow must leave before dawn to reach the morning fire.
        if (p.definition === 'npc:marlow') continue;
        expect(JSON.parse(saved.get(p.id)!).bed).toBe(p.home!.id);
        expect(present(actors.get(p.id)!, p.home!.position)).toBe(true);
      }
    }
  }
  const state: InnState = JSON.parse(inn!.snapshot);
  expect(moods).toContain('low');
  expect(moods).toContain('bright');
  expect(state.economy!.households.some((h) => h.meals > 0 && h.spent > 0)).toBe(true);
  expect(state.economy!.households.every((h) => h.spent <= h.earned)).toBe(true);
  expect(state.economy!.households.some((h) => h.drinks && h.spent > 0)).toBe(true);
  expect(state.teaSupply!.apple).toBeLessThan(48);
  expect(state.teaSupply!.pear).toBeLessThan(48);
  expect(state.economy!.payroll!.employers).toHaveLength(13);
  expect(rows.size).toBe(RESIDENTS);
  expect(slept.size).toBe(RESIDENTS);
  for (const p of plans.filter((p) => p.start < 4000))
    expect(served.has(p.id), p.role + ' failed to resume work after sleeping').toBe(true);
}, fixture ? 300000 : 180000);
