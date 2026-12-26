import { createClientCollisionMap } from './collision.js';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { cellarCave, farmCaveScenery, CAVE_WATER, farmCaveCellAt } from '@orchard/sim/cave-systems';
import { instanceSpaceDefinitionFor } from '@orchard/sim/spaces';
import { spaceTerrain, terrainWithCellarExcavations } from './space-terrain.js';
import { cellarExposedWallAt } from './terrain-sampling.js';
import { delveGroundLayers } from './delve-ground.js';

const cellar = (caveSeed: number) => spaceTerrain(instanceSpaceDefinitionFor(30_001, {
  spaceId: 10_000, residenceSpaceId: 30_000, caveSeed,
})!, 95, 1);

it('keeps the seed-to-layout mapping of saved farms, including water and the passage', () => {
  const layouts = [1, 2, 3, 7, 22, 0xffff_ffff].map(seed => {
    const farm = cellarCave(seed)!;
    const { originX, originY, passage, cave: { size, tiles } } = farm;
    return [originX, originY, passage, size, createHash('sha256').update(tiles).digest('hex')];
  });
  expect(createHash('sha256').update(JSON.stringify(layouts)).digest('hex')).toBe('f2403cf7c181bbd6d1aff7201508970561592b012108e00ec785b1ab39612ad6');
});

it.each([2, 22])('draws shallow water and opens a whole wall cell without changing the old cellar, seed %i', seed => {
  const legacy = cellar(0), terrain = cellar(seed);
  const index = (x: number, y: number) => y * terrain.width + x;
  expect(legacy.blocked[index(512, 524)]).toBe(1);
  expect(terrain.blocked[index(512, 524)]).toBe(0);
  const farm = cellarCave(seed)!;
  expect(createClientCollisionMap(legacy, []).obstacles).toEqual([]);
  expect(createClientCollisionMap(terrain, []).obstacles).toEqual(farmCaveScenery(farm).obstacles);
  const stream = farm.cave.tiles.indexOf(CAVE_WATER);
  const x = farm.originX + stream % farm.cave.width, y = farm.originY + Math.floor(stream / farm.cave.width);
  expect(farmCaveCellAt(farm, x, y)).toBe(CAVE_WATER);
  expect(terrain.blocked[index(x, y)]).toBe(0);
  expect(terrain.terrainPlaneBlocked?.[index(x, y)]).toBe(0);
  expect(delveGroundLayers(terrain, terrain.delveGround!, x, y).some(layer => layer.asset === 'tile_delve_cave_shallow')).toBe(true);
  expect(cellarExposedWallAt(terrain, 511, 525)).toBe(true);
  const open = terrainWithCellarExcavations(terrain, [{ tileX: 510, tileY: 524 }], 1);
  expect(cellarExposedWallAt(open, 511, 525)).toBe(false);
  expect(cellarExposedWallAt(open, 509, 525)).toBe(true);
  expect(open.delveGround).toBe(terrain.delveGround);
  expect(cellar(0)).toBe(legacy);
  expect(cellar(seed).blocked[index(511, 525)]).toBe(1);
});
