import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { FREIGHT_PLACES, type Car } from '@orchard/sim/railway';
import { CONTAINER_NUMBER_BASE, filledCellsInSight, stowInWagon, takeFromWagon } from './filled-containers.js';
import { alice, BOAT, bob, CHEST, row, storageWorld, type Row, type Stack, type StorageWorld } from './storage-world.fixture.js';
import { registryWithBook } from '@orchard/sim/content/book-fixture';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** What moves with something inside (Craft-D5, step 2). After every step the world is asked the same question: is every
 * number on exactly one stack, and does every row of goods belong to somebody? */
const arrows = (quantity: number): Stack => ({ itemKind: 'arrow', quantity });
const wood = (quantity: number): Stack => ({ itemKind: 'wood', quantity });
const move = (from: string, fromIndex: number, to: string, toIndex: number, quantity = 1) => ({ fromContainer: from, fromIndex, toContainer: to, toIndex, quantity });
const hold = (w: StorageWorld) => w.db.ship_hold.id.find(71n) as Row & { cells: Row[]; container: bigint };
const inside = (w: StorageWorld, number: bigint) => w.db.placeable_container_cell.all().filter(cell => cell['placeableId'] === number)
  .sort((a, b) => Number(a['index']) - Number(b['index'])).map(({ index, itemKind, quantity }) => `${index}:${itemKind}x${quantity}`);
const carried = (w: StorageWorld, who = alice) => w.db.world_placeable.all().filter(({ carriedBy }) => carriedBy === who);
/** A chest in the arms, with a filled quiver and some wood in it. */
function armful(w: StorageWorld, id = 50n) {
  w.placed(id, 'chest', { carriedBy: alice, tileX: 9 });
  w.put(id, 0, wood(12)); w.put(id, 3, w.filled('quiver_hunter', 900n + id, [arrows(20)]));
}

