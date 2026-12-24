import { describe, expect, it } from 'vitest';
import { farmLandTones } from '@orchard/engine/farm-land-picture';
import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { LAND_GROUNDS, LAND_PATHS, LAND_WATERS, landCarries } from '@orchard/terrain-painter';

/** A land that the painter learns must say what it becomes on a farm; its row belongs in packages/sim/src/farm-land-rules.ts. */
describe('farm land rules and the terrain painter', () => {
  it('has a rule for every ground, water and path the painter knows', () => {
    const kinds = [...LAND_GROUNDS.map(name => `ground:${name}`), ...LAND_WATERS.map(name => `water:${name}`), ...LAND_PATHS.map(name => `path:${name}`)];
    expect(kinds.length).toBeGreaterThan(100);
    expect(kinds.filter(kind => farmLandRule(kind) === null)).toEqual([]);
    // The deed's picture has a list of colours of its own, in packages/engine/src/farm-land-picture.ts.
    expect(kinds.filter(kind => farmLandTones(kind) === null)).toEqual([]);
  });
  it('agrees with the painter on where one can walk', () => {
    for (const water of LAND_WATERS) expect(farmLandRule(`water:${water}`)!.walk, water).toBe(landCarries({ water, path: null }));
    for (const path of LAND_PATHS) expect(farmLandRule(`path:${path}`)!.walk, path).toBe(landCarries({ water: null, path }));
    for (const ground of LAND_GROUNDS) expect(farmLandRule(`ground:${ground}`)!.walk, ground).toBe(true);
  });
});
