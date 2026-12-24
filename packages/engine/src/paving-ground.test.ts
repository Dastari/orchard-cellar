import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type CellPart } from '@orchard/sim';
import type { TerrainArray } from './terrain-array.js';
import { pavingLayersAt } from './paving-ground.js';

function biomeCode(name: (typeof SURVIVAL_BIOMES)[number]): number {
  const index = SURVIVAL_BIOMES.indexOf(name);
  if (index < 0) throw new Error(`Unknown biome ${name}`);
  return index;
}

describe('pavingLayersAt', () => {
  it('joins village_deck piers cleanly to freshwater lakes just like sea water', () => {
    const width = 8, height = 8, size = width * height;
    const biomes = new Uint8Array(size).fill(biomeCode('plains'));
    const elevations = new Int16Array(size);
    const cellParts = new Map<number, readonly CellPart[]>();
    for (let y = 1; y <= 6; y += 1) {
      for (let x = 2; x <= 6; x += 1) biomes[y * width + x] = biomeCode('freshwater');
    }
    for (let y = 3; y <= 4; y += 1) {
      for (let x = 2; x <= 4; x += 1) {
        const index = y * width + x;
        biomes[index] = biomeCode('paving');
        cellParts.set(index, [{ slot: 'surface', family: 'village_deck' }]);
      }
    }
    const terrain: TerrainArray = {
      spaceId: 0,
      seed: 1,
      version: 1,
      width,
      height,
      biomes,
      blocked: new Uint8Array(size),
      horseJumpableTerrain: new Uint8Array(size),
      elevations,
      dirtCliffRoles: new Uint8Array(size),
      dirtTerraces: new Uint8Array(size),
      cellParts,
    };
    // A pier tile surrounded by pier planks and freshwater closes cleanly (blob 46 or full variant), never a turf border.
    const edge = pavingLayersAt(terrain, 4, 3);
    expect(edge).toHaveLength(1);
    expect(edge[0]!.assetId).toBe('tile_village_deck');
    expect(edge[0]!.group === 'full' || (edge[0]!.group === 'blob' && edge[0]!.frame === 46)).toBe(true);
  });
});
