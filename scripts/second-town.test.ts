import { authoredNpcRowPlan } from '../packages/world/src/behaviour/npc.js';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY,
  HEARTH_DELVE_APPROACH,
  STREETLAMP_DEFINITION,
  TILE_SIZE_FIXED,
  bootstrapContentRegistry,
  compileMapDocument,
  dayProgressAtClockTime,
  hearthInteriorCollision,
  mapStreetlampPlans,
  parseMapDocumentV3,
  positionCollides,
  resolveObjectLight,
  runtimeHearthFerryNetwork,
  serializeMapDocumentV3,
  streetlampState,
  terrainDocumentForMapV3,
  type CollisionMap,
  type CollisionObstacle,
} from '@orchard/sim';
import {
  compiledLiveIslandRuntime,
  generatedSurvivalResources,
} from '../packages/studio/src/world-chunks/compiled-island.js';
import { generateSurvivalProceduralDecorations } from '../packages/sim/src/survival-world.js';
import {
  survivalDecorationObstacle,
  survivalResourceBlocksMovement,
  survivalResourceObstacle,
} from '../packages/sim/src/survival-rules.js';
import { secondTownCandidate } from '../packages/sim/src/living/second-town.js';
import { runtimeSuppressesGeneratedResource } from '../packages/world/src/content/live-island-composition.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { compileTownRoster } from '../packages/world/src/town-authority.js';
import { site, route } from '../packages/world/src/resident-route.js';
import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { reviewTown, verifyTownPackage } from '../packages/studio/src/tools/living-world/publication.js';
import {
  YARROW_EDIT_BOUNDS,
  YARROW_GENERATED_SUPPRESSIONS,
  candidateMap,
  candidateRegistry,
} from './second-town.js';

const registry = candidateRegistry();
const pkg = secondTownCandidate(registry);
const [compiled] = compileTownRoster(registry, pkg);

function solidTileObstacle(tileX: number, tileY: number): CollisionObstacle {
  const left = tileX * TILE_SIZE_FIXED;
  const top = tileY * TILE_SIZE_FIXED;
  return { left, top, right: left + TILE_SIZE_FIXED - 1, bottom: top + TILE_SIZE_FIXED - 1 };
}

