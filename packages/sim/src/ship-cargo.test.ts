import { expect, it } from 'vitest';
import { cargoAddress, cargoChanges, cargoContainer, shipCargoCapacity, type ShipCargo } from './ship-cargo.js';
import { storedStackCodec } from './sparse-containers.js';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT as policy, clickContainerSlot, quickMoveItemStack, sortAndStackContainer } from './item-containers.js';

const codec = storedStackCodec(kind => kind === 'axe' ? 250 : null);
const apple = { itemKind: 'apple', quantity: 5, durability: 0, lit: true };
const hold: ShipCargo = { id: 72n, boatId: 101n, capacity: shipCargoCapacity('boat'), cells: [{ index: 7, ...apple }] };
const id = cargoAddress(hold.id);

it('accepts split stacks and restores sparse cells, durability and power after reloading', () => {
  const tool = { itemKind: 'axe', quantity: 1, durability: 17, lit: false };
  const cargo = cargoContainer(hold, codec);
  expect(cargoChanges(hold, cargo, codec)).toBeNull();
  const split = clickContainerSlot({ [id]: cargo }, null, { container: id, index: 7, button: 'right' }, policy);
  if (!split.ok) throw Error(split.code);
  expect(split.cursor?.quantity).toBe(3);
  const load = clickContainerSlot(split.containers, tool, { container: id, index: 2, button: 'left' }, policy);
  if (!load.ok) throw Error(load.code);
  const cells = cargoChanges(hold, load.containers[id]!, codec);
  expect(cells).toEqual([{ index: 2, ...tool }, { index: 7, ...apple, quantity: 2 }]);
  const restored = cargoContainer({ ...hold, cells: JSON.parse(JSON.stringify(cells)) }, codec);
  expect(restored.slots[2]).toEqual(tool);
  const sorted = sortAndStackContainer(restored, policy);
  if (!sorted.ok) throw Error(sorted.code);
  expect(sorted.container.slots.filter(Boolean)).toHaveLength(2);
});

it('leaves a full hold and the source unchanged, refuses an old hull address and out-of-grid access', () => {
  const cells = Array.from({ length: 8 }, (_, index) => ({ ...apple, quantity: policy.maxStackFor('apple')!, index }));
  const cargo = cargoContainer({ ...hold, cells }, codec);
  const backpack = { id: 'backpack', capacity: 1, slots: [apple] };
  const request = { fromContainer: 'backpack', fromIndex: 0, toContainers: [id] };
  expect(quickMoveItemStack({ backpack, [id]: cargo }, request, policy)).toMatchObject({ ok: false, code: 'container_full' });
  expect(backpack.slots[0]!.quantity).toBe(5);
  const replacement = { ...hold, id: 73n, cells: [] };
  const fresh = cargoContainer(replacement, codec);
  expect(quickMoveItemStack({ backpack, [fresh.id]: fresh }, request, policy)).toMatchObject({ ok: false, code: 'container_not_found' });
  expect(() => cargoChanges(replacement, cargo, codec)).toThrow('cargo_invalid_hold');
  expect(clickContainerSlot({ [id]: cargo }, apple, { container: id, index: 8, button: 'left' }, policy)).toMatchObject({ ok: false, code: 'index_out_of_capacity' });
  expect(() => cargoContainer({ ...hold, capacity: 7 }, codec)).toThrow('cargo_invalid_capacity');
});

it('fills the last slot of the sloop and unloads without counting a second copy', () => {
  const sloop = { ...hold, capacity: shipCargoCapacity('orchard_sloop'), cells: [] };
  const result = clickContainerSlot({ [id]: cargoContainer(sloop, codec) }, apple, { container: id, index: 15, button: 'left' }, policy);
  if (!result.ok) throw Error(result.code);
  expect(result.cursor).toBeNull();
  const unloaded = quickMoveItemStack({ ...result.containers, backpack: { id: 'backpack', capacity: 1, slots: [null] } },
    { fromContainer: id, fromIndex: 15, toContainers: ['backpack'] }, policy);
  if (!unloaded.ok) throw Error(unloaded.code);
  expect(unloaded.containers.backpack!.slots[0]?.quantity).toBe(5);
  expect(unloaded.containers[id]!.slots.every(cell => cell === null)).toBe(true);
});

it('round trips the last Orchard Sloop inventory slot and refuses a seventeenth', () => {
  const sloop = { ...hold, capacity: shipCargoCapacity('orchard_sloop'), cells: [] };
  const cargo = cargoContainer(sloop, codec);
  expect(cargo.slots).toHaveLength(16);
  const load = clickContainerSlot({ [id]: cargo }, apple, { container: id, index: 15, button: 'left' }, policy);
  if (!load.ok) throw Error(load.code);
  const cells = cargoChanges(sloop, load.containers[id]!, codec)!;
  expect(cargoContainer({ ...sloop, cells }, codec).slots[15]).toEqual(codec.read(apple));
  expect(clickContainerSlot(load.containers, apple, { container: id, index: 16, button: 'left' }, policy))
    .toMatchObject({ ok: false, code: 'index_out_of_capacity' });
});