describe('a pouch', () => {
  it('gets a number with the first thing and loses it with the last', () => {
    const w = storageWorld(); w.give(alice, 'hotbar', 0, { itemKind: 'quiver_hunter' }); w.give(alice, 'hotbar', 1, arrows(30));
    const before = w.count();
    w.call(alice, 'moveOpenMenuItem', move('hotbar', 1, 'pouch:hotbar:0', 2, 10));
    const number = w.db.container.all()[0]!['number'] as bigint;
    expect(number).toBe(CONTAINER_NUMBER_BASE + 1n);
    expect(w.goods()).toEqual(['arrowx10', 'arrowx20', `quiver_hunterx1#${number}`]);
    expect([inside(w, number), w.faults(), w.count()]).toEqual([['2:arrowx10'], [], before]);
    w.call(alice, 'quickMoveMenuItem', { fromContainer: 'pouch:hotbar:0', fromIndex: 2, toContainers: ['hotbar'] });
    expect(w.goods()).toEqual(['arrowx30', 'quiver_hunterx1']);
    expect([w.db.container.all(), w.faults(), w.count()]).toEqual([[], [], before]);
    // The next one gets a new number, never an old one.
    w.call(alice, 'quickMoveMenuItem', { fromContainer: 'hotbar', fromIndex: 1, toContainers: ['pouch:hotbar:0'] });
    expect(w.db.container.all()[0]!['number']).toBe(number + 1n);
  });
  it('takes only what its tags name, and has as many places as its item says', () => {
    const w = storageWorld(); w.give(alice, 'backpack', 4, { itemKind: 'quiver_basket' });
    for (let index = 0; index < 5; index += 1) w.give(alice, 'hotbar', index, arrows(99));
    w.give(alice, 'hotbar', 5, { itemKind: 'iron_bar', quantity: 9 });
    const at = (index: number) => ({ fromContainer: 'hotbar', fromIndex: index, toContainers: ['pouch:backpack:4'] });
    for (let index = 0; index < 4; index += 1) w.call(alice, 'quickMoveMenuItem', at(index));
    expect(() => w.call(alice, 'quickMoveMenuItem', at(4))).toThrow('container_full');
    expect(() => w.call(alice, 'quickMoveMenuItem', at(5))).toThrow('slot_rejects_item');
    expect(w.faults()).toEqual([]);
  });
  it('that gathers takes its goods by itself, all of them or none, and any other pouch never does', () => {
    const w = storageWorld(), give = (itemKind: string, quantity = 1) => w.call(alice, 'insertPlayerCarriedItem', itemKind, quantity);
    w.give(alice, 'hotbar', 0, { itemKind: 'quiver_hunter' }); give('arrow', 5); give('key_camp'); expect(w.goods()).toEqual(['arrowx5', 'key_campx1', 'quiver_hunterx1']);
    w.give(alice, 'backpack', 3, { itemKind: 'key_ring' }); give('key_moor'); give('key_moor', 2); give('key_wreck'); give('iron_bar');
    const number = w.db.container.all()[0]!['number'] as bigint; expect(inside(w, number)).toEqual(['0:key_moorx3', '1:key_wreckx1']); expect(w.goods()).toContain('iron_barx1'); expect(w.faults()).toEqual([]);
    const has = (kind: string) => (w.call(alice, 'itemsWithPlayer', alice) as Map<string, number>).get(kind); expect([has('key_camp'), has('key_moor')]).toEqual([1, 3]);
    w.call(alice, 'removePlayerCarriedItem', 'key_moor', 3); w.call(alice, 'removePlayerCarriedItem', 'key_wreck', 1); expect([w.db.container.all(), w.faults()]).toEqual([[], []]);
  });
  it('that is full leaves its goods to the bag', () => {
    const w = storageWorld(), keys = Array.from({ length: 24 }, () => ({ itemKind: 'key_moor', quantity: 9 })); w.give(alice, 'hotbar', 0, w.filled('key_ring', 940n, keys)); w.call(alice, 'insertPlayerCarriedItem', 'key_moor', 1);
    expect(inside(w, 940n)).toHaveLength(24); expect(w.goods()).toContain('key_moorx1'); expect(w.faults()).toEqual([]);
  });
  it('is no pouch when nothing says what it takes', () => {
    const w = storageWorld(); w.give(alice, 'hotbar', 0, { itemKind: 'backpack' }); w.give(alice, 'hotbar', 1, arrows(3)); w.give(alice, 'hotbar', 2, { itemKind: 'chest' });
    for (const [index, address] of [[0, 'pouch:hotbar:0'], [2, 'pouch:hotbar:2'], [7, 'pouch:hotbar:7'], [0, 'pouch:nowhere:0'], [0, 'pouch:pouch:hotbar:0:0']] as const) {
      expect(() => w.call(alice, 'moveOpenMenuItem', move('hotbar', 1, address, 0)), `${index} ${address}`).toThrow('container_not_found');
    }
  });
  it('with parts keeps each kind in its own places, and changes a chapter only at rest', () => {
    const w = storageWorld({ content: registryWithBook(sim.bootstrapContentRegistry()) }), into = (fromIndex: number, toIndex: number) => w.call(alice, 'moveOpenMenuItem', move('hotbar', fromIndex, 'pouch:hotbar:0', toIndex));
    ['test_book', 'test_chapter_ice', 'test_page_1', 'test_page_2', 'test_chapter_fire'].forEach((itemKind, index) => w.give(alice, 'hotbar', index, { itemKind }));
    const before = w.count();
    expect(() => into(1, 3)).toThrow('slot_rejects_item'); expect(() => into(2, 0)).toThrow('slot_rejects_item');
    into(1, 2); w.rest.now = false;
    // In a fight: pages go in and out, chapters do neither, and putting the book in order is no change.
    into(2, 9); expect(() => into(4, 0)).toThrow('not_resting');
    expect(() => w.call(alice, 'moveOpenMenuItem', move('pouch:hotbar:0', 2, 'backpack', 0))).toThrow('not_resting');
    w.call(alice, 'sortMenuContainer', { container: 'pouch:hotbar:0' });
    const number = w.db.container.all()[0]!['number'] as bigint;
    expect(inside(w, number)).toEqual(['0:test_chapter_icex1', '3:test_page_1x1']);
    w.call(alice, 'moveOpenMenuItem', move('pouch:hotbar:0', 3, 'backpack', 0));
    // The book itself goes where it likes, with the chapter in it.
    w.call(alice, 'moveOpenMenuItem', move('hotbar', 0, 'backpack', 5));
    w.rest.now = true; w.call(alice, 'moveOpenMenuItem', move('pouch:backpack:5', 0, 'hotbar', 7));
    expect([w.db.container.all(), w.faults(), w.count()]).toEqual([[], [], before]);
  });
  it('refuses trading a bound chapter or a grimoire holding a chapter, while allowing a grimoire with loose pages alone', () => {
    const w = storageWorld({ content: registryWithBook(sim.bootstrapContentRegistry()) });
    w.give(alice, 'hotbar', 0, { itemKind: 'test_chapter_ice' });
    w.give(alice, 'hotbar', 1, w.filled('test_book', 1n, [{ itemKind: 'test_chapter_ice', quantity: 1 }]));
    w.give(alice, 'hotbar', 2, w.filled('test_book', 2n, [{ itemKind: 'test_page_1', quantity: 1 }]));
    expect(() => w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 0, tradeSlot: 0, quantity: 1 })).toThrow('item_not_tradeable');
    expect(() => w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 1, tradeSlot: 0, quantity: 1 })).toThrow('grimoire_has_chapter');
    w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 2, tradeSlot: 0, quantity: 1 });
    expect(w.db.player_trade_offer.all()).toHaveLength(1);
    expect(w.faults()).toEqual([]);
  });
  it('goes everywhere in one piece: chest, stash, worn slot, cursor, sorting, trade, custody', () => {
    const w = storageWorld(); w.open(alice, CHEST);
    w.give(alice, 'hotbar', 0, w.filled('quiver_hunter', 1n, [arrows(20)])); w.give(alice, 'hotbar', 1, { itemKind: 'quiver_hunter' });
    const before = w.goods(), steps: readonly (readonly [string, unknown])[] = [
      ['moveOpenMenuItem', move('hotbar', 0, 'backpack', 5)], ['moveOpenMenuItem', move('backpack', 5, 'chest', 3)],
      ['sortMenuContainer', { container: 'chest' }], ['moveOpenMenuItem', move('chest', 0, 'stash', 7)],
      ['inventoryCursorClick', { container: 'stash', index: 7, button: 'left' }], ['inventoryCursorClick', { container: 'equipment', index: 9, button: 'left' }],
      ['quickMoveMenuItem', { fromContainer: 'equipment', fromIndex: 9, toContainers: ['chest'] }],
      ['inventoryCursorSwapHotbar', { container: 'chest', index: 0, hotbarIndex: 1 }],
      ['setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 1, tradeSlot: 0, quantity: 1 }],
    ];
    for (const [name, input] of steps) {
      if (name === 'inventoryCursorClick' && (input as { container: string }).container === 'equipment') {
        // Whichever slot is the off hand: the filled quiver is worn like the empty one.
        const index = Array.from({ length: 10 }, (_, slot) => slot).find((slot) => {
          try { w.call(alice, name, { ...(input as object), index: slot }); return true; } catch { return false; }
        });
        expect(index).toBeDefined();
        w.call(alice, 'quickMoveMenuItem', { fromContainer: 'equipment', fromIndex: index, toContainers: ['chest'] });
      } else if ((input as { fromContainer?: string }).fromContainer !== 'equipment') w.call(alice, name, input);
      expect([w.goods(), w.faults()], `${name} ${JSON.stringify(input)}`).toEqual([before, []]);
    }
    expect(w.db.player_trade_offer.all()).toMatchObject([{ itemKind: 'quiver_hunter', contents: 1n }]);
    // The other one gets it with its number, and it is theirs to open.
    w.call(bob, 'insertEscrowStacksIntoInventory', bob, w.db.player_trade_offer.all().map(offer => w.api['tradeStack']!({ db: w.db }, offer)));
    w.db.player_trade_offer.id.delete(w.db.player_trade_offer.all()[0]!['id']);
    expect([w.goods(), w.faults()]).toEqual([before, []]);
    w.call(bob, 'quickMoveMenuItem', { fromContainer: 'pouch:hotbar:0', fromIndex: 0, toContainers: ['backpack'] });
    expect([w.db.container.all(), w.faults()]).toEqual([[], []]);
  });
  it('is not opened by somebody who cannot reach the slot it lies in', () => {
    const w = storageWorld(); w.put(CHEST, 0, w.filled('quiver_hunter', 1n, [arrows(20)]));
    expect(() => w.call(bob, 'moveOpenMenuItem', move('pouch:chest:0', 0, 'hotbar', 0))).toThrow('container_not_found');
    w.open(bob, CHEST);
    w.call(bob, 'moveOpenMenuItem', move('pouch:chest:0', 0, 'hotbar', 0, 20));
    expect([w.goods(), w.faults()]).toEqual([['arrowx20', 'quiver_hunterx1'], []]);
  });
  it('gives its arrows to a bow, the loose ones first, and loses its number with the last', () => {
    const w = storageWorld(); w.give(alice, 'hotbar', 1, arrows(2)); w.give(alice, 'crafting', 0, arrows(9));
    w.give(alice, 'equipment', sim.EQUIPMENT_SLOTS.find(({ id }) => id === 'off_hand')!.index, w.filled('quiver_hunter', 900n, [arrows(3), { itemKind: 'arrow', quantity: 1 }]));
    w.give(alice, 'backpack', 2, w.filled('quiver_basket', 901n, [arrows(5)])); w.give(alice, 'backpack', 90, w.filled('quiver_basket', 902n, [arrows(7)]));
    w.call(alice, 'spendAmmunition', 'arrow', 3);
    expect([inside(w, 900n), inside(w, 901n), w.faults()]).toEqual([['0:arrowx2', '1:arrowx1'], ['0:arrowx5'], []]);
    w.call(alice, 'spendAmmunition', 'arrow', 4);
    // The worn quiver is empty and an ordinary item again. One past the end of the bag is out of reach.
    expect([inside(w, 901n), w.goods(), w.faults()]).toEqual([['0:arrowx4'],
      ['arrowx4', 'arrowx7', 'arrowx9', 'quiver_basketx1#901', 'quiver_basketx1#902', 'quiver_hunterx1'], []]);
  });

  it('counts for a quest and is handed in from, after everything loose', () => {
    const w = storageWorld(); w.give(alice, 'hotbar', 1, arrows(2)); w.hold(alice, arrows(1));
    w.give(alice, 'backpack', 0, w.filled('quiver_hunter', 900n, [arrows(3), { itemKind: 'arrow', quantity: 4 }]));
    w.give(alice, 'backpack', 90, w.filled('quiver_basket', 902n, [arrows(7)])); w.give(bob, 'backpack', 0, w.filled('quiver_basket', 903n, [arrows(50)]));
    const has = () => (w.call(alice, 'itemsWithPlayer', alice) as Map<string, number>).get('arrow');
    expect(has()).toBe(10);
    // Too many: nothing is taken at all.
    const before = w.goods();
    expect(() => w.call(alice, 'removePlayerCarriedItem', 'arrow', 11)).toThrow('quest_delivery_items_missing');
    expect(w.goods()).toEqual(before);
    w.call(alice, 'removePlayerCarriedItem', 'arrow', 5);
    expect([has(), inside(w, 900n), w.db.inventory_cursor.all(), w.faults()]).toEqual([5, ['0:arrowx1', '1:arrowx4'], [], []]);
    w.call(alice, 'removePlayerCarriedItem', 'arrow', 5);
    expect([has() ?? 0, w.goods(), w.faults()]).toEqual([0, ['arrowx50', 'arrowx7', 'quiver_basketx1#902', 'quiver_basketx1#903', 'quiver_hunterx1'], []]);
  });
  it('gives its goods to a bench, whether worn or in the bag, and what is made never goes into it', () => {
    const w = storageWorld(), made = { ...sim.bootstrapContentRegistry().compiled.recipes['arming_sword']!, kind: 'shapeless' as const, inputs: { arrow: 3 }, output: { itemKind: 'arrow', quantity: 1 } };
    w.give(alice, 'equipment', sim.EQUIPMENT_SLOTS.find(({ id }) => id === 'off_hand')!.index, w.filled('quiver_hunter', 900n, [arrows(4)]));
    w.give(alice, 'hotbar', 0, w.filled('quiver_basket', 901n, [arrows(2)])); w.give(alice, 'hotbar', 1, { itemKind: 'arrow', quantity: 1 });
    w.call(alice, 'makeFromBag', sim.bootstrapContentRegistry(), made, 1);
    expect([inside(w, 900n), inside(w, 901n), w.faults()]).toEqual([['0:arrowx2'], ['0:arrowx2'], []]);
    w.call(alice, 'makeFromBag', sim.bootstrapContentRegistry(), made, 1);
    expect([w.goods(), w.faults()]).toEqual([['arrowx1', 'arrowx2', 'quiver_basketx1#901', 'quiver_hunterx1'], []]);
    w.call(alice, 'makeFromBag', sim.bootstrapContentRegistry(), made, 1);
    const before = w.goods();
    expect(before).toEqual(['arrowx1', 'quiver_basketx1', 'quiver_hunterx1']);
    expect(() => w.call(alice, 'makeFromBag', sim.bootstrapContentRegistry(), made, 1)).toThrow('recipe_inputs_missing');
    expect([w.goods(), w.faults()]).toEqual([before, []]);
  });
  it('takes what lies in the nine places last, and never puts what is made there', () => {
    const w = storageWorld(), registry = sim.bootstrapContentRegistry(), made = { ...registry.compiled.recipes['arming_sword']!, kind: 'shapeless' as const, inputs: { arrow: 3 }, output: { itemKind: 'chest', quantity: 1 } };
    w.give(alice, 'hotbar', 0, arrows(4)); w.give(alice, 'crafting', 0, arrows(3));
    const laid = () => [...w.db.player_container_cell.all()].filter(({ container, itemKind }) => container === 'crafting' && itemKind !== 'empty').map(({ itemKind }) => itemKind);
    w.call(alice, 'makeFromBag', registry, made, 1); expect([laid(), w.goods(), w.faults()]).toEqual([['arrow'], ['arrowx1', 'arrowx3', 'chestx1'], []]);
    w.call(alice, 'makeFromBag', registry, made, 1); expect([w.goods(), w.faults()]).toEqual([['arrowx1', 'chestx2'], []]);
    expect(laid()).not.toContain('chest');
    expect(() => w.call(alice, 'makeFromBag', registry, made, 1)).toThrow('recipe_inputs_missing');
  });
  it('that has moved away in the meantime is not filled by mistake', () => {
    const w = storageWorld(); w.open(alice, CHEST); w.open(bob, CHEST);
    w.put(CHEST, 0, w.filled('quiver_hunter', 1n, [arrows(20)])); w.give(bob, 'hotbar', 0, arrows(5));
    w.call(alice, 'quickMoveMenuItem', { fromContainer: 'chest', fromIndex: 0, toContainers: ['backpack'] });
    const before = w.goods();
    expect(() => w.call(bob, 'moveOpenMenuItem', move('hotbar', 0, 'pouch:chest:0', 1, 5))).toThrow('container_not_found');
    // In one step a pouch cannot be moved and used either.
    w.give(alice, 'hotbar', 0, arrows(5));
    expect(() => w.call(alice, 'moveOpenMenuItem', move('pouch:backpack:0', 0, 'backpack', 0, 20))).toThrow('slot_rejects_item');
    expect([w.goods(), w.faults()]).toEqual([[...before, 'arrowx5'].sort(), []]);
  });
});

