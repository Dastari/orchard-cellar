import { expect, it } from 'vitest';
import type { PlaceableContainerCell } from '@orchard/world-bindings/types';
import { FilledContainerCells } from './filled-container-cells.js';

const row = (placeableId: bigint, index: number, itemKind = 'arrow', quantity = 5) => ({ id: BigInt(index) + placeableId * 100n, placeableId, index, itemKind, quantity, durability: 0, lit: true }) as unknown as PlaceableContainerCell;

it('keeps the goods of every container apart, in the order of their places', () => {
  const cells = new FilledContainerCells();
  for (const each of [row(7n, 2), row(8n, 0, 'apple'), row(7n, 0)]) cells.set(each);
  expect(cells.get(7n)!.map(({ index }) => index)).toEqual([0, 2]);
  expect(cells.get(8n)!.map(({ itemKind }) => itemKind)).toEqual(['apple']);
  expect(cells.get(9n)).toBeUndefined();
});

it('hands out the same list until something in that container changes', () => {
  const cells = new FilledContainerCells(); cells.set(row(7n, 0));
  const list = cells.get(7n), { revision } = cells;
  cells.set(row(8n, 0)); expect(cells.get(7n)).toBe(list); expect(cells.revision).toBeGreaterThan(revision);
  cells.set(row(7n, 0, 'arrow', 4)); expect(cells.get(7n)).not.toBe(list); expect(cells.get(7n)![0]!.quantity).toBe(4);
});

it('forgets a container with its last stack, and never through a late delete of an old row', () => {
  const cells = new FilledContainerCells(), old = row(7n, 0); cells.set(old);
  cells.set({ ...old, id: 999n } as unknown as PlaceableContainerCell); cells.delete(old);
  expect(cells.get(7n)).toHaveLength(1);
  cells.delete(cells.get(7n)![0]!); expect(cells.get(7n)).toBeUndefined();
  cells.set(old); const { revision } = cells; cells.clear();
  expect(cells.get(7n)).toBeUndefined(); expect(cells.revision).toBeGreaterThan(revision);
});
