import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, HEARTH_COMBAT_REGIONS, HEARTH_ISLANDS, mapRegionAt, mapRegionWarnings, parseMapRegions, runtimeHearthFerryNetwork, SURVIVAL_WORLD_SIZE } from '../packages/sim/src/index.js';

const regions = parseMapRegions(JSON.parse(readFileSync(new URL('./map-regions/regions.json', import.meta.url), 'utf8')), SURVIVAL_WORLD_SIZE, SURVIVAL_WORLD_SIZE);

describe('the first painting of the regions', () => {
  it('names three islands, and every region belongs to one', () => {
    expect(regions.filter(({ kind }) => kind === 'island').map(({ id }) => id)).toEqual(['cinderwake', 'main-island', 'willowharbour']);
    expect(regions.filter(({ kind, parentId }) => kind === 'region' && parentId === undefined)).toEqual([]);
    expect(mapRegionWarnings(regions, SURVIVAL_WORLD_SIZE, SURVIVAL_WORLD_SIZE, () => false)).toEqual([]);
  });
  it('gives the arrival places of the ferry their own island', () => {
    for (const id of ['willowharbour', 'cinderwake'] as const) {
      const { tileX, tileY } = HEARTH_ISLANDS[id].arrival;
      expect(mapRegionAt(regions, tileX, tileY, 'island')?.id).toBe(id);
    }
  });
  it('names the land the ferry of the main island stops in as the ferry does', () => {
    const { name, threshold, arrival } = runtimeHearthFerryNetwork(bootstrapContentRegistry())!.byId.get('orchard')!;
    for (const { tileX, tileY } of [threshold, arrival]) expect(mapRegionAt(regions, tileX, tileY)?.name).toBe(name);
  });
  it('lets The Landing be the safe ground of Cinderwake: nothing of it lies outside', () => {
    const safe = HEARTH_COMBAT_REGIONS.find(({ policy, minX }) => policy === 'sanctuary' && minX > 600)!;
    for (let y = 48; y < 240; y++) for (let x = 608; x < 800; x++) {
      if (mapRegionAt(regions, x, y)?.id === 'cinder-landing') expect(x >= safe.minX && x <= safe.maxX && y >= safe.minY && y <= safe.maxY).toBe(true);
    }
  });
});