describe('a ship', () => {
  it('moves its old list into numbered places once, and keeps the list as a copy', () => {
    const w = storageWorld({ ship: true });
    const list = [{ index: 2, itemKind: 'wood', quantity: 40, durability: 0, lit: true }, { index: 5, itemKind: 'axe', quantity: 1, durability: 9, lit: false }];
    w.db.ship_hold.id.update({ ...hold(w), cells: list });
    expect(w.faults()).toEqual([]);
    const before = w.goods();
    w.launch(); w.launch();
    expect(hold(w).cells).toEqual(list);
    expect(inside(w, hold(w).container)).toEqual(['2:woodx40', '5:axex1']);
    expect(w.db.placeable_container_cell.all().find(cell => cell['itemKind'] === 'axe')).toMatchObject({ durability: 9, lit: false });
    expect([w.goods(), w.faults(), w.db.container.all().length]).toEqual([before, [], 1]);
  });
  it('takes a filled chest from the arms and gives it back as the same chest', () => {
    const w = storageWorld({ ship: true, aboard: false }); armful(w);
    w.db.world_placeable_damage.insert({ placeableId: 50n, hits: 2 });
    const before = w.count(), chest = w.db.world_placeable.id.find(50n);
    w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
    expect(w.db.world_placeable.id.find(50n)).toBeNull();
    expect(inside(w, hold(w).container)).toEqual(['0:chestx1']);
    expect([hold(w).cells, w.faults(), w.count()]).toEqual([[], [], before]);
    w.call(alice, 'takeStowedContainer', { boatId: BOAT, place: 0 });
    expect(w.db.world_placeable.id.find(50n)).toMatchObject({ ...chest, tileX: 0 });
    expect(w.db.world_placeable_damage.all()).toEqual([{ placeableId: 50n, hits: 2 }]);
    expect([inside(w, 50n), w.faults(), w.count()]).toEqual([['0:woodx12', '3:quiver_hunterx1'], [], before]);
  });
  it('takes an empty chest as an ordinary one', () => {
    const w = storageWorld({ ship: true, aboard: false }); w.placed(50n, 'chest', { carriedBy: alice });
    w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
    expect([hold(w).cells, w.db.container.all().length, w.faults()]).toMatchObject([[{ index: 0, itemKind: 'chest', quantity: 1 }], 1, []]);
    expect(() => w.call(alice, 'takeStowedContainer', { boatId: BOAT, place: 0 })).toThrow('container_missing');
  });
  it('lets whoever steers it step off with a chest', () => {
    const w = storageWorld({ ship: true, aboard: false }); armful(w);
    w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
    w.db.world_npc.id.update({ ...w.db.world_npc.id.find(BOAT)!, rider: alice });
    w.call(alice, 'takeStowedContainer', { boatId: BOAT, place: 0 });
    expect([carried(w).length, w.db.world_npc.id.find(BOAT)!['rider'], w.faults()]).toEqual([1, undefined, []]);
  });
  it('refuses strangers, a full hold, a barrel at work and full hands', () => {
    const w = storageWorld({ ship: true, aboard: false }); armful(w);
    const stow = (who = alice) => w.call(who, 'stowCarriedContainer', { boatId: BOAT });
    expect(() => stow(bob)).toThrow('cargo_unavailable');
    w.launch(); for (let index = 0; index < 8; index += 1) w.put(hold(w).container, index, { itemKind: 'stone', quantity: 99 });
    w.db.ship_hold.id.update({ ...hold(w), cells: Array.from({ length: 8 }, (_, index) => ({ index, itemKind: 'stone', quantity: 99, durability: 0, lit: true })) });
    const before = w.goods();
    expect(() => stow()).toThrow('container_full');
    expect([w.goods(), w.faults(), carried(w).length]).toEqual([before, [], 1]);
    w.db.world_placeable.id.update({ ...w.db.world_placeable.id.find(50n)!, kind: 'barrel', definitionId: 'object:barrel', barrelSealedTick: 5n });
    expect(() => stow()).toThrow('container_at_work');
    w.db.world_placeable.id.update({ ...w.db.world_placeable.id.find(50n)!, kind: 'furnace', definitionId: 'object:furnace', barrelSealedTick: undefined });
    expect(() => stow()).toThrow('nothing_to_stow');
    expect(() => w.call(alice, 'takeStowedContainer', { boatId: BOAT, place: 0 })).toThrow('hands_occupied');
    expect([w.goods(), w.faults()]).toEqual([before, []]);
  });
  it('gives everything to its owner when it sinks, and the chest comes back into the arms', () => {
    const w = storageWorld({ ship: true, aboard: false }); armful(w);
    w.call(alice, 'stowCarriedContainer', { boatId: BOAT }); armful(w, 60n); w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
    const before = w.count();
    w.sink();
    expect([w.db.ship_hold.all(), w.db.inventory_overflow.all().length, w.faults(), w.count()]).toEqual([[], 2, [], before]);
    for (const id of [50n, 60n]) {
      w.call(alice, 'takeWaitingChest', alice); w.call(alice, 'takeWaitingChest', alice);
      expect(carried(w).map(chest => chest['id'])).toEqual([id]);
      w.db.world_placeable.id.update({ ...carried(w)[0]!, carriedBy: undefined });
    }
    expect([w.db.inventory_overflow.all(), w.faults(), w.count()]).toEqual([[], [], before]);
  });
  it('is carried on by an older version of the game and back again without loss', () => {
    const w = storageWorld({ ship: true, aboard: false }); armful(w); w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
    w.db.ship_hold.id.update({ ...hold(w), cells: [] });
    // The older version knows only the list. It puts wood where the chest stands, and something beside it.
    const list = [[0, 'wood', 30], [4, 'arrow', 8]].map(([index, itemKind, quantity]) => ({ index, itemKind, quantity, durability: 0, lit: false }));
    w.db.ship_hold.id.update({ ...hold(w), cells: list });
    w.launch();
    expect(inside(w, hold(w).container)).toEqual(['0:woodx30', '4:arrowx8']);
    expect(w.db.inventory_overflow.all()).toMatchObject([{ itemKind: 'chest', contents: 50n }]);
    expect([hold(w).cells, w.faults()]).toEqual([list, []]);
    // And it takes something out again.
    w.db.ship_hold.id.update({ ...hold(w), cells: [list[1]!] });
    w.launch();
    expect([inside(w, hold(w).container), w.faults()]).toEqual([['4:arrowx8'], []]);
  });
});

