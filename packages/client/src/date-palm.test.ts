import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, objectBounds, runtimeResourceDefinition } from '@orchard/sim';
import { fruitTreeForSeed } from '@orchard/sim/fruit-seeds';
import { HANGING_FRUIT_MAXIMUM, hangingFruit } from '@orchard/sim/orchard-harvest';
import { farmStars } from '@orchard/sim/stars';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from '@orchard/sim/time';
import { TREE_ART_NAMES, treeArtName } from '@orchard/engine/tree-art';
import { hangPlaces } from './hanging-fruit.js';

const registry = bootstrapContentRegistry(), palm = runtimeResourceDefinition(registry, { kind: 'tree_date' })!;
const SEASON = AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON;

describe('the date palm', () => {
  it('grows from a seed of the farm shop', () => {
    expect(fruitTreeForSeed(registry, 'date_seed')?.id).toBe('resource:tree_date');
    expect(registry.shops.get('shop:farmer_supplies')!.offers.map(({ item }) => item)).toContain('item:date_seed');
  });

  it('has a picture of its own in every stage, not the one of an oak', () => {
    const stages = (['small', 'medium', 'big'] as const).flatMap(stage => [treeArtName('tree_date', stage), treeArtName('tree_date', stage, true)]);
    expect(stages).toEqual(['tree_cf_date_sapling', 'tree_cf_date_stump_small', 'tree_cf_date_young', 'tree_cf_date_stump_medium', 'tree_cf_date_mature', 'tree_cf_date_stump']);
    for (const name of stages) expect(TREE_ART_NAMES).toContain(name);
    expect(palm.visual.asset).toBe('tree_cf_date_mature');
    expect(objectBounds('tree_cf_date_mature')?.height).toBeGreaterThan(Number(objectBounds('tree_cf_date_young')?.height));
  });

  it('bears in summer and autumn only, and has a place in the crown for each bunch', () => {
    const tree = { kind: 'tree_date', depleted: false, health: 3, growthStage: 3, fruitReadyAtTick: 0n } as unknown as Parameters<typeof hangingFruit>[0];
    const hangs = [0, 1, 2, 3].map(season => hangingFruit(tree, palm.fruitHarvest!, BigInt(SEASON * season + SEASON / 2), 0n));
    expect(hangs).toEqual([0, 6, 6, 0]);
    for (const shape of ['base', 'kind_2']) expect(hangPlaces('tree_date', shape)).toHaveLength(HANGING_FRUIT_MAXIMUM);
    expect(hangPlaces('tree_date', 'base')).not.toEqual(hangPlaces('tree_date', 'kind_2'));
  });

  it('loves the dry lands, and its dates go into a cake', () => {
    expect(farmStars(registry)!.loves.find(({ item }) => item === 'item:date')!.lands).toContain('savanna');
    expect(registry.compiled.recipes['date_cake']!.output).toMatchObject({ itemKind: 'date_cake', quantity: 1 });
  });
});
