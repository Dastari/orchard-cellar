import { pavingFamilyOf, pavingLayers, type PavingCell, type PavingLayer } from '@orchard/sim/paving-ground';
import type { TerrainArray } from './terrain-array.js';
import { terrainContains, terrainIndexAt } from './terrain-index.js';
import { terrainBiomeAt, terrainDecorationHash, terrainElevationAt } from './terrain-sampling.js';

const NONE: readonly PavingLayer[] = [];
const OUTSIDE: PavingCell = { family: null, paving: false, sea: false, elevation: Number.NaN };

/** The paving pictures of one map cell, lowest first; empty where no paving is painted. */
export function pavingLayersAt(terrain: TerrainArray, tileX: number, tileY: number): readonly PavingLayer[] {
  if (terrain.cellParts === undefined || pavingFamilyOf(terrain.cellParts.get(terrainIndexAt(terrain, tileX, tileY))) === null) return NONE;
  return pavingLayers((dx, dy) => {
    const x = tileX + dx, y = tileY + dy;
    if (!terrainContains(terrain, x, y)) return OUTSIDE;
    const biome = terrainBiomeAt(terrain, x, y);
    return { family: pavingFamilyOf(terrain.cellParts!.get(terrainIndexAt(terrain, x, y))), paving: biome === 'paving',
      sea: biome === 'water' || biome === 'freshwater' || biome === 'oasis_water', elevation: terrainElevationAt(terrain, x, y) };
  }, terrainDecorationHash(tileX, tileY));
}