describe('a railway wagon', () => {
  const car = (): Car => ({ kind: 'freight_car', at: { spaceId: 0, tileX: 0, tileY: 0 }, facing: 'east', seats: [], cargo: { slots: FREIGHT_PLACES, stacks: [] } });
  const rails = (w: StorageWorld, wagon: Car) => {
    w.db.rail_network.id.delete(0);
    w.db.rail_network.insert({ spaceId: 0, stateJson: JSON.stringify({ trains: [{ cars: [wagon] }] }) });
  };
  it('has one place less for goods with each chest, and none left over', () => {
    const w = storageWorld(), wagon = car(), db = w.db as never;
    wagon.cargo.stacks = Array.from({ length: 6 }, () => ({ kind: 'coal', count: 10 }));
    for (const number of [1n, 2n]) stowInWagon(db, wagon, row(w.filled('chest', number, [wood(5)])) as never, FREIGHT_PLACES, alice as never);
    rails(w, wagon);
    expect([wagon.cargo.slots, w.faults(), inside(w, BigInt(wagon.hold!))]).toEqual([6, [], ['0:chestx1', '1:chestx1']]);
    expect(() => stowInWagon(db, wagon, row(w.filled('chest', 3n, [wood(5)])) as never, FREIGHT_PLACES, alice as never)).toThrow('container_full');
    w.db.container.all().filter(({ number }) => number === 3n).forEach(({ id }) => w.db.container.id.delete(id));
    w.db.placeable_container_cell.all().filter(({ placeableId }) => placeableId === 3n).forEach(({ id }) => w.db.placeable_container_cell.id.delete(id));
    expect(takeFromWagon(db, wagon, 0)).toMatchObject({ itemKind: 'chest', contents: 1n });
    expect(() => takeFromWagon(db, wagon, 0)).toThrow('container_missing');
    // Its place is the next one's again.
    stowInWagon(db, wagon, row({ itemKind: 'chest', contents: 1n }) as never, FREIGHT_PLACES, alice as never);
    expect(inside(w, BigInt(wagon.hold!))).toEqual(['0:chestx1', '1:chestx1']);
    takeFromWagon(db, wagon, 0); takeFromWagon(db, wagon, 1);
    expect([wagon, w.db.container.all().filter(({ kind }) => kind === 'hold')]).toEqual([{ ...car(), cargo: { slots: 8, stacks: wagon.cargo.stacks } }, []]);
  });
});

