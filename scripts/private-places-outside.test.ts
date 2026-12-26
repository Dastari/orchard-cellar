import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { privateLandWithoutWayOut } from '../packages/engine/src/private-land.js';
import { keptIsland } from './willowharbour-village/kept-island.js';

/** The private yards and gardens of the live game, walked on the island as it is kept beside its tools: with its fences, gates and houses. */
const registry = bootstrapContentRegistry(), yards = [...registry.privateAreas.values()].flatMap(area => area.places.flatMap(place => 'land' in place ? [{ area, rows: place.land, ...(place.deck === true ? { deck: true as const } : {}) }] : []));

describe('the private yards and gardens of Willowharbour', () => {
  const map = keptIsland(), { cross, walk } = createIslandWalker(map), stands = (x: number, y: number) => cross(x, y, 0, 0, false) !== null;
  it('let everybody out, whatever fence stands round them', () => {
    expect(yards.map(({ area }) => area.id).sort()).toEqual(['private_area:applewood_orchard', 'private_area:ember_and_iron_yard', 'private_area:foxglove_garden', 'private_area:thread_and_timber_yard']);
    for (const { area, ...land } of yards) expect(privateLandWithoutWayOut(map, land), area.id).toEqual([]);
  });
  it('end a guard\'s way on free ground, from which one gets on', () => {
    for (const { area } of yards) { const { tileX, tileY } = area.out!; expect(stands(tileX, tileY), area.id).toBe(true); expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => walk(tileX, tileY, x!, y!)), area.id).toBe(true); }
  });
  it('would name a yard whose gate is walled up', () => {
    // The orchard has a gate at 104,429 and an opening before the cottage. With both shut nobody in it gets out.
    const orchard = yards.find(({ area }) => area.id === 'private_area:applewood_orchard')!, fence = map.objects.find(({ tileX, tileY }) => tileX === 101 && tileY === 429)!;
    const shut = { ...map, objects: [...map.objects, ...[103, 104, 112, 113, 114].map(tileX => ({ ...fence, id: `shut-${tileX}`, tileX }))] };
    expect(privateLandWithoutWayOut(shut, { rows: orchard.rows }).length).toBeGreaterThan(100);
  });
});
