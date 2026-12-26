import { expect, it } from 'vitest';
import {
  AUTHORITY_HZ, bootstrapContentRegistry, hearthInteriorCollision, positionCollides, runtimeSpacePortalPlans,
  type CollisionMap,
} from '@orchard/sim';
import { ferryTownPackage } from '../packages/sim/src/living/ferry-town.js';
import { compileTownRoster, checkAdditionalTowns } from '../packages/world/src/town-authority.js';
import { newRoutine, residentStep, residentStride } from '../packages/world/src/residents.js';
import { present, residentGround, route, site } from '../packages/world/src/resident-route.js';
import { rentalFerry } from '../packages/world/src/resident-housing.js';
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
