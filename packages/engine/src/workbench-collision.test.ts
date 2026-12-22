import { expect, it } from 'vitest';
import { bootstrapContentRegistry, footObstacles } from '@orchard/sim';
import { createClientCollisionMap } from './collision.js';
import type { TerrainArray } from './terrain.js';

it('blocks where the workbench stands across its two tiles, and nothing while it is carried', () => {
  const terrain: TerrainArray = { spaceId: 10, seed: 1, version: 1, width: 20, height: 20,
    blocked: new Uint8Array(400), horseJumpableTerrain: new Uint8Array(400),
    biomes: new Uint8Array(400).fill(1), elevations: new Int16Array(400),
    dirtCliffRoles: new Uint8Array(400), dirtTerraces: new Uint8Array(400) };
  const prepared = { width: 20, height: 20, blocked: terrain.blocked };
  const bench = { kind: 'workbench', tileX: 10, tileY: 10, open: false };
  const collision = createClientCollisionMap(terrain, [], [], 'ground', [bench], new Set(), undefined, bootstrapContentRegistry(), prepared);
  expect(collision.obstacles).toEqual(footObstacles([[-8, -14, 22, 0]], 10, 10));
  expect(createClientCollisionMap(terrain, [], [], 'ground', [{ ...bench, carriedBy: 'player' }],
    new Set(), undefined, bootstrapContentRegistry(), prepared).obstacles).toEqual([]);
});
