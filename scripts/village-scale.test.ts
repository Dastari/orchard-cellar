import { readFileSync } from 'node:fs';
import { serialize, deserialize } from 'node:v8';
import { expect, it, vi } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY,
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  hearthLobbyCollision,
  activeSpaceGroundWalkableTiles,
  dayProgressAtClockTime,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { residentRoster, tickResidents } from '../packages/world/src/residents.js';
import * as routes from '../packages/world/src/resident-route.js';

const content = bootstrapContentRegistry();
const portals = new Map(
  runtimeSpacePortalPlans(content).map((p) => [
    p.runtimeId,
    { ...p, fromSpace: p.fromSpaceId, toSpace: p.toSpaceId },
  ]),
);
const fixture = process.env.ORCHARD_RESIDENT_MAP;
function island(): CollisionMap {
  if (!fixture)
    return {
      width: 512,
      height: 512,
      blocked: new Uint8Array(512 ** 2),
      elevations: new Int16Array(512 ** 2),
    };
  const doc = parseMapDocumentV3(readFileSync(fixture, 'utf8'));
  const ground = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc)));
  for (const { tileX, tileY } of activeSpaceGroundWalkableTiles(content, 0, doc.landmarks)) {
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
const street = island();
type Routine = { role: string; npcId: bigint; state: string; lastTick: bigint; calendarTick: bigint };
type Actor = Parameters<Parameters<typeof tickResidents>[5]>[0];

function scenario(size: number, walking: boolean) {
  // A private registry gets its own weakly cached roster. Repeat authored routes
  // under distinct keys, without claiming to simulate additional physical beds.
  const registry = { ...content };
  const roster = residentRoster(registry);
  const templates = roster.slice();
  const end = templates.find((p) => p.role === 'resident_gardener')!.end;
  // Midnight is inside every sleep window. Marlow departs at 03:00 for fire duty.
  const start = walking ? end : Math.round(dayProgressAtClockTime(0) * AUTHORITY_TICKS_PER_DAY);
  const plans = Array.from({ length: size }, (_, i) => {
    const p = templates[i % templates.length]!;
    return { ...p, id: BigInt(10000 + i), role: (p.role + '/' + i) as typeof p.role };
  });
  roster.splice(0, roster.length, ...plans);
  const actors = new Map(
    plans.map((p) => [
      p.id,
      {
        ...(walking ? p.post : p.home!.position),
        id: p.id,
        health: 100,
        moving: false,
        facing: p.facing,
        wanderDirection: walking ? 'working' : 'sleep',
      } as Actor,
    ]),
  );
  const saves = new Map<string, Routine>();
  function connect(rows: typeof actors, routines: typeof saves) {
    const save = (r: Routine) => routines.set(r.role, r);
    const ctx = {
      db: {
        world_npc: { id: { find: (id: bigint) => rows.get(id) ?? null } },
        resident_routine: {
          role: { find: (role: string) => routines.get(role) ?? null, update: save },
          insert: save,
        },
        active_dialogue: { by_npc: { filter: () => [] } },
        space_portal: { id: { find: (id: number) => portals.get(id) ?? null } },
      },
    } as unknown as Parameters<typeof tickResidents>[0];
    return (i: number) => {
      const maps = new Map<number, CollisionMap>([[0, street]]);
      return tickResidents(
        ctx,
        registry,
        BigInt(start + i),
        BigInt(start + i),
        (space) => {
          if (!maps.has(space))
            maps.set(
              space,
              hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space)!,
            );
          return maps.get(space)!;
        },
        (row) => rows.set(row.id, row),
        true,
      );
    };
  }
  const step = connect(actors, saves);
  const durations: number[] = [];
  const moved = new Set<bigint>();
  const route = routes.route;
  let routeMs = 0;
  let slowestRouteMs = 0;
  const planner = vi.spyOn(routes, 'route').mockImplementation((...args) => {
    const t = performance.now();
    const path = route(...args);
    const elapsed = performance.now() - t;
    routeMs += elapsed;
    slowestRouteMs = Math.max(slowestRouteMs, elapsed);
    return path;
  });
  let calls = 0;
  const ticks = process.env.ORCHARD_VILLAGE_BENCH === '1' ? 100 : 24;
  const before = process.memoryUsage();
  try {
    for (let i = 0; i < ticks; i++) {
      planner.mockClear();
      const t = performance.now();
      const owned = step(i);
      durations.push(performance.now() - t);
      expect(owned.size).toBe(size);
      expect(planner.mock.calls.length).toBeLessThanOrEqual(1);
      calls += planner.mock.calls.length;
      for (const actor of actors.values()) if (actor.moving) moved.add(actor.id);
    }
  } finally {
    planner.mockRestore();
  }
  const after = process.memoryUsage();
  expect(saves.size).toBe(size);
  if (walking) {
    expect(calls).toBeGreaterThan(0);
    expect(moved.size).toBeGreaterThan(0);
  } else expect(calls).toBe(0);
  const t = performance.now();
  const snapshot = serialize([actors, saves]);
  const saveMs = performance.now() - t;
  const resume = performance.now();
  const [rows, routines] = deserialize(snapshot) as [typeof actors, typeof saves];
  const restored = connect(rows, routines);
  const resumeMs = performance.now() - resume;
  for (const i of [ticks, ticks + 1]) {
    step(i);
    restored(i);
  }
  expect(routines).toEqual(saves);
  expect(rows).toEqual(actors);
  // A long authority gap settles at most 20 need ticks and never replays travel.
  const personTick = (r: Routine): number => JSON.parse(r.state).person.tick;
  const previous = new Map([...saves].map(([key, r]) => [key, personTick(r)]));
  const gapStart = performance.now();
  restored(ticks + 601);
  const gapMs = performance.now() - gapStart;
  step(ticks + 601);
  for (const [key, r] of routines) expect(personTick(r) - previous.get(key)!).toBe(20);
  expect(routines).toEqual(saves);
  expect(rows).toEqual(actors);
  durations.sort((a, b) => a - b);
  const percentile = (q: number) => durations[Math.ceil(q * ticks) - 1];
  if (process.env.ORCHARD_VILLAGE_BENCH === '1')
    console.log(
      JSON.stringify({
        size,
        scenario: walking ? 'shift-end' : 'settled-offscreen',
        map: fixture ? 'archive' : 'flat',
        ticks,
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
        maxMs: durations.at(-1),
        plans: calls,
        routeMs,
        slowestRouteMs,
        gapMs,
        totalMs: durations.reduce((sum, ms) => sum + ms, 0),
        moved: moved.size,
        heapDeltaBytes: after.heapUsed - before.heapUsed,
        rssBytes: after.rss,
        snapshotBytes: snapshot.length,
        saveMs,
        resumeMs,
      }),
    );
}
it.each([50, 100, 250, 500])(
  'schedules %i residents with one route budget and deterministic resume',
  (size) => {
    scenario(size, false);
    scenario(size, true);
  },
);
