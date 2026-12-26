import { ferryTownPackage } from '../packages/sim/src/living/ferry-town.js';
import { compileTownRoster } from '../packages/world/src/town-authority.js';
import { readFileSync } from 'node:fs';
import { serialize, deserialize } from 'node:v8';
import { expect, it, vi } from 'vitest';
import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY, activeSurvivalLandmarks, TOPSIDE_SPACE_ID, PUBLIC_TOOLS, placedObjectObstacles, publicToolId,
  bootstrapContentRegistry,
  runtimeSpacePortalPlans,
  hearthInteriorCollision,
  hearthLobbyCollision,
  activeSpaceGroundWalkableTiles,
  compileMapDocument,
  collisionMapForCompiledMapDocument,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  type CollisionMap,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import * as residents from '../packages/world/src/residents.js';
import * as routes from '../packages/world/src/resident-route.js';

import { tickResidentEconomy } from '../packages/world/src/resident-economy.js';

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
    obstacles: liveMapObjectCollisionObstacles(doc),
  };
}
// Static terrain and authored obstacles only. No dynamic freight, weather,
// actor overrides, database I/O or other stepWorld subsystems are timed.
const street = island();

type Actor = Parameters<Parameters<typeof tickResidentEconomy>[5]>[0];
type Routine = { key: string; state: string; npcId: bigint };
type Rows = {
  actors: Map<bigint, Actor>;
  saves: Map<string, Routine>;
  inn?: string;
  payroll?: string;
};
const bench = process.env.ORCHARD_AUTHORITY_BENCH === '1';
const evening = bench && process.env.ORCHARD_AUTHORITY_EVENING === '1';
const roster = residents.residentRoster;
function connect(rows: Rows, registry: typeof content, second = false, islandMap = street) {
  const compiled = second ? compileTownRoster(registry, ferryTownPackage(registry)) : undefined;
  const wages = (r: { state: string }) => { rows.payroll = r.state; };
  const save = (r: Routine) => rows.saves.set(r.key, r);
  const store = (r: { snapshot: string }) => {
    rows.inn = r.snapshot;
  };
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => rows.actors.get(id) ?? null } },
      town_routine: {
        key: { find: (id: string) => rows.saves.get(id) ?? null, update: save },
        insert: save,
      },
      resident_routine: { role: { find: () => null } },
      area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: { find: (id: number) => portals.get(id) ?? null } },
      town_payroll: { town: { find: () => rows.payroll ? { state: rows.payroll } : null, update: wages }, insert: wages },
      inn_supply: {
        town: {
          find: () => (rows.inn ? { snapshot: rows.inn } : null),
          update: store,
        },
        insert: store,
      },
    },
  } as unknown as Parameters<typeof tickResidentEconomy>[0];
  return (tick: number) => {
    const maps = new Map<number, CollisionMap>([[0, islandMap]]);
    return tickResidentEconomy(
      ctx,
      registry,
      BigInt(tick),
      BigInt(tick),
      (space) => {
        if (!maps.has(space))
          maps.set(space, hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space)!);
        return maps.get(space)!;
      },
      (row) => rows.actors.set(row.id, row),
      true,
      false,
      compiled,
    );
  };
}
function distribution(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.ceil(p * sorted.length) - 1] ?? null;
  return {
    n: sorted.length,
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: q(1),
  };
}