describe('a move that is cut off half way', () => {
  const prepare = () => {
    const w = storageWorld({ ship: true, aboard: false }); w.open(alice, CHEST); armful(w); armful(w, 60n);
    w.db.world_placeable.id.update({ ...w.db.world_placeable.id.find(60n)!, carriedBy: undefined });
    w.give(alice, 'hotbar', 0, w.filled('quiver_hunter', 1n, [arrows(20)])); w.give(alice, 'hotbar', 1, { itemKind: 'quiver_basket' });
    w.put(CHEST, 0, wood(3));
    return w;
  };
  const moves: Record<string, (w: StorageWorld) => unknown> = {
    'a pouch into a chest': w => w.call(alice, 'moveOpenMenuItem', move('hotbar', 0, 'chest', 4)),
    'a pouch against something in a chest': w => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'chest', index: 0, hotbarIndex: 0 }),
    'the last thing out of a pouch into another': w => w.call(alice, 'moveOpenMenuItem', move('pouch:hotbar:0', 0, 'pouch:hotbar:1', 0, 20)),
    'a chest onto a ship': w => w.call(alice, 'stowCarriedContainer', { boatId: BOAT }),
    'a ship that sinks': (w) => { w.call(alice, 'stowCarriedContainer', { boatId: BOAT }); w.sink(); },
  };
  for (const [name, run] of Object.entries(moves)) it(`${name} is either done or not begun`, () => {
    const whole = prepare(), before = whole.count(); run(whole);
    const writes = whole.log.done;
    expect(writes).toBeGreaterThan(1);
    expect([whole.count(), whole.faults()]).toEqual([before, []]);
    for (let stopAt = 1; stopAt <= writes; stopAt += 1) {
      const w = prepare(); w.log.stopAt = stopAt;
      const state = JSON.stringify([w.goods(), w.db.container.all().length]);
      expect(() => run(w), `${name} at write ${stopAt}`).toThrow('cut_off');
      w.log.stopAt = null;
      expect([w.count(), w.faults()], `${name} at write ${stopAt}`).toEqual([before, []]);
      if (!name.includes('sinks')) {
        expect(JSON.stringify([w.goods(), w.db.container.all().length])).toBe(state);
        // And it can be done again.
        run(w);
        const unnumbered = (goods: readonly string[]) => goods.map(entry => entry.replace(/#\d{10,}/u, '#new')).sort();
        expect([w.count(), w.faults(), unnumbered(w.goods())]).toEqual([before, [], unnumbered(whole.goods())]);
      }
    }
  });
});

