import { expect, it } from 'vitest';
import { FRUIT_PICK_TICKS, FruitPicks, pickedFruitAt, pickedLeaves } from './fruit-picking.js';

const harvest = { item: 'item:grape', quantity: 4, cooldownTicks: 400 } as const;
const vine = (fruitReadyAtTick: bigint, id = 1n) => ({ id, kind: 'vine_red', spaceId: 10, tileX: 2, tileY: 2, depleted: false, health: 3, growthStage: 3, fruitReadyAtTick });
const hands = () => ({ x: 30, y: 20 });

it('sees one fruit leave the place it hung on, for somebody who stands there', () => {
  const picks = new FruitPicks();
  expect(picks.see(vine(0n), harvest, 1_000n, 0n, 50, hands)).toBe(false); // it only came into view
  expect(picks.see(vine(1_100n), harvest, 1_000n, 0n, 60, hands)).toBe(true);
  expect(picks.of(1n)).toMatchObject([{ place: 5, startedTick: 60, to: { x: 30, y: 20 } }]);
  expect(picks.see(vine(1_200n), harvest, 1_000n, 0n, 62, hands)).toBe(true);
  expect(picks.of(1n).map(({ place }) => place)).toEqual([5, 4]);
  picks.settle(1_000, () => true); expect(picks.of(1n)).toEqual([]);
});
it('leaves fruit that was shaken down, picked by nobody near, or on a felled plant alone', () => {
  const picks = new FruitPicks();
  for (const id of [1n, 2n, 3n]) picks.see(vine(0n, id), harvest, 1_000n, 0n, 0, hands);
  expect(picks.see(vine(1_600n), harvest, 1_000n, 0n, 0, hands)).toBe(false);
  expect(picks.see(vine(1_100n, 2n), harvest, 1_000n, 0n, 0, () => null)).toBe(false);
  expect(picks.see({ ...vine(1_100n, 3n), depleted: true }, harvest, 1_000n, 0n, 0, hands)).toBe(false);
});
it('goes from the wire to the hands in a small arc, and leaves sail down after it', () => {
  const from = { x: 10, y: 10 }, to = { x: 30, y: 20 };
  expect(pickedFruitAt(from, to, 0)).toEqual(from); expect(pickedFruitAt(from, to, FRUIT_PICK_TICKS)).toBeNull();
  const way = Array.from({ length: FRUIT_PICK_TICKS }, (_, age) => pickedFruitAt(from, to, age)!);
  expect(way.every(({ x }, at) => at === 0 || x > way[at - 1]!.x)).toBe(true);
  expect(pickedLeaves(from, 5, 40)).toHaveLength(3); expect(pickedLeaves(from, 25, 12)).toEqual([]);
});
