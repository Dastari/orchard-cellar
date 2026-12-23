import { describe, expect, it } from 'vitest';
import { fallenFruitPlace } from '@orchard/sim/orchard-harvest';
import { fallingFruit, FRUIT_FALL_TICKS, hangingFruitPoints, hangPlaces } from './hanging-fruit.js';

const tree = { kind: 'tree_apple', tileX: 5, tileY: 5 }, places = hangPlaces('tree_apple', 'base');

describe('fruit on a tree', () => {
  it('hangs at six places of each fruit tree and shape, by its drawing', () => {
    const all = ['apple', 'cherry', 'peach', 'pear'].flatMap(kind => ['base', 'kind_2'].map(shape => hangPlaces(`tree_${kind}`, shape)));
    for (const list of all) expect(list).toHaveLength(6);
    expect(new Set(all.map(list => JSON.stringify(list))).size).toBe(8);
    // A tree of a newer kind has no places of its own yet.
    expect(hangPlaces('tree_plum', 'base')).toHaveLength(6);
  });
  it('draws one point for each fruit and takes the last one away first', () => {
    for (let count = 0; count <= 6; count += 1) expect(hangingFruitPoints(places, count, 0, 0, 53).map(([x, y]) => [x, y + 0])).toEqual(places.slice(0, count));
  });
  it('moves with the crown: more the higher it hangs', () => {
    hangingFruitPoints(places, 6, 2, 0, 53).forEach(([x, y], index) => { expect(x - places[index]![0]).toBeCloseTo(-2 * places[index]![1] / 53); expect(y).toBe(places[index]![1]); });
  });
  it('falls from its place, bounces once and lies still', () => {
    for (let index = 0; index < 6; index += 1) {
      const place = fallenFruitPlace(5, 5, index), way = Array.from({ length: FRUIT_FALL_TICKS }, (_, age) => fallingFruit(tree, places, place.x, place.y, age)!);
      const [hangX, hangY] = places[index]!;
      expect(place.x / 16 - 88 + way[0]!.x).toBeCloseTo(hangX);
      expect(place.y / 16 - 96 - way[0]!.height).toBeCloseTo(hangY);
      for (let age = 1; age < 8; age += 1) expect(way[age]!.height).toBeLessThan(way[age - 1]!.height);
      expect(way[8]!.height).toBe(0);
      expect(Math.max(...way.slice(8).map(({ height }) => height))).toBeCloseTo(4);
      expect(fallingFruit(tree, places, place.x, place.y, FRUIT_FALL_TICKS)).toBeNull();
      // A fruit that somebody dropped elsewhere does not come from the tree.
      expect(fallingFruit(tree, places, place.x + 1, place.y, 0)).toBeNull();
    }
  });
});
