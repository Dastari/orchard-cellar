import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { alice, bob, CHEST, FURNACE, storageWorld, type Stack } from './storage-world.fixture.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** The sizes and tags of storage inside storage (Craft-D5) on the server: every way into a container asks the rule,
 * and whatever it refuses changes nothing. What is allowed is in `filled-containers.test.ts`. */
const world = (ship = false) => storageWorld({ ship });
const arrows: Stack = { itemKind: 'arrow', quantity: 3 };
function filledWorld(ship = false) {
  const w = world(ship); w.open(alice, CHEST);
  return { w, pouch: w.filled('quiver_hunter', 1n, [arrows]), chest: w.filled('chest', 2n, [{ itemKind: 'wood', quantity: 7 }]) };
}

describe('the size of every place on the server', () => {
  it('comes from the player, the content or the vehicle', () => {
    const w = world(true); w.open(alice, CHEST);
    const sizes = () => Object.fromEntries(Object.entries((w.call(alice, 'loadOpenMenuInventory') as { containers: Record<string, sim.ContainerSnapshot> }).containers).map(([id, { size }]) => [id, size]));
    expect(sizes()).toEqual({ hotbar: 'large', backpack: 'large', equipment: 'large', crafting: undefined, stash: 'large', chest: 'large', 'cargo:71': 'vehicle' });
    w.open(alice, FURNACE);
    expect(sizes()).toMatchObject({ placeable: undefined });
    expect(w.api['carriedPickupContainer']!(w.call(alice, 'loadPlayerInventory', alice))).toMatchObject({ id: 'carried', size: 'large' });
  });
});

it('checks readiness at the village press and land permission at a private press', () => {
  for (const id of [sim.publicToolId(26), 100n]) {
    const w = world();
    w.placed(id, 'fruit_press');
    w.open(alice, id);
    w.give(alice, 'hotbar', 0, { itemKind: 'apple' });
    w.call(alice, 'moveOpenMenuItem', {
      fromContainer: 'hotbar', fromIndex: 0, toContainer: 'placeable', toIndex: 0, quantity: 1,
    });
    expect(w.land).toEqual(id === 100n ? { ready: 0, authorized: 1 } : { ready: 1, authorized: 0 });
  }
});

