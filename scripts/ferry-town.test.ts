import { expect, it } from 'vitest';
import {
  AUTHORITY_HZ, bootstrapContentRegistry, hearthInteriorCollision, positionCollides, runtimeSpacePortalPlans,
  type CollisionMap, type PlayerState, movePlayerAtSpeedPermille, SIM_STEPS_PER_AUTHORITY_TICK,
  hearthFerryApproachClear, hearthFerryLanding, runtimeHearthFerryNetwork,
} from '@orchard/sim';
import { footPermille, travelPace } from '../packages/sim/src/travel-pace.js';
import { ferryTownPackage } from '../packages/sim/src/living/ferry-town.js';
import { compileTownRoster, checkAdditionalTowns } from '../packages/world/src/town-authority.js';
import { newRoutine, residentStep, residentStride } from '../packages/world/src/residents.js';
import { present, residentGround, route, site } from '../packages/world/src/resident-route.js';
import { rentalFerry } from '../packages/world/src/resident-housing.js';
import { yardClearance } from './release-map/yarrow.js';
import { islandCollision } from './object-bounds-walk.js';

const registry = bootstrapContentRegistry();
const groups = compileTownRoster(registry, ferryTownPackage(registry));
const group = groups[0]!;
const roster = group.roster(group.jobs.at(-1)!.job.start, () => true);
it('gives six people a separate shift, bed, table and a walk through their own door', () => {
  checkAdditionalTowns(registry, groups);
  expect(roster).toHaveLength(6);
  expect(new Set(roster.map(({ plan }) => plan.home!.id)).size).toBe(6);
  const recipes = new Set([...registry.recipes.values()].filter(r => !r.retired).map(r => r.output.item));
  for (const { plan, job } of roster) {
    expect(job).toBeTruthy();
    const home = plan.home!;
    const space = [...registry.spaces.values()].find(s => s.spaceId === home.position.spaceId)!;
    for (const thing of space.roomPlan!.things!)
      expect(recipes.has(thing.object.replace('object:', 'item:')), thing.object).toBe(true);
    const map = hearthInteriorCollision(registry, space.spaceId)!;
    const entry = site(space.spaceId, home.enter.toTileX, home.enter.toTileY);
    const exit = site(space.spaceId, home.exit.fromTileX, home.exit.fromTileY);
    expect(route(map, entry, home.position).length).toBeGreaterThan(0);
    expect(route(map, home.position, exit).length).toBeGreaterThan(0);
    expect(plan.sites!.meal.some(end => route(map, home.position, end).length)).toBe(true);
    if (plan.post.spaceId) expect(route(map, home.position, plan.post).length).toBeGreaterThan(0);
    expect(runtimeSpacePortalPlans(registry).some(p => p.runtimeId === Number(home.enter.runtimeId))).toBe(true);
  }
});

it('clears only the generated iron on the shop step, even when saves allocate the same id elsewhere', () => {
  const iron = { id: 2000000036, kind: 'ore_iron', spawnSiteId: 300828, tileX: 475, tileY: 361, spaceId: 0 };
  const base = yardClearance({});
  for (const change of [{ tileX: 271, tileY: 483 }, { spawnSiteId: 1 }, { spaceId: 1 }, { kind: 'ore_copper' }])
    expect(yardClearance({ world_resource: [{ ...iron, ...change }] })).toEqual(base);
  expect(yardClearance({ world_resource: [iron] })).toEqual(new Set([...base, String(iron.id)]));
});

