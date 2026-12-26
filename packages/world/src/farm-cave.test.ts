import { FARM_PLOT } from '@orchard/sim/farm-land-plots';
import { estateSiteCheck } from '@orchard/sim/industrial-layout';
import { farmDoorState, farmVisitRules } from '@orchard/sim/farm-visits';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { createAuthoritySpaceCollisionMap } from './world-rules.js';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const registry = sim.bootstrapContentRegistry();
const home = { spaceId: 10_000, ownerName: 'Oak', sizeTier: sim.FARM_LAND_TIER, residenceSpaceId: 30_000, homeTileX: 98, homeTileY: 103 };
const cellar = home.residenceSpaceId + 1;
const collision = (farm: sim.InstanceSpaceRow, dug: readonly sim.CellarExcavationTile[] = []) =>
  createAuthoritySpaceCollisionMap(registry, cellar, [], [], 'ground', [], farm, dug);

// Exercise the actual world functions without starting a database in the unit suite.
function worldFunction(name: string, services: Record<string, unknown>) {
  const start = source.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(0);
  const code = ts.transpile(source.slice(start, source.indexOf('\n}', start) + 2), { target: ts.ScriptTarget.ES2022 });
  const deps = { ...sim, SenderError: Error, ...services };
  return new Function(...Object.keys(deps), code + '\nreturn ' + name)(...Object.values(deps));
}

const firstIndexRow = (rows: unknown[]) => rows[0] ?? null;
function farmDb(seed: number | null) {
  return {
    homestead: {
      spaceId: { find: (id: number) => id === home.spaceId ? home : null },
      by_residence_space: { filter: (id: number) => id === home.residenceSpaceId ? [home] : [] },
    },
    farm_cave: { spaceId: { find: (id: number) => id === home.spaceId && seed !== null ? { spaceId: id, seed } : null } },
  };
}

it('sends the cave with the cellar the character stands in', () => {
  const view = worldFunction('currentCellarCave', { firstIndexRow });
  const places = new Map([['founder', cellar], ['guest', cellar], ['stranger', 0]]);
  const db = { ...farmDb(22), player_position: { identity: { find: (id: string) => places.has(id) ? { spaceId: places.get(id) } : null } } };
  const read = (sender: string) => view({ db, sender });
  expect(read('founder')).toEqual({ spaceId: home.spaceId, seed: 22 });
  expect(read('guest')).toEqual(read('founder'));
  places.set('guest', home.residenceSpaceId);
  expect(read('guest')).toBeUndefined();
  expect(read('stranger')).toBeUndefined();
  expect(read('absent')).toBeUndefined();
  db.farm_cave = farmDb(null).farm_cave;
  expect(read('founder')).toEqual({ spaceId: home.spaceId, seed: 0 });
  db.homestead.by_residence_space.filter = () => [];
  expect(read('founder')).toBeUndefined();
});

it('keeps every old cellar tile, object, chest, stack and excavation when child spaces are installed again', () => {
  const saved = {
    homestead: [home],
    world_placeable: [
      { id: 91n, spaceId: cellar, kind: 'object:standing_torch', tileX: 510, tileY: 518 },
      { id: 92n, spaceId: cellar, kind: 'object:chest', tileX: 514, tileY: 526 },
    ],
    placeable_container_cell: [{ placeableId: 92n, slot: 2, itemKind: 'stone', quantity: 17 }],
    world_chest: [{ id: 14n, spaceId: cellar, tileX: 512, tileY: 520 }],
    world_chest_slot: [{ chestId: 14n, slot: 2, itemKind: 'stone', quantity: 17 }],
    cellar_excavation: [[512, 524], [512, 526], [514, 526], [515, 529]].map(([x, y]) =>
      ({ spaceId: cellar, tileX: x!, tileY: y!, dugAtTick: 80n })),
  };
  const before = structuredClone(saved);
  const shape = (farm: sim.InstanceSpaceRow) => {
    const map = collision(farm, saved.cellar_excavation);
    return createHash('sha256').update(map.elevations!).update(map.terrainPlaneBlocked!).update(map.blocked).digest('hex');
  };
  const oldShape = shape(home);
  // Captured from the pre-column authority at acbb3857d. Both the old and
  // upgraded paths could otherwise change together and pass this comparison.
  expect(oldShape).toBe('97c261d3f594d019277b26c344658158e896b244a234b5664b312a72cceaf733');
  const upgraded = worldFunction('homesteadForSpace', { firstIndexRow })({ db: farmDb(null) }, cellar);
  const install = worldFunction('installHomesteadChildSpaces', { HOMESTEAD_CHILD_PORTAL_BASE: 100_000_000 });
  install({ db: { ...saved, homestead: { iter: () => [upgraded] },
    space_portal: { id: { find: () => ({}), update: () => undefined } } } });
  expect(upgraded).toEqual(before.homestead[0]);
  expect(saved).toEqual(before);
  expect(shape(upgraded)).toBe(oldShape);
  expect(sim.cellarCave(upgraded.caveSeed)).toBeUndefined();
  expect(sim.instanceSpaceDefinitionFor(cellar, upgraded)?.ambient).toEqual({ r: 100, g: 76, b: 68 });
});

