import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';
import { resolveResourceHitLoot } from './behaviour/handlers/loot.js';
import {
  fallenFruitIndex, fallenFruitPlace, fruitTaken, fruitYield, HANGING_FRUIT_MAXIMUM, hangingFruit, nextFruitTick, orchardFruitStatus, orchardHarvestResult,
} from './orchard-harvest.js';
import { fruitSeedChanceBps } from './fruit-seeds.js';
import { AUTHORITY_TICKS_PER_DAY } from './time.js';
import { TILE_SIZE_FIXED } from './state.js';
const registry = bootstrapContentRegistry();
const tree = { kind: 'tree_apple', tileX: 5, tileY: 5, depleted: false, health: 3, growthStage: 3 };
const harvest = registry.resources.get('resource:tree_apple')!.fruitHarvest!, step = 9_000n;

describe('orchard fruit state and source content', () => {
  it('treats old live mature rows as ready and old saplings/stumps as unavailable', () => {
    expect(orchardFruitStatus(tree, harvest, 0n)).toBe('ok');
    expect(orchardFruitStatus({ ...tree, growthStage: 1 }, harvest, 0n)).toBe('tree_immature');
    expect(orchardFruitStatus({ ...tree, depleted: true }, harvest, 0n)).toBe('depleted');
    expect(orchardFruitStatus({ ...tree, health: 0 }, harvest, 0n)).toBe('depleted');
  });
  it('counts the fruit from the one time in the row, also in rows from before', () => {
    const at = (ready: bigint, now: bigint) => hangingFruit({ ...tree, fruitReadyAtTick: ready }, harvest, now);
    expect(hangingFruit(tree, harvest, 0n)).toBe(HANGING_FRUIT_MAXIMUM);
    expect([at(0n, 100n), at(100n, 100n), at(101n, 100n)]).toEqual([6, 6, 5]);
    // A tree picked under the old rule waits a day at most: two places are empty.
    expect(at(100n + BigInt(AUTHORITY_TICKS_PER_DAY), 100n)).toBe(4);
    expect([at(100n + 5n * step, 100n), at(101n + 5n * step, 100n), at(100n + 900n * step, 100n)]).toEqual([1, 0, 0]);
    expect(hangingFruit({ ...tree, growthStage: 2 }, harvest, 0n)).toBe(0);
    expect(hangingFruit({ ...tree, depleted: true }, harvest, 0n)).toBe(0);
  });
  it('gives one fruit at a time and one more every half day', () => {
    let row = { ...tree, fruitReadyAtTick: 0n, activationOrdinal: 7 };
    const now = 1_000n;
    for (let left = 5; left >= 0; left -= 1) {
      row = fruitTaken(row, harvest, now, 1);
      expect(hangingFruit(row, harvest, now)).toBe(left);
      expect(orchardFruitStatus(row, harvest, now)).toBe(left > 0 ? 'ok' : 'fruit_ripening');
    }
    expect(row.activationOrdinal).toBe(13);
    for (let ripe = 1; ripe <= 6; ripe += 1) {
      const due = now + BigInt(ripe) * step;
      expect(nextFruitTick(row, harvest, due - 1n)).toBe(due);
      expect([hangingFruit(row, harvest, due - 1n), hangingFruit(row, harvest, due)]).toEqual([ripe - 1, ripe]);
    }
    expect(nextFruitTick(row, harvest, now + 6n * step)).toBeNull();
    // Picking does not set back the one that is on its way.
    const half = fruitTaken({ ...row, fruitReadyAtTick: now + step }, harvest, now + step / 2n, 1);
    expect(nextFruitTick(half, harvest, now + step / 2n)).toBe(now + step);
    // All at once is the same as one by one.
    expect(fruitTaken({ ...tree, fruitReadyAtTick: 0n, activationOrdinal: 7 }, harvest, now, 6)).toEqual(row);
  });
  it('keeps the seeds of a day whatever way its fruit is taken', () => {
    const days = 20_000, chance = fruitSeedChanceBps(3) / 10_000;
    const seeds = (count: number) => {
      let found = 0;
      for (let ordinal = 0; ordinal < days * harvest.quantity; ordinal += count) {
        found += fruitYield(registry, { id: 4n, kind: 'tree_apple', activationOrdinal: ordinal }, harvest, count, { grafting: false, orchardSeedSaver: 3 }, 42).seed?.quantity ?? 0;
      }
      return found;
    };
    expect(seeds(1)).toBe(seeds(4));
    expect(Math.abs(seeds(1) / days - chance)).toBeLessThan(0.02);
  });
  it('lays each fallen fruit in front of the trunk, in a place of its own', () => {
    const places = Array.from({ length: HANGING_FRUIT_MAXIMUM }, (_, index) => fallenFruitPlace(5, 5, index));
    places.forEach((place, index) => {
      expect(fallenFruitIndex(5, 5, place.x, place.y)).toBe(index);
      expect(place.y).toBeGreaterThan(6 * TILE_SIZE_FIXED);
      for (const other of places.slice(0, index)) expect(Math.hypot(place.x - other.x, place.y - other.y)).toBeGreaterThan(8 * 16);
    });
    expect(fallenFruitIndex(6, 5, places[0]!.x, places[0]!.y)).toBeNull();
  });
  it('limits picking to authored fruit and normal pickup reach', () => {
    expect(orchardHarvestResult(registry, tree, 5.5 * TILE_SIZE_FIXED, 6.5 * TILE_SIZE_FIXED, 0n)).toBe('ok');
    expect(orchardHarvestResult(registry, tree, 0, 0, 0n)).toBe('out_of_range');
    expect(orchardHarvestResult(registry, { ...tree, kind: 'tree_oak' }, 0, 0, 0n)).toBe('not_gatherable');
  });
  it('authors all four picking outputs while destructive source loot yields only forestry materials', () => {
    for (const fruit of ['apple', 'pear', 'peach', 'cherry']) {
      expect(registry.resources.get(`resource:tree_${fruit}`)?.fruitHarvest)
        .toEqual({ item: `item:${fruit}`, quantity: 2, cooldownTicks: AUTHORITY_TICKS_PER_DAY });
      expect(resolveResourceHitLoot(registry.loots, `tree_${fruit}`, 0, 3))
        .toEqual([{ itemKind: 'wood', quantity: 3 }, { itemKind: 'bark', quantity: 2 }]);
    }
  });
  it('rejects zero duration, nonfruit, missing and retired harvest references', () => {
    for (const fruitHarvest of [
      { item: 'item:apple', quantity: 2, cooldownTicks: 0 },
      { item: 'item:apple', quantity: 0, cooldownTicks: 18000 },
      { item: 'invalid', quantity: 2, cooldownTicks: 18000 },
      { item: 'item:wood', quantity: 2, cooldownTicks: 18000 },
      { item: 'item:missing_fruit', quantity: 2, cooldownTicks: 18000 },
    ]) {
      const rows = bootstrapContentRows().map(row => row.id === 'resource:tree_apple'
        ? { ...row, json: { ...JSON.parse(row.json as string), fruitHarvest } } : row);
      expect(buildContentRegistry(rows).report.valid).toBe(false);
    }
    const rows = bootstrapContentRows().map(row => row.id === 'item:apple'
      ? { ...row, json: { ...JSON.parse(row.json as string), retired: true } } : row);
    expect(buildContentRegistry(rows).report.valid).toBe(false);
  });
});
