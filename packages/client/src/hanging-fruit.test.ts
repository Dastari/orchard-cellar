import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { fallenFruitPlace } from '@orchard/sim/orchard-harvest';
import { fallingFruit, FRUIT_FALL_TICKS, hangingFruitPoints } from './hanging-fruit.js';

const harvest = bootstrapContentRegistry().resources.get('resource:tree_apple')!.fruitHarvest!;
const tree = { kind: 'tree_apple', tileX: 5, tileY: 5, depleted: false, health: 3, growthStage: 3 };

describe('fruit on a tree', () => {
  it('draws one point for each fruit and takes the last one away first', () => {
    const points = (steps: bigint) => hangingFruitPoints({ ...tree, fruitReadyAtTick: steps * 9_000n }, harvest, 0n, 0, 0, 53);
    expect(points(0n)).toHaveLength(6);
    for (let taken = 1; taken <= 6; taken += 1) expect(points(BigInt(taken))).toEqual(points(0n).slice(0, 6 - taken));
    expect(hangingFruitPoints({ ...tree, depleted: true }, harvest, 0n, 0, 0, 53)).toEqual([]);
  });
  it('moves with the crown: more the higher it hangs', () => {
    const still = hangingFruitPoints(tree, harvest, 0n, 0, 0, 53), bent = hangingFruitPoints(tree, harvest, 0n, 2, 0, 53);
    bent.forEach(([x, y], index) => { expect(x - still[index]![0]).toBeCloseTo(-2 * still[index]![1] / 53); expect(y).toBe(still[index]![1]); });
  });
  it('falls from its place, bounces once and lies still', () => {
    for (let index = 0; index < 6; index += 1) {
      const place = fallenFruitPlace(5, 5, index), way = Array.from({ length: FRUIT_FALL_TICKS }, (_, age) => fallingFruit(tree, place.x, place.y, age)!);
      const [hangX, hangY] = hangingFruitPoints(tree, harvest, 0n, 0, 0, 53)[index]!;
      expect(place.x / 16 - 88 + way[0]!.x).toBeCloseTo(hangX);
      expect(place.y / 16 - 96 - way[0]!.height).toBeCloseTo(hangY);
      for (let age = 1; age < 8; age += 1) expect(way[age]!.height).toBeLessThan(way[age - 1]!.height);
      expect(way[8]!.height).toBe(0);
      expect(Math.max(...way.slice(8).map(({ height }) => height))).toBeCloseTo(4);
      expect(fallingFruit(tree, place.x, place.y, FRUIT_FALL_TICKS)).toBeNull();
      // A fruit that somebody dropped elsewhere does not come from the tree.
      expect(fallingFruit(tree, place.x + 1, place.y, 0)).toBeNull();
    }
  });
});