it.each(evening ? [500] : bench ? [30, 36, 50, 100, 250, 500] : [30, 36, 50])(
  'runs the shared town planner and inn for %i residents across restart',
  (size) => {
    const registry = { ...content };
    const base = roster(registry);
    expect(base).toHaveLength(30);
    // Preserve authored IDs and household assignments. Extras share physical sites,
    // not bank accounts. Expand every freight destination variant once.
    const expanded = new WeakMap<typeof base, typeof base>();
    const second = size === 36;
    if (!second && size > base.length)
      vi.spyOn(residents, 'residentRoster').mockImplementation((...args) => {
        const source = roster(...args);
        let plans = expanded.get(source);
        if (!plans) {
          plans = Array.from({ length: size }, (_, i) =>
            i < source.length ? source[i]! : { ...source[i % source.length]!, id: BigInt(10000 + i) },
          );
          expanded.set(source, plans);
        }
        return plans;
      });
    const route = routes.route;
    const planners = new Map<bigint, number>();
    let tick = 0;
    let calls = 0;
    const routeMs: number[] = [];
    let measuring = true;
    vi.spyOn(routes, 'route').mockImplementation((map, from, to) => {
      if (!measuring) return route(map, from, to);
      calls++;
      const id = (from as Actor).id;
      if (!planners.has(id)) planners.set(id, tick);
      const began = performance.now();
      const result = route(map, from, to);
      routeMs.push(performance.now() - began);
      return result;
    });
    try {
      const plans = residents.residentRoster(registry);
      const start = base.find((p) => p.role === 'resident_gardener')!.end;
      const rows: Rows = {
        actors: new Map(
          plans.map((p) => [
            p.id,
            {
              ...p.post,
              id: p.id,
              health: 100,
              moving: false,
              facing: p.facing,
              wanderDirection: 'working',
            } as Actor,
          ]),
        ),
        saves: new Map(),
      };
      if (second) {
        const [group] = compileTownRoster(registry, ferryTownPackage(registry));
        for (const { plan } of group!.roster(start, () => true)) {
          rows.actors.set(plan.id, { ...plan.home!.position, id: plan.id, health: 100, moving: false,
            facing: plan.facing, wanderDirection: 'home' } as Actor);
        }
      }
      const initial = new Map(rows.actors);
      const step = connect(rows, registry, second);
      const first = new Map<bigint, number>();
      // Optional sustained run follows the same 18:00 crowd through midnight.
      // Keep the later departure in the sample when calendar pacing changes.
      const laterEnd = Math.min(...base.filter(p => p.end > start).map(p => p.end));
      if (size === 500) expect(Number.isFinite(laterEnd)).toBe(true);
      const throughShift = size === 500 ? laterEnd - start + 250 : 0;
      const ticks = evening ? Math.max(4500, throughShift) : bench ? Math.max(400, size * 2, throughShift) : size * 2;
      const times: number[] = [];
      const queues = new Map<string, { maxAge: number; waitingTicks: number; stillWaiting: number }>();
      let peakQueued = 0,
        peakOtherWaiting = 0,
        maxQueueAge = 0;
      for (let i = 0; i < ticks; i++) {
        calls = 0;
        tick = i + 1;
        const began = performance.now();
        const owned = step(start + i);
        times.push(performance.now() - began);
        expect(owned.size).toBe(size);
        expect(calls).toBeLessThanOrEqual(1);
        let queued = 0,
          waiting = 0;
        for (const r of rows.saves.values()) {
          const actor = rows.actors.get(r.npcId)!;
          if (!first.has(actor.id) && !routes.present(actor, initial.get(actor.id)!))
            first.set(actor.id, i + 1);
          if (actor.wanderDirection !== 'waiting') continue;
          const queue = JSON.parse(r.state).autonomy?.queue;
          if (queue) {
            queued++;
            const age = start + i - queue.since + 1;
            maxQueueAge = Math.max(maxQueueAge, age);
            // Fixture IDs start with a numeric interior ID. Keep the report
            // independent of map coordinates and separate from door traffic.
            const kind = /^\d+\//.test(queue.resource) ? 'fixture' : queue.resource.split('/')[0];
            const stats = queues.get(kind) ?? { maxAge: 0, waitingTicks: 0, stillWaiting: 0 };
            stats.maxAge = Math.max(stats.maxAge, age);
            stats.waitingTicks++;
            if (i === ticks - 1) stats.stillWaiting++;
            queues.set(kind, stats);
          } else waiting++;
        }
        peakQueued = Math.max(peakQueued, queued);
        peakOtherWaiting = Math.max(peakOtherWaiting, waiting);
        vi.mocked(routes.route).mockClear();
      }
      expect(rows.saves.size).toBe(size);
      expect(JSON.parse(rows.inn!).economy).toBeDefined();
      // Freeze observed metrics before replaying either copy of the snapshot.
      measuring = false;
      const firstRouteTicks = distribution([...planners.values()]);
      const nonMovers = plans.filter((p) => !first.has(p.id));
      const stationary = new Map<string, number>();
      for (const plan of nonMovers) {
        const actor = rows.actors.get(plan.id)!;
        const label = [
          plan.role,
          actor.wanderDirection,
          plan.end > start ? 'later shift end' : 'shift ended',
        ].join('/');
        stationary.set(label, (stationary.get(label) ?? 0) + 1);
      }
      const departures = plans.filter((p) => p.end === start);
      const late = departures.filter((p) => (first.get(p.id) ?? Infinity) > size * 2 || !planners.has(p.id));
      // Marlow and the innkeeper are still on duty at 18:00. Keep the
      // historical metric, but separate later shifts from actual wait time.
      const later = plans.filter((p) => p.end > start && p.end < start + ticks);
      const waits = (group: typeof plans) =>
        group.flatMap((p) => {
          const moved = first.get(p.id);
          return moved === undefined ? [] : [Math.max(0, moved - (p.end - start))];
        });

      const checkpoint = serialize(rows);
      const began = performance.now();
      const restored: Rows = deserialize(checkpoint);
      const resume = connect(restored, { ...content }, second);
      const restoreMs = performance.now() - began;
      const restartMs: number[] = [];
      for (const offset of [ticks, ticks + 1, ticks + 602]) {
        step(start + offset);
        const t = performance.now();
        resume(start + offset);
        restartMs.push(performance.now() - t);
        expect(restored).toEqual(rows);
      }

      if (bench)
        console.log(
          JSON.stringify({
            size,
            ticks,
            // Cold is the first tick of a new town, not a cold Node process.
            coldMs: times[0],
            // Split at one full roster rotation. Queues may still be active.
            shiftMs: distribution(times.slice(0, size)),
            steadyMs: distribution(times.slice(size)),
            firstMovementTicks: distribution([...first.values()]),
            departureWaitTicks: distribution(waits(departures)),
            laterShiftWaitTicks: distribution(waits(later)),
            laterShiftNonMovers: later.filter((p) => !first.has(p.id)).length,
            nonMovers: nonMovers.length,
            stationary: Object.fromEntries(stationary),
            departures: departures.length,
            late: late.length,
            overTickInterval: times.filter((ms) => ms > 1000 / AUTHORITY_HZ).length,
            peakQueued,
            peakOtherWaiting,
            maxQueueAge,
            queues: Object.fromEntries(queues),
            routeMs: distribution(routeMs),
            firstRouteTicks,
            restoreMs,
            restartMs: { first: restartMs[0], next: restartMs[1], afterGap: restartMs[2] },
            snapshotBytes: checkpoint.length,
            rssBytes: process.memoryUsage().rss,
            peakRssKiB: process.resourceUsage().maxRSS,
          }),
        );
      expect(departures.length).toBeGreaterThan(0);
      // Every resident finishing at 18:00 must get a turn and physically leave.
      expect(late.map((p) => p.id)).toEqual([]);
      // The 500-resident run continues for at least 250 ticks after the fire shift.
      // Its later departures used to disappear from the percentile entirely.
      if (size === 500) {
        expect(later.length).toBeGreaterThan(0);
        expect(later.filter((p) => !first.has(p.id)).map((p) => p.id)).toEqual([]);
      }
      if (evening) {
        expect(nonMovers).toEqual([]);
        // Extra actors share just 30 beds. Bed queues are expected, whereas
        // a remaining route or doorway wait at midnight signals a stall.
        for (const kind of ['door', 'route']) expect(queues.get(kind)?.stillWaiting ?? 0).toBe(0);
      }
    } finally {
      vi.restoreAllMocks();
    }
  },
  evening ? 360000 : bench ? 120000 : undefined,
);