describe('forbidden moves are refused and change nothing', () => {
  const ways: readonly (readonly [string, (from: string, index: number, to: string, kind: string) => readonly unknown[]])[] = [
    ['moveOpenMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, toContainer: to, toIndex: 2, quantity: 1 }]],
    ['quickMoveMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, toContainers: [to] }]],
    ['quickMoveAllMenuItems', (from, _index, to, itemKind) => [{ itemKind, fromContainers: [from], toContainers: [to] }]],
    ['distributeOpenMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, targetContainers: [to, to], targetIndexes: [1, 2], quantity: 1 }]],
  ];
  for (const [name, input] of ways) it(name, () => {
    const { w, pouch, chest } = filledWorld(true);
    w.give(alice, 'hotbar', 0, pouch); w.give(alice, 'hotbar', 1, chest); w.give(alice, 'hotbar', 2, { itemKind: 'quiver_basket' });
    w.give(alice, 'hotbar', 3, { itemKind: 'iron_bar', quantity: 20 }); w.give(alice, 'hotbar', 4, { itemKind: 'barrel' });
    const before = w.goods();
    const kinds = ['quiver_hunter', 'chest', 'quiver_basket', 'iron_bar', 'barrel'];
    for (const [index, to] of [
      // A filled pouch into the grid, a filled chest into a chest, the stash or the bag.
      [0, 'crafting'], [1, 'chest'], [1, 'stash'], [1, 'backpack'], [1, 'crafting'],
      // A pouch takes what its tags name: no other pouch, filled or empty, no chest and no iron.
      [0, 'pouch:hotbar:2'], [2, 'pouch:hotbar:0'], [1, 'pouch:hotbar:2'], [3, 'pouch:hotbar:2'], [3, 'pouch:hotbar:0'], [4, 'pouch:hotbar:2'],
    ] as const) {
      expect(() => w.call(alice, name, ...input('hotbar', index, to, kinds[index]!)), `${name} ${index} ${to}`).toThrow(/slot_rejects_item|container_full/u);
    }
    w.open(alice, FURNACE);
    expect(() => w.call(alice, name, ...input('hotbar', 0, 'placeable', 'quiver_hunter'))).toThrow(/slot_rejects_item|container_full/u);
    expect(w.goods()).toEqual(before);
    expect(w.faults()).toEqual([]);
  });
  it('with the cursor', () => {
    const { w, chest } = filledWorld(); w.hold(alice, chest); w.give(alice, 'backpack', 0, { itemKind: 'wood', quantity: 5 }); w.give(alice, 'hotbar', 1, { itemKind: 'quiver_basket' });
    const before = w.goods();
    for (const container of ['backpack', 'pouch:hotbar:1']) for (const index of [0, 3]) for (const button of ['left', 'right']) {
      expect(() => w.call(alice, 'inventoryCursorClick', { container, index, button })).toThrow('slot_rejects_item');
    }
    expect(() => w.call(alice, 'inventoryCursorQuickCraft', { targetContainers: ['backpack'], targetIndexes: [2], mode: 'even' })).toThrow('container_full');
    expect(() => w.call(alice, 'inventoryCursorClick', { container: 'chest', index: 0, button: 'left' })).toThrow('slot_rejects_item');
    expect(() => w.call(alice, 'dropCursorStack', 'left')).toThrow('container_not_empty');
    expect(w.goods()).toEqual(before);
  });
  it('by a swap with the hotbar key', () => {
    const { w, pouch, chest } = filledWorld(); w.give(alice, 'hotbar', 0, chest); w.put(CHEST, 0, { itemKind: 'wood', quantity: 5 });
    w.give(alice, 'hotbar', 1, { itemKind: 'iron_bar', quantity: 5 }); w.give(alice, 'hotbar', 2, pouch);
    const before = w.goods();
    expect(() => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'chest', index: 0, hotbarIndex: 0 })).toThrow('slot_rejects_item');
    expect(() => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'backpack', index: 0, hotbarIndex: 0 })).toThrow('slot_rejects_item');
    expect(() => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'pouch:hotbar:2', index: 0, hotbarIndex: 1 })).toThrow('slot_rejects_item');
    expect(w.goods()).toEqual(before);
  });
  it('by a drop, a throw or a chest in a trade', () => {
    const { w, pouch, chest } = filledWorld(); w.give(alice, 'hotbar', 0, pouch); w.give(alice, 'hotbar', 1, chest);
    const before = w.goods();
    expect(() => w.call(alice, 'dropSelected')).toThrow('container_not_empty');
    expect(() => w.call(alice, 'throwMenuItem', { container: 'hotbar', index: 0, wholeStack: true })).toThrow('container_not_empty');
    expect(() => w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 1, tradeSlot: 0, quantity: 1 })).toThrow('container_not_empty');
    expect(w.goods()).toEqual(before);
  });
  it('is not used up as an ingredient, a delivery or a building part', () => {
    const w = world(); w.give(alice, 'hotbar', 0, { itemKind: 'chest', contents: 2n }); w.hold(alice, { itemKind: 'chest', contents: 3n });
    expect(() => w.call(alice, 'removePlayerCarriedItem', 'chest', 1)).toThrow('quest_delivery_items_missing');
    expect(() => w.call(alice, 'removePlayerBuildItem', 'chest')).toThrow('build_item_missing');
    w.give(alice, 'hotbar', 1, { itemKind: 'chest', quantity: 2 });
    w.call(alice, 'removePlayerCarriedItem', 'chest', 1); w.call(alice, 'removePlayerBuildItem', 'chest');
    expect(w.goods()).toEqual(['chestx1#2', 'chestx1#3']);
  });
  it('stays in custody when what is waiting there may not go into the bag, and holds nothing up', () => {
    const { w, chest } = filledWorld(); w.wait(alice, chest); w.wait(alice, { itemKind: 'wood', quantity: 5 });
    const before = w.goods();
    w.call(alice, 'applyPlayerOverflowDrain', alice, w.call(alice, 'planPlayerOverflowDrain', alice));
    expect(w.goods()).toEqual(before);
    expect(w.db.inventory_overflow.all()).toMatchObject([{ itemKind: 'chest', contents: 2n }]);
  });
});