it('is seen by whoever has it, down to the pouch in the chest in the hold', () => {
  const w = storageWorld({ ship: true, aboard: false }); armful(w); w.call(alice, 'stowCarriedContainer', { boatId: BOAT });
  const seen = (who: typeof alice, trade?: string) => filledCellsInSight(w.db as never, who as never, trade, who as never).map(({ itemKind, quantity }) => `${itemKind}x${quantity}`).sort();
  expect(seen(alice)).toEqual(['arrowx20', 'chestx1', 'quiver_hunterx1', 'woodx12']);
  expect(seen(bob)).toEqual([]);
  // In a trade the other side sees what is in the pouch, and nothing else.
  w.give(alice, 'hotbar', 1, w.filled('quiver_basket', 90n, [arrows(3)]));
  expect(seen(bob, 'trade')).toEqual([]);
  w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 1, tradeSlot: 0, quantity: 1 });
  expect(seen(bob, 'trade')).toEqual(['arrowx3']);
});

it('is seen in a freight car by the account the car belongs to, whichever of its characters plays', () => {
  const w = storageWorld(), wagon = { cargo: { slots: FREIGHT_PLACES, stacks: [] } };
  stowInWagon(w.db as never, wagon as never, row(w.filled('chest', 1n, [wood(5), w.filled('quiver_hunter', 2n, [arrows(3)])])) as never, FREIGHT_PLACES, alice as never);
  const seen = (keeper: typeof alice) => filledCellsInSight(w.db as never, bob as never, undefined, keeper as never).map(({ itemKind, quantity }) => `${itemKind}x${quantity}`).sort();
  expect(seen(alice)).toEqual(['arrowx3', 'quiver_hunterx1', 'woodx5']);
  expect(seen(bob)).toEqual([]);
});