it('adds two distinct staffed homes without moving any legacy worker or quest', () => {
  const original = bootstrapContentRegistry();
  expect(() => secondTownCandidate(original)).toThrow(/Yarrow/);
  const legacy = residentRoster(original);
  expect(legacy).toHaveLength(30);
  expect(residentRoster(registry)).toEqual(legacy);
  expect(registry.quests).toEqual(original.quests);
  for (const [id, actor] of original.npcs) expect(registry.npcs.get(id)).toEqual(actor);
  // Two spaces with one number would be neither: the rooms of the second town keep theirs, and new places take others.
  const numbers = [...registry.spaces.values()].map(({ spaceId }) => spaceId);
  expect(numbers.filter((id, at) => numbers.indexOf(id) !== at)).toEqual([]);
  const review = reviewTown(registry, decode(JSON.stringify(pkg)), 0, null);
  const verified = verifyTownPackage(registry, 'yarrow-fold', JSON.parse(review.raw), null, []);
  expect(verified.notes).toContain('2 coverage intervals for 2 shifts');
  const staff = compiled!.roster(compiled!.jobs[1]!.job.start, () => true);
  expect(staff).toHaveLength(2);
  expect(new Set([...legacy, ...staff.map((s) => s.plan)].map((p) => p.id)).size).toBe(32);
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
  'validates bounded map delta, routes, Delve, legacy homes, mature trees, lighting, and retained obstructions',
  () => {
    const raw = readFileSync(fixture!, 'utf8');
    const original = parseMapDocumentV3(raw);
    const doc = candidateMap(raw);
    const inBounds = (tileX: number, tileY: number) =>
      tileX >= YARROW_EDIT_BOUNDS.minX &&
      tileX <= YARROW_EDIT_BOUNDS.maxX &&
      tileY >= YARROW_EDIT_BOUNDS.minY &&
      tileY <= YARROW_EDIT_BOUNDS.maxY;

    // 1. Bounded map delta: only Yarrow cells (over grass), objects, and suppressions change.
    const yarrowObjects = doc.objects.filter((o) => o.id.startsWith('yarrow-'));
    expect(
      yarrowObjects
        .filter((o) => o.id === 'yarrow-barn' || o.id === 'yarrow-general-store')
        .map((o) => o.id)
        .sort(),
    ).toEqual(['yarrow-barn', 'yarrow-general-store']);
    for (const obj of yarrowObjects) {
      expect(inBounds(obj.tileX, obj.tileY), obj.id).toBe(true);
    }

    const originalTerrain = compileMapDocument(terrainDocumentForMapV3(original));
    const addedCells = Object.keys(doc.cells).filter((k) => !(k in original.cells));
    expect(addedCells.length).toBeGreaterThan(0);
    for (const key of addedCells) {
      const [x, y] = key.split(',').map(Number) as [number, number];
      expect(inBounds(x, y), key).toBe(true);
      expect(originalTerrain.surfaces[y * originalTerrain.width + x], key).toBe('grass');
    }

    const originalSuppressions = new Set(original.generatedSuppressions);
    expect(doc.generatedSuppressions.filter((id) => !originalSuppressions.has(id)).sort()).toEqual(
      [...YARROW_GENERATED_SUPPRESSIONS].sort(),
    );
    expect({
      ...doc,
      cells: Object.fromEntries(Object.entries(doc.cells).filter(([k]) => k in original.cells)),
      objects: doc.objects.filter((o) => !yarrowObjects.includes(o)),
      generatedSuppressions: doc.generatedSuppressions.filter((id) => originalSuppressions.has(id)),
    }).toEqual(original);

    // 2. Streetlamps & night lighting contract (schedule + unobstructed bulb clearance).
    const baseLamps = mapStreetlampPlans(original);
    const patchedLamps = mapStreetlampPlans(doc);
    const yarrowLamps = patchedLamps.filter((l) => l.objectId.startsWith('yarrow-'));
    expect(patchedLamps.length).toBe(baseLamps.length + yarrowLamps.length);
    expect(yarrowLamps.length).toBeGreaterThanOrEqual(5);

    const lampDef = registry.objects.get(STREETLAMP_DEFINITION);
    expect(lampDef?.components.light).toBeTruthy();
    const middayTick = BigInt(Math.round(dayProgressAtClockTime(12) * AUTHORITY_TICKS_PER_DAY));
    const midnightTick = BigInt(Math.round(dayProgressAtClockTime(0) * AUTHORITY_TICKS_PER_DAY));
    expect(streetlampState('{}', middayTick).lit).toBe(false);
    expect(streetlampState('{}', midnightTick).lit).toBe(true);
    const litLight = resolveObjectLight(lampDef!.components.light!, { lit: true });
    expect(litLight.enabled).toBe(true);
    const offsetY = litLight.offsetY ?? 0;
    const buildingSolidTiles = new Set<string>();
    for (const id of ['yarrow-barn', 'yarrow-general-store']) {
      const b = doc.objects.find((o) => o.id === id)!;
      const prefab = doc.prefabs.find((p) => p.id === b.prefabId)!;
      const left = b.tileX - prefab.pivot.tileX;
      const top = b.tileY - prefab.pivot.tileY;
      for (const cell of prefab.cells) {
        if (cell.collisionMask) buildingSolidTiles.add(`${left + cell.tileX},${top + cell.tileY}`);
      }
    }
    for (const lamp of yarrowLamps) {
      const bulbTileY = Math.floor(((lamp.tileY + 1) * 16 + offsetY) / 16);
      expect(buildingSolidTiles.has(`${lamp.tileX},${bulbTileY}`), lamp.objectId).toBe(false);
    }

    // 3. Publication collision + unsuppressed mature trees & decorations.
    const island = compiledLiveIslandRuntime(
      { revision: doc.revision, contentHash: 'yarrow-test', documentJson: serializeMapDocumentV3(doc) },
      registry,
    )!;
    expect(island).toBeTruthy();
    const suppressed = new Set(doc.generatedSuppressions);
    const trees = generatedSurvivalResources(registry);
    for (const [id, kind, tileX, tileY] of [
      [297486, 'tree_spruce', 461, 357],
      [298316, 'tree_oak', 459, 358],
      [300827, 'tree_birch', 474, 361],
    ] as const) {
      expect(trees.find((r) => r.id === id)).toMatchObject({ kind, tileX, tileY });
      expect(runtimeSuppressesGeneratedResource(island, BigInt(id))).toBe(true);
    }
    const activeResources = trees.filter((r) => !runtimeSuppressesGeneratedResource(island, BigInt(r.id)));
    // Framing mature woodland trees remain preserved.
    for (const id of [295825, 298323, 301642, 304975, 304982, 302498]) {
      expect(activeResources.some((r) => r.id === id), `tree ${id}`).toBe(true);
    }
    const activeDecor = generateSurvivalProceduralDecorations(doc.provenance.generatorSeed!, registry).filter(
      (o) => ![String(o.id), 'decoration-' + o.id, 'decoration:' + o.id].some((id) => suppressed.has(id)),
    );
    const fresh: CollisionMap = {
      ...island.ground,
      obstacles: [
        ...(island.ground.obstacles ?? []),
        ...activeResources
          .filter((r) => survivalResourceBlocksMovement(r.kind, registry))
          .map((r) => survivalResourceObstacle(r.kind, r.tileX, r.tileY, registry)),
        ...activeDecor.map((o) => survivalDecorationObstacle(o, 'ground', registry)).filter((o) => o !== null),
      ],
    };

    // 4. Exterior routes, Delve approach, doorway clearances, and migration walk spots.
    const trail = site(0, 464, 365);
    const network = runtimeHearthFerryNetwork(registry)!;
    const orchard = network.byId.get('orchard')!;
    const delveReturn = site(0, HEARTH_DELVE_APPROACH.return.tileX, HEARTH_DELVE_APPROACH.return.tileY);
    const delveThreshold = site(0, HEARTH_DELVE_APPROACH.threshold.tileX, HEARTH_DELVE_APPROACH.threshold.tileY);
    const checkpoints = [
      site(0, orchard.arrival.tileX, orchard.arrival.tileY),
      // This fixture pins the December 18 island by hash. Keep its reviewed route
      // through the town with it. Later islands use a different Delve trail (BUG-274).
      site(0, 406, 305),
      site(0, 429, 305),
      site(0, 429, 351),
      trail,
      site(0, 485, 365),
      site(0, 511, 375),
      site(0, 511, 418),
      delveReturn,
      delveThreshold,
    ];
    const checkRoutes = (world: CollisionMap) => {
      for (let i = 1; i < checkpoints.length; i++) {
        expect(route(world, checkpoints[i - 1]!, checkpoints[i]!).length, `outward leg ${i}`).toBeGreaterThan(0);
        expect(route(world, checkpoints[i]!, checkpoints[i - 1]!).length, `return leg ${i}`).toBeGreaterThan(0);
      }
      for (const { plan } of compiled!.roster(0, () => true)) {
        const { enter, exit } = plan.home!;
        const door = site(0, enter.fromTileX, enter.fromTileY);
        const landing = site(0, exit.toTileX, exit.toTileY);
        const walkSouth = site(0, enter.fromTileX, enter.fromTileY + 2);
        const visitEast = site(0, enter.fromTileX + 3, enter.fromTileY + 2);
        for (let x = enter.fromTileX - 1; x <= enter.fromTileX + 1; x++) {
          for (let y = enter.fromTileY; y <= enter.fromTileY + 2; y++) {
            expect(positionCollides(site(0, x, y), world), `clearance ${x},${y}`).toBe(false);
          }
        }
        for (const point of [door, landing, walkSouth, visitEast, trail])
          expect(positionCollides(point, world), JSON.stringify(point)).toBe(false);
        expect(route(world, trail, door).length).toBeGreaterThan(0);
        expect(route(world, landing, trail).length).toBeGreaterThan(0);
        expect(route(world, landing, visitEast).length).toBeGreaterThan(0);
      }
    };
    checkRoutes(island.ground);
    checkRoutes(fresh);

    // 5. Every exterior doorway and landing of the archive (spaces.json at bca1d920).
    // Later buildings have no doors on this island. Each original landing is one tile south.
    const doors = [
      ['barn', 117, 454], ['carpenter', 149, 405], ['furnisher', 164, 422], ['garden_cottage', 123, 379],
      ['general_store', 191, 402], ['greenhouse', 142, 454], ['guild', 179, 382], ['inn', 165, 390],
      ['orchard_cottage', 112, 427], ['smith', 187, 425],
    ] as const;
    for (const [home, x, y] of doors) {
      expect(positionCollides(site(0, x, y), fresh), home + ' door').toBe(false);
      expect(positionCollides(site(0, x, y + 1), fresh), home + ' landing').toBe(false);
    }

    // 6. Retained-obstruction fixture: compatible side-yard builds pass, blocking builds fail detection.
    const retainedCompatible: CollisionMap = {
      ...fresh,
      obstacles: [
        ...(fresh.obstacles ?? []),
        solidTileObstacle(454, 364),
        solidTileObstacle(464, 367),
        solidTileObstacle(481, 359),
      ],
    };
    checkRoutes(retainedCompatible);

    const retainedBlocked: CollisionMap = {
      ...fresh,
      obstacles: [...(fresh.obstacles ?? []), solidTileObstacle(474, 362), solidTileObstacle(485, 365)],
    };
    expect(positionCollides(site(0, 474, 362), retainedBlocked)).toBe(true);
    expect(route(retainedBlocked, trail, site(0, 474, 362))).toHaveLength(0);
    expect(route(retainedBlocked, trail, site(0, 485, 365))).toHaveLength(0);
  },
  60000,
);