describe('everything else goes on as before', () => {
  it('retries waiting camp goods after dropping an item from a full bag', () => {
    const w = world();
    for (const [area, count] of [['hotbar', 10], ['backpack', 8]] as const) {
      for (let i = 0; i < count; i++) w.give(alice, area, i, { itemKind: 'stone' });
    }
    w.wait(alice, { itemKind: 'furnace' });
    const drain = () => w.call(alice, 'applyPlayerOverflowDrain', alice, w.call(alice, 'planPlayerOverflowDrain', alice));
    drain();
    expect(w.db.inventory_overflow_retry.all()).toHaveLength(1);
    w.call(alice, 'dropSelected');
    expect(w.db.inventory_overflow_retry.all()).toHaveLength(0);
    drain();
    drain();
    expect(w.db.inventory_overflow.all()).toHaveLength(0);
    expect(w.db.player_container_cell.all().filter(row => row['itemKind'] === 'furnace')).toMatchObject([{ quantity: 1 }]);
  });
  it('moves empty bags, chests and boats like any other goods', () => {
    const w = world(true); w.open(alice, CHEST);
    w.give(alice, 'hotbar', 0, { itemKind: 'backpack' }); w.give(alice, 'hotbar', 1, { itemKind: 'chest', quantity: 9 }); w.give(alice, 'hotbar', 2, { itemKind: 'boat' });
    const before = w.goods();
    for (const [index, to] of [[0, 'backpack'], [1, 'chest'], [2, 'cargo:71']] as const) {
      w.call(alice, 'quickMoveMenuItem', { fromContainer: 'hotbar', fromIndex: index, toContainers: [to] });
    }
    expect(w.goods()).toEqual(before);
    expect(w.db.placeable_container_cell.all().filter(cell => cell['placeableId'] === CHEST)).toMatchObject([{ itemKind: 'chest', quantity: 9 }]);
    expect(w.db.ship_hold.id.find(71n)?.['cells']).toMatchObject([{ itemKind: 'boat' }]);
    w.db.world_npc.id.update({ ...w.db.world_npc.id.find(99n)!, rider: undefined });
    w.give(alice, 'hotbar', 0, { itemKind: 'chest', quantity: 3 });
    w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 0, tradeSlot: 0, quantity: 2 });
    w.call(alice, 'dropSelected');
    expect(w.goods()).toEqual([...before, 'chestx1', 'chestx2'].sort());
  });
  it('lets only one of two players take the same thing, and keeps the count when the target is full', () => {
    const w = world(); w.open(alice, CHEST); w.open(bob, CHEST); w.put(CHEST, 0, { itemKind: 'chest', quantity: 1 });
    const take = { fromContainer: 'chest', fromIndex: 0, toContainers: ['backpack'] };
    w.call(alice, 'quickMoveMenuItem', take);
    expect(() => w.call(bob, 'quickMoveMenuItem', take)).toThrow('source_empty');
    expect(w.goods()).toEqual(['chestx1']);
    for (let index = 0; index < 16; index += 1) w.put(CHEST, index, { itemKind: 'stone', quantity: 99 });
    w.give(bob, 'hotbar', 0, { itemKind: 'backpack' });
    const before = w.goods();
    expect(() => w.call(bob, 'quickMoveMenuItem', { fromContainer: 'hotbar', fromIndex: 0, toContainers: ['chest'] })).toThrow('container_full');
    expect(w.goods()).toEqual(before);
  });
});