const file = process.env.ORCHARD_FERRY_MAP;
it.skipIf(!file)('walks the two freight directions with mature resources and reaches every door and outdoor post', () => {
  const { map, water } = islandCollision(file!);
  const ground: CollisionMap = residentGround(registry, map, () => water);
  const ferry = rentalFerry(registry)!;
  const { yard, trail } = group.freight!;
  const first = site(0, yard.tileX, yard.tileY);
  for (const { plan } of roster) {
    const home = plan.home!;
    const door = site(0, home.enter.fromTileX, home.enter.fromTileY);
    const exit = site(0, home.exit.toTileX, home.exit.toTileY);
    const work = plan.post.spaceId ? first : plan.post;
    expect(positionCollides(door, ground), plan.role).toBe(false);
    expect(route(ground, exit, work).length, plan.role).toBeGreaterThan(0);
    expect(route(ground, work, door).length, plan.role).toBeGreaterThan(0);
  }
  for (const legs of [[ferry.outbound.to, ...trail, first], [first, ...trail.slice().reverse(), ferry.inbound.from],
    [ferry.inbound.to, ferry.outbound.from]]) {
    for (const [i, a] of legs.slice(0, -1).entries())
      expect(route(ground, a, legs[i + 1]!).length, JSON.stringify([a, legs[i + 1]])).toBeGreaterThan(0);
  }
  // No mount, bonuses or sprint. The fixed ferry is on demand, with no
  // departure timer. Exercise its real approach and landing checks at each end.
  const network = runtimeHearthFerryNetwork(registry)!;
  const plain = footPermille(travelPace(registry), { running: null, low: false });
  const seconds = [];
  for (const legs of [[ferry.inbound.to, ferry.outbound.from], [ferry.outbound.to, ...trail, first],
    [first, ...trail.slice().reverse(), ferry.inbound.from]]) {
    let player: PlayerState = { position: legs[0]!, facing: 'down', moving: false, location: 'estate' };
    let steps = 0;
    for (const [i, a] of legs.slice(0, -1).entries()) {
      for (const goal of route(ground, a, legs[i + 1]!)) {
        for (;;) {
          const dx = goal.x - player.position.x, dy = goal.y - player.position.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) <= 8) break;
          const direction = Math.abs(dx) > Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down';
          let next = movePlayerAtSpeedPermille(player, direction, ground, plain);
          // Whole steps can put a foot just off a turn. Walk round the corner
          // with the same inputs a player has, without snapping to the route.
          if (next.position.x === player.position.x && next.position.y === player.position.y) {
            const sides = Math.abs(dx) > Math.abs(dy) ? ['up', 'down'] as const : ['left', 'right'] as const;
            for (const side of sides) {
              const step = movePlayerAtSpeedPermille(player, side, ground, plain);
              const beyond = movePlayerAtSpeedPermille(step, direction, ground, plain);
              if (step.position.x !== beyond.position.x || step.position.y !== beyond.position.y) {
                next = step;
                break;
              }
            }
          }
          if (next.position.x === player.position.x && next.position.y === player.position.y || ++steps > 18000)
            throw Error('Cannot reach ' + JSON.stringify(goal) + ' from ' + JSON.stringify(player.position));
          player = next;
        }
      }
    }
    const dock = [...network.byId.values()].find(d => present(legs.at(-1)!, site(0, d.threshold.tileX, d.threshold.tileY)));
    if (dock) {
      expect(hearthFerryApproachClear(player.position, dock, ground)).toBe(true);
      const dest = [...network.byId.values()].find(d => d !== dock && !d.dangerous)!;
      expect(hearthFerryLanding(dest, ground, () => true)).toMatchObject(dest.arrival);
    }
    seconds.push(steps / (AUTHORITY_HZ * SIM_STEPS_PER_AUTHORITY_TICK));
  }
  if (process.env.ORCHARD_AUTHORITY_BENCH) console.log('Unassisted walk in seconds', seconds);
  // Even a visitor starting at the harbour can go both ways within a single lease.
  expect(seconds.reduce((n, t) => n + t, 0)).toBeLessThan(480);
  // Walk the actual state machine too. A valid list of paths alone does not prove
  // the porter picks the next waypoint after the ferry or a saved mid-trip goal.
  const plan = roster.find(r => r.member.id === group.freight!.porter)!.plan;
  const portals = runtimeSpacePortalPlans(registry);
  const lookup = (id: number) => {
    const door = portals.find(p => p.runtimeId === id);
    return door ? { ...door, fromSpace: door.fromSpaceId, toSpace: door.toSpaceId } : null;
  };
  const maps = (id: number) => id ? hearthInteriorCollision(registry, id) : ground;
  const hooks = { ferry, stride: residentStride(registry) };
  for (const [origin, post] of [[first, ferry.inbound.to], [ferry.inbound.to, first]] as const) {
    let npc: Parameters<typeof residentStep>[1] = { ...origin, id: plan.id, health: 100,
      facing: plan.facing, moving: false, wanderDirection: 'idle' };
    let routine = newRoutine(plan.id);
    for (let i = 0; i < AUTHORITY_HZ * 180 && !present(npc, post); i++) {
      if (i === 300) routine = JSON.parse(JSON.stringify(routine));
      const now = plan.start + i;
      npc = { ...npc, ...residentStep({ ...plan, post, trail }, npc, routine,
        now, now, false, lookup, maps, () => true, 1, hooks) };
    }
    expect(npc).toMatchObject(post);
  }
}, 180000);