it('finds every kind of fault', () => {
  const w = storageWorld(); w.give(alice, 'hotbar', 0, { itemKind: 'chest', contents: 7n }); w.put(8n, 0, wood(1)); w.filled('chest', 9n, [wood(1)]);
  w.give(alice, 'hotbar', 1, w.filled('quiver_hunter', 10n, [arrows(1)])); w.give(alice, 'hotbar', 2, { itemKind: 'quiver_hunter', contents: 10n });
  w.give(alice, 'hotbar', 3, w.filled('quiver_hunter', 11n, []));
  expect(w.faults()).toEqual([
    'packed 9 is named 0 times', 'pouch 10 is named 2 times', '7 is named but does not exist', 'goods under 8 belong to nobody', 'pouch 11 is empty',
  ]);
});

/** Hundreds of moves by hands that try anything, with pouches opened wherever they lie. */
it.each([1, 2, 3])('keeps everything through random moves (seed %i)', (seed) => {
  let state = seed;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const w = storageWorld({ ship: true }); w.open(alice, CHEST); w.open(bob, CHEST);
  w.give(alice, 'hotbar', 0, w.filled('quiver_hunter', 1n, [arrows(20), arrows(4)])); w.give(alice, 'hotbar', 1, { itemKind: 'quiver_basket' });
  w.give(alice, 'hotbar', 2, arrows(60)); w.give(bob, 'hotbar', 0, w.filled('quiver_bolts', 2n, [arrows(9)])); w.give(bob, 'hotbar', 1, wood(50));
  w.put(CHEST, 0, { itemKind: 'quiver_hunter' }); w.put(CHEST, 1, arrows(33)); w.launch();
  w.put(hold(w).container, 0, w.filled('chest', 3n, [wood(9)]));
  const before = w.count(), places = ['hotbar', 'hotbar', 'chest', 'chest', 'backpack', 'stash', 'cargo:71'];
  const at = () => { const container = pick(places), index = Math.floor(random() * 4); return random() < 0.4 ? { container: `pouch:${container}:${index}`, index: Math.floor(random() * 4) } : { container, index }; };
  let done = 0;
  for (let turn = 0; turn < 500; turn += 1) {
    const who = pick([alice, bob]), from = at(), to = at();
    try {
      w.call(who, ...(pick([
        ['moveOpenMenuItem', move(from.container, from.index, to.container, to.index, pick([1, 5, 20]))],
        ['quickMoveMenuItem', { fromContainer: from.container, fromIndex: from.index, toContainers: [to.container] }],
        ['inventoryCursorClick', { ...from, button: pick(['left', 'right']) }], ['inventoryCursorClick', { ...to, button: 'left' }],
        ['sortMenuContainer', { container: from.container }], ['inventoryCursorSwapHotbar', { ...from, hotbarIndex: Math.floor(random() * 4) }],
      ]) as [string, unknown]));
      done += 1;
    } catch (error) {
      // A refusal of the game, not a broken table or a bug.
      expect((error as Error).message).not.toMatch(/^(row_|fixture_|container_(missing|number_taken|cell))/u);
      expect((error as Error).message).toMatch(/^[a-z]+(_[a-z]+)+$/u);
    }
    if (turn % 10 === 0) expect([w.count(), w.faults()], `turn ${turn}`).toEqual([before, []]);
  }
  expect([w.count(), w.faults()]).toEqual([before, []]);
  expect(done).toBeGreaterThan(120);
});
