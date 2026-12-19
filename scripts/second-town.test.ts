import { authoredNpcRowPlan } from '../packages/world/src/behaviour/npc.js';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  hearthInteriorCollision,
  compileMapDocument,
  terrainDocumentForMapV3,
  collisionMapForCompiledMapDocument,
  positionCollides,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { generatedSurvivalResources } from '../packages/studio/src/world-chunks/compiled-island.js';
import { survivalResourceBlocksMovement, survivalResourceObstacle } from '../packages/sim/src/survival-rules.js';
import { secondTownCandidate } from '../packages/sim/src/living/second-town.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { compileTownRoster } from '../packages/world/src/town-authority.js';
import { site, route } from '../packages/world/src/resident-route.js';
import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { reviewTown, verifyTownPackage } from '../packages/studio/src/tools/living-world/publication.js';
import { candidateMap, candidateRegistry } from './second-town.js';

const registry = candidateRegistry();
const pkg = secondTownCandidate(registry);
const [compiled] = compileTownRoster(registry, pkg);
it('adds two distinct staffed homes without moving any legacy worker or quest', () => {
  const original = bootstrapContentRegistry();
  expect(() => secondTownCandidate(original)).toThrow(/Yarrow/);
  const legacy = residentRoster(original);
  expect(legacy).toHaveLength(16);
  expect(residentRoster(registry)).toEqual(legacy);
  expect(registry.quests).toEqual(original.quests);
  for (const [id, actor] of original.npcs) expect(registry.npcs.get(id)).toEqual(actor);
  const review = reviewTown(registry, decode(JSON.stringify(pkg)), 0, null);
  const verified = verifyTownPackage(registry, 'yarrow-fold', JSON.parse(review.raw), null, []);
  expect(verified.notes).toContain('2 coverage intervals for 2 shifts');
  const staff = compiled!.roster(compiled!.jobs[1]!.job.start, () => true);
  expect(staff).toHaveLength(2);
  expect(new Set([...legacy, ...staff.map((s) => s.plan)].map((p) => p.id)).size).toBe(18);
  for (const { plan, job } of staff) {
    expect(job).toBeTruthy();
    const home = plan.home!;
    const map = hearthInteriorCollision(registry, home.position.spaceId)!;
    const spawn = authoredNpcRowPlan(registry.npcs.get(plan.definition)!, 0n);
    expect(spawn.spaceId).toBe(home.position.spaceId);
    expect(positionCollides(spawn, map)).toBe(false);
    expect(route(map, spawn, home.position).length).toBeGreaterThan(0);
    const entry = site(home.position.spaceId, home.enter.toTileX, home.enter.toTileY);
    const exit = site(home.position.spaceId, home.exit.fromTileX, home.exit.fromTileY);
    for (const [a, b] of [
      [entry, home.position],
      [home.position, plan.post],
      [plan.post, home.position],
      [home.position, exit],
    ] as const)
      expect(route(map, a, b).length).toBeGreaterThan(0);
  }
});
const fixture = process.env.ORCHARD_RESIDENT_MAP;
it.skipIf(!fixture)(
  'walks both ways between both new doors and the Delve trail on the patched archive',
  () => {
    const doc = candidateMap(readFileSync(fixture!, 'utf8'));
    const suppressed = new Set(doc.generatedSuppressions);
    const trees = generatedSurvivalResources(registry);
    for (const [id, kind, tileX, tileY] of [
      [297486, 'tree_spruce', 461, 357],
      [298316, 'tree_oak', 459, 358],
      [300827, 'tree_birch', 474, 361],
    ] as const) {
      expect(trees.find((r) => r.id === id)).toMatchObject({ kind, tileX, tileY });
      expect(suppressed.has('resource-' + id)).toBe(true);
    }
    const obstacles = trees
      .filter((r) => !suppressed.has('resource-' + r.id) && survivalResourceBlocksMovement(r.kind, registry))
      .map((r) => survivalResourceObstacle(r.kind, r.tileX, r.tileY, registry));
    const map = {
      ...collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(doc))),
      obstacles: [...liveMapObjectCollisionObstacles(doc), ...obstacles],
    };
    const trail = site(0, 464, 365);
    for (const waypoint of [site(0, 429, 351), site(0, 485, 365)]) {
      expect(route(map, waypoint, trail).length).toBeGreaterThan(0);
      expect(route(map, trail, waypoint).length).toBeGreaterThan(0);
    }
    expect(doc.objects.filter((o) => o.id.startsWith('yarrow-'))).toHaveLength(2);
    for (const { plan } of compiled!.roster(0, () => true)) {
      const { enter, exit } = plan.home!;
      const door = site(0, enter.fromTileX, enter.fromTileY);
      const landing = site(0, exit.toTileX, exit.toTileY);
      for (const point of [door, landing, trail])
        expect(positionCollides(point, map), JSON.stringify(point)).toBe(false);
      expect(route(map, trail, door).length).toBeGreaterThan(0);
      expect(route(map, landing, trail).length).toBeGreaterThan(0);
    }
  },
  60000,
);