it('draws once when the deed is used and carries the result on the cellar alone', () => {
  const rows: sim.InstanceSpaceRow[] = [];
  let calls = 0;
  const caves: { spaceId: number; seed: number }[] = [];
  const found = worldFunction('foundFarmAt', {
    FARM_PLOT, farmDoorState, farmVisitRules, planFarmAt: () => ({ land: {}, house: { tileX: 98, tileY: 103 }, plot: {}, door: { island: {}, farm: {} } }),
    nextHomesteadSpaceId: () => home.spaceId, nextResidenceSpacePair: () => home.residenceSpaceId,
    contentRegistry: () => registry, accountOf: () => 'owner', chanceNumber: () => { calls++; return 22; },
    farmGrowth: () => [], islandChunks: () => [], writeFarmLand: () => [], farmMarkerMoved: () => undefined,
    installHomesteadChildSpaces: () => undefined,
  });
  const none = { identity: { find: () => null }, id: { find: () => null }, insert: () => undefined };
  found({ db: { player_public: none, world_clock: none, homestead: { insert: (row: sim.InstanceSpaceRow) => rows.push(row) },
    farm_cave: { insert: (row: typeof caves[number]) => caves.push(row) }, farm_plot: none, space_portal: none } }, {}, 45, 82);
  expect(rows).toHaveLength(1);
  expect(caves).toEqual([{ spaceId: home.spaceId, seed: 22 }]);
  const db = farmDb(caves[0]!.seed);
  const lookup = worldFunction('homesteadForSpace', { firstIndexRow });
  for (const id of [home.spaceId, home.residenceSpaceId]) expect(lookup({ db }, id)).toEqual(home);
  const instance = lookup({ db }, cellar);
  const space = sim.instanceSpaceDefinitionFor(cellar, instance)!;
  expect(space.caveSeed).toBe(22);
  expect(space.ambient).toEqual({ r: 21, g: 23, b: 34 });
  const farm = sim.cellarCave(space.caveSeed)!;
  expect(farm.cave.size).toBe('medium');
  const map = collision(instance);
  expect(map.obstacles).toEqual(sim.farmCaveScenery(farm).obstacles);
  const shallow = farm.cave.tiles.indexOf(sim.CAVE_WATER);
  expect(shallow).toBeGreaterThanOrEqual(0);
  const x = farm.originX + shallow % farm.cave.width, y = farm.originY + Math.floor(shallow / farm.cave.width);
  expect(sim.collisionTileIsBlockedAtPlane(map, x, y, 0)).toBe(false);
  expect(sim.collisionTileIsBlockedAtPlane(map, 512, 524, 0)).toBe(false);
  expect(sim.collisionTileIsBlockedAtPlane(map, 510, 524, 0)).toBe(true);
  const opened = collision(instance, [{ tileX: 510, tileY: 524 }]);
  expect(sim.collisionTileIsBlockedAtPlane(opened, 510, 524, 0)).toBe(false);
  expect(calls).toBe(1);
});

it('protects an offline visitor beyond the passage, the ladder landing and the way back', () => {
  const farm = { ...home, caveSeed: 22 };
  const map = collision(farm);
  const closes = worldFunction('closesLastWayOut', {
    homesteadForSpace: () => farm, collisionForSpace: () => map, activeSpaceDefinition: () => sim.instanceSpaceDefinitionFor(cellar, farm),
  });
  const centre = (tile: number) => (tile + .5) * sim.TILE_SIZE_FIXED;
  const sleeper = { identity: 1, x: centre(511), y: centre(537) };
  const absent = { identity: { find: () => null } };
  const ctx = { db: { player_position: { by_chunk: { filter: () => [sleeper] } }, player_public: absent, player_seat: absent, rail_rider: absent,
    space_portal: { by_from_space: { filter: () => [{ kind: 'cellar_exit:Oak', fromTileX: 512, fromTileY: 498 }] } } } };
  const block = (tileX: number, tileY: number) => sim.tileTargetBounds({ tileX, tileY });
  expect(closes(ctx, cellar, [block(512, 525)])).toBe(false);
  expect(closes(ctx, cellar, [block(512, 525), block(513, 525)])).toBe(true);
  expect(closes(ctx, cellar, [block(511, 537)])).toBe(true);
  expect(closes(ctx, cellar, [block(512, 499)])).toBe(true);
});

it.each(['visitor', 'guest', 'worker', 'builder', 'owner'] as const)('honours the farm role for %s underground', role => {
  const farm = { ...home, caveSeed: 22 }, space = sim.instanceSpaceDefinitionFor(cellar, farm)!;
  const allowed = (action: 'excavate' | 'place' | 'build' | 'take_down') =>
    sim.checkSpaceLandAction(registry, { spaceId: cellar, generator: space.generator, home: farm, role, action }).allowed;
  expect(allowed('excavate')).toBe(['worker', 'builder', 'owner'].includes(role));
  expect(allowed('take_down')).toBe(allowed('excavate'));
  expect(allowed('place')).toBe(['builder', 'owner'].includes(role));
  expect(allowed('build')).toBe(allowed('place'));
  const check = estateSiteCheck({ home: farm, spaceId: cellar, buildAllowed: true, role: role === 'visitor' ? null : role,
    excavated: () => false, obstruction: () => null });
  expect(check({ spaceId: cellar, tileX: 511, tileY: 537 })).toBe(allowed('build') ? null : 'permission');
});