// The 27 actual loan sites on the island fixture, keyed by permanent slot.
// Include them in the same obstacle pass that stepWorld uses, even at the doors.
it('leaves all thirty daily rounds open with every workshop lending tools', () => {
  const gate = activeSurvivalLandmarks(content, TOPSIDE_SPACE_ID)
    .find(site => site.id === 'farmer_bob_farm')!.decorations.find(part => part.kind === 'fence_rectangle')!;
  const tools = PUBLIC_TOOLS.map(([slot, name, kind, east, south]) => {
    const door = [...portals.values()].find(row => row.portalKind === name + '_enter')!;
    const tileX = (name === 'bob_farmhouse' ? gate.gateTileX : door.fromTileX) + east;
    const tileY = (name === 'bob_farmhouse' ? gate.gateTileY : door.fromTileY) + south;
    return { tileX, tileY, id: publicToolId(slot), kind, definitionId: 'object:' + kind, open: false };
  });
  const boxes = placedObjectObstacles(content, tools);
  for (const [i, feet] of boxes.entries()) expect(feet.length, tools[i]!.kind).toBeGreaterThan(0);
  const added = boxes.flat();
  if (!fixture) return; // The full day needs the actual island and its authored doorways.
  const plans = roster(content);
  const rows: Rows = {
    actors: new Map(plans.map(p => [p.id, { ...p.post, id: p.id, health: 100, moving: false, facing: p.facing, wanderDirection: 'working' } as Actor])),
    saves: new Map(),
  };
  const control = deserialize(serialize(rows)) as Rows;
  const differences = new Set<string>();
  const ordinaryDay = connect(control, content);
  const step = connect(rows, content, false, { ...street, obstacles: [...(street.obstacles ?? []), ...added] });
  const moved = new Set<bigint>(), returned = new Set<bigint>();
  const start = plans.find(p => p.role === 'resident_gardener')!.end;
  for (let i = 0; i < AUTHORITY_TICKS_PER_DAY; i++) {
    ordinaryDay(start + i);
    step(start + i);
    for (const plan of plans) {
      const a = rows.actors.get(plan.id)!, b = control.actors.get(plan.id)!;
      if (a.spaceId !== b.spaceId || a.x !== b.x || a.y !== b.y || a.wanderDirection !== b.wanderDirection)
        differences.add(plan.role);
      if (!routes.present(rows.actors.get(plan.id)!, plan.post)) moved.add(plan.id);
      else if (moved.has(plan.id)) returned.add(plan.id);
    }
  }
  expect([...differences]).toEqual([]);
  expect(moved.size).toBe(30);
  // The three outlying posts have separate routines. Nobody may lose a trip, even there.
  expect(plans.filter(p => !returned.has(p.id)).map(p => p.role).sort()).toEqual(['farmer_bob', 'fisherman_fin', 'marlow']);
  expect(rows).toEqual(control);
}, 360000);
