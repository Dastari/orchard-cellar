import { describe, expect, it } from 'vitest';
import {
  BOOTSTRAP_ITEM_CONTAINER_CONTENT, CONTAINER_SIZES, bootstrapContentRegistry, buildDenseContainer, cargoChanges, cargoContainer,
  clickContainerSlot, consumeCraftingRecipeDefinition, containerAcceptsStack, diffDenseContainer, distributeItemStack,
  fillCraftingRecipeFromInventory, insertItemStack, insertItemStackPartial, itemContainerContentResolver, mayGoInto, moveItemStacks,
  parseItemDefinition, pickupAllToCursor, planMerchantSale, playerPlaceSize, quickCraftCursorStack, quickMoveAllMatchingStacks,
  quickMoveItemStack, runtimeItemContainerSize, runtimeObjectContainerSize, runtimeStoredStackCodec, sortAndStackContainer,
  bootstrapContentDefinitions, goodsRuleAccepts, runtimeItemHolds, validateContentDefinitions, type ItemContentDefinition,
  type ContainerSize, type ContainerSnapshot, type ItemStack, type RecipeDefinition,
} from './index.js';
import { registryWithBook } from './content/book.fixture.js';
import { FREIGHT_GOODS, move as moveFreight, type Stack as FreightStack } from './railway/freight.js';
import { makePiece } from './trades.js';

const registry = bootstrapContentRegistry();
const content = itemContainerContentResolver(registry);
const place = (id: string, size: ContainerSize | undefined, slots: readonly (ItemStack | null)[], more: Partial<ContainerSnapshot> = {}): ContainerSnapshot => ({
  id, capacity: slots.length, slots, ...(size === undefined ? {} : { size }), ...more,
});
const filled = (itemKind: string, contents: bigint): ItemStack => ({ itemKind, quantity: 1, contents });
const bag = filled('quiver_hunter', 1n), chest = filled('chest', 2n), boat = filled('boat', 3n);

describe('the storage rule (Craft-D5)', () => {
  it('lets something filled only into a bigger size', () => {
    const table = CONTAINER_SIZES.map(size => CONTAINER_SIZES.filter(host => mayGoInto({ size, filled: true }, host)));
    expect(table).toEqual([['large', 'vehicle'], ['vehicle'], []]);
  });
  it('treats an empty container as an ordinary item, everywhere', () => {
    for (const size of [...CONTAINER_SIZES, null]) for (const host of [...CONTAINER_SIZES, null]) expect(mayGoInto({ size, filled: false }, host)).toBe(true);
  });
  it('takes nothing filled where either side has no size', () => {
    for (const size of CONTAINER_SIZES) {
      expect(mayGoInto({ size, filled: true }, null)).toBe(false);
      expect(mayGoInto({ size: null, filled: true }, size)).toBe(false);
    }
  });
  it('knows the places a player has', () => {
    expect(['hotbar', 'equipment', 'stash', 'backpack', 'crafting', 'toString'].map(playerPlaceSize))
      .toEqual(['large', 'large', 'large', 'large', null, null]);
  });
});

describe('sizes in the content', () => {
  it('are one of three words', () => {
    const chestRow = { ...registry.items.get('item:chest') };
    expect(parseItemDefinition(chestRow).containerSize).toBe('large');
    expect(() => parseItemDefinition({ ...chestRow, containerSize: 'huge' })).toThrow('containerSize');
  });
  it('are given to pouches, chests and boats, and not to the backpack that is worn', () => {
    const of = (kind: string) => runtimeItemContainerSize(registry, kind);
    expect(['backpack', 'travellers_pack', 'quiver_hunter', 'chest', 'barrel', 'boat', 'orchard_sloop', 'wood'].map(of))
      .toEqual([null, null, 'small', 'large', 'large', 'vehicle', 'vehicle', null]);
    for (const item of registry.items.values()) if (item.equip?.inventoryCapacity !== undefined) expect(item.containerSize, item.id).toBeUndefined();
  });
  it('are given to every placed container that is there to store things, and to no oven or press', () => {
    for (const object of registry.objects.values()) {
      if (object.components.container === undefined) continue;
      const works = object.components.processor !== undefined && object.id !== 'object:barrel';
      expect(runtimeObjectContainerSize(registry, object), object.id).toBe(works ? null : 'large');
    }
  });
});

describe('the goods a container takes', () => {
  const tags = (...list: string[]) => (tag: string) => list.includes(tag);
  it('are those with at least one of its tags and none it refuses', () => {
    const satchel = { takes: ['item.herb', 'item.potion'], refuses: ['item.poison'] };
    expect([tags('item.herb'), tags('item.herb', 'item.reagent'), tags('item.reagent'), tags('item.potion', 'item.poison'), tags()].map(has => goodsRuleAccepts(satchel, has)))
      .toEqual([true, true, false, false, false]);
    expect(goodsRuleAccepts({ refuses: ['item.poison'] }, tags())).toBe(true);
  });
  const quiver = () => place('quiver', 'small', [null, null], { goods: runtimeItemHolds(registry, 'quiver_hunter')! });
  it('are asked on every way in, as the sizes are', () => {
    for (const [itemKind, allowed] of [['arrow', true], ['iron_bar', false], ['quiver_basket', false], ['chest', false]] as const) {
      const stack: ItemStack = { itemKind, quantity: 1 }, all = { hand: place('hand', 'large', [stack]), quiver: quiver() };
      const at = { fromContainer: 'hand', fromIndex: 0 };
      expect(moveItemStacks(all, { ...at, toContainer: 'quiver', toIndex: 0, quantity: 1 }, content).ok, itemKind).toBe(allowed);
      expect(quickMoveItemStack(all, { ...at, toContainers: ['quiver'] }, content).ok, itemKind).toBe(allowed);
      expect(quickMoveAllMatchingStacks(all, { itemKind, fromContainers: ['hand'], toContainers: ['quiver'] }, content).ok, itemKind).toBe(allowed);
      expect(distributeItemStack(all, { ...at, targets: [{ container: 'quiver', index: 0 }, { container: 'quiver', index: 1 }] }, content).ok, itemKind).toBe(allowed);
      expect(clickContainerSlot(all, stack, { container: 'quiver', index: 0, button: 'left' }, content).ok, itemKind).toBe(allowed);
      expect(quickCraftCursorStack(all, stack, { mode: 'even', targets: [{ container: 'quiver', index: 0 }] }, content).ok, itemKind).toBe(allowed);
      expect(insertItemStack(quiver(), stack).ok, itemKind).toBe(allowed);
      expect(insertItemStackPartial(quiver(), stack, content).ok, itemKind).toBe(allowed);
    }
    const swap = { quiver: { ...quiver(), slots: [{ itemKind: 'arrow', quantity: 3 }, null] }, hand: place('hand', 'large', [{ itemKind: 'iron_bar', quantity: 3 }]) };
    expect(moveItemStacks(swap, { fromContainer: 'quiver', fromIndex: 0, toContainer: 'hand', toIndex: 0, quantity: 3 }, content)).toEqual({ ok: false, code: 'slot_rejects_item' });
  });
  it('are written on the item, and only on a container', () => {
    const row = (more: object) => ({ ...registry.items.get('item:quiver_hunter'), ...more });
    expect(parseItemDefinition(row({})).holds).toEqual({ places: 6, columns: 3, words: 'Arrows, bolts', takes: ['ammo.arrow', 'ammo.bolt'] });
    expect(() => parseItemDefinition(row({ holds: { places: 6, takes: [] } }))).toThrow('holds.takes');
    for (const [field, value] of [['columns', 0], ['columns', 11], ['rows', 13], ['words', '']] as const)
      expect(() => parseItemDefinition(row({ holds: { places: 6, takes: ['ammo.arrow'], [field]: value } })), field).toThrow(`holds.${field}`);
    expect(() => parseItemDefinition({ ...registry.items.get('item:wood'), holds: { takes: ['ammo.arrow'] } })).toThrow('only a container');
    // A chest for certain goods names them too, and even pouches; its places belong to the object that stands there.
    const large = { ...registry.items.get('item:chest'), holds: { takes: ['item.document', 'container.capsa'], refuses: ['item.letter'] } };
    expect(parseItemDefinition(large).holds).toEqual(large.holds);
    expect(() => parseItemDefinition({ ...large, holds: { places: 3 } })).toThrow('holds.places');
  });
  it('are named by every small container, and never include a container', () => {
    const all = bootstrapContentDefinitions();
    const problems = (change: Partial<ItemContentDefinition>, authoredIds: 'all' | ReadonlySet<string> = 'all') => {
      const report = validateContentDefinitions(all.map(entry => entry.id === 'item:quiver_hunter' ? parseItemDefinition({ ...entry, ...change }) : entry), { authoredIds });
      return [report.errors, report.warnings].map(list => list.filter(({ path }) => path?.startsWith('holds')).map(({ message }) => message));
    };
    expect(problems({})).toEqual([[], []]);
    expect(problems({ holds: { places: 4 } })[0]).toHaveLength(1);
    expect(problems({ holds: { places: 4, takes: ['ammo.arrow', 'item.quiver'] } })[0]).toHaveLength(3);
    expect(problems({ holds: { places: 4, takes: ['ammo.arrow', 'item.quiver'], refuses: ['item.quiver'] } })[0]).toEqual([]);
    // Content that is live already still loads.
    expect(problems({ holds: { places: 4 } }, new Set())).toMatchObject([[], [expect.any(String)]]);
  });

  it('lets a Spell Pouch hold all twelve made spell ingredients, and refuses raw herbs and containers', () => {
    expect(runtimeItemContainerSize(registry, 'spell_pouch')).toBe('small');
    const holds = runtimeItemHolds(registry, 'spell_pouch')!;
    expect(holds).toEqual({ places: 12, columns: 4, words: 'Spell ingredients', takes: ['spell.ingredient'] });
    const pouch = () => place('pouch', 'small', Array.from({ length: holds.places! }, () => null), { goods: holds });
    const allowed = [
      'fire_salt', 'ember_phial', 'cinder_heart',
      'charged_dust', 'storm_glass', 'bottled_storm',
      'moon_powder', 'moon_oil', 'full_moon_draught',
      'grave_dust', 'ichor_vial', 'black_candle',
    ];
    for (const itemKind of allowed) {
      expect(insertItemStack(pouch(), { itemKind, quantity: 99 }).ok, itemKind).toBe(true);
    }
    for (const refused of ['fireleaf', 'moonwort', 'graveroot', 'crystal_shard', 'arrow', 'spell_pouch', 'quiver_hunter', 'chest']) {
      expect(insertItemStack(pouch(), { itemKind: refused, quantity: 1 }).ok, refused).toBe(false);
    }
  });
});

describe('a container with parts', () => {
  const books = registryWithBook(registry), bookContent = itemContainerContentResolver(books), goods = runtimeItemHolds(books, 'test_book')!;
  const book = (...slots: readonly (ItemStack | null)[]) => place('book', 'small', Array.from({ length: 15 }, (_, index) => slots[index] ?? null), { goods });
  const one = (itemKind: string, quantity = 1): ItemStack => ({ itemKind, quantity });
  it('counts all places and takes what any part takes, each in its own places', () => {
    expect([goods.places, goods.takes]).toEqual([15, ['spell.chapter', 'spell.page']]);
    const into = (itemKind: string, toIndex: number) => moveItemStacks({ hand: place('hand', 'large', [one(itemKind)]), book: book() }, { fromContainer: 'hand', fromIndex: 0, toContainer: 'book', toIndex, quantity: 1 }, bookContent).ok;
    expect([0, 2, 3, 14].map(index => [into('test_chapter_ice', index), into('test_page_1', index), into('arrow', index)]))
      .toEqual([[true, false, false], [true, false, false], [false, true, false], [false, true, false]]);
  });
  it('keeps each kind in its part when all goes in at once and when it is sorted', () => {
    const hand = place('hand', 'large', [one('test_page_2', 4), one('test_chapter_ice')]);
    const pages = quickMoveItemStack({ hand, book: book() }, { fromContainer: 'hand', fromIndex: 0, toContainers: ['book'] }, bookContent);
    expect(pages.ok && pages.containers['book']!.slots[3]).toMatchObject({ itemKind: 'test_page_2', quantity: 4 });
    const sorted = sortAndStackContainer(book(null, one('test_chapter_ice'), one('test_chapter_fire'), null, one('test_page_3'), one('test_page_1', 2), one('test_page_1')), bookContent);
    expect(sorted.ok && sorted.container.slots.map(slot => slot === null ? '' : `${slot.itemKind}x${slot.quantity}`).slice(0, 6))
      .toEqual(['test_chapter_firex1', 'test_chapter_icex1', '', 'test_page_1x3', 'test_page_3x1', '']);
  });
  it('is written part by part on the item', () => {
    const parts = [{ places: 3, words: 'Chapters', takes: ['spell.chapter'], resting: true }, { places: 12, words: 'Pages', takes: ['spell.page'] }];
    const row = (holds: object) => ({ ...registry.items.get('item:quiver_hunter'), holds });
    expect(parseItemDefinition(row({ parts })).holds).toEqual({ parts });
    for (const [holds, error] of [[{ parts, places: 4 }, 'holds.places'], [{ parts, takes: ['ammo.arrow'] }, 'holds.takes'], [{ parts: [parts[0]] }, 'holds.parts'], [{ parts: [parts[0], { ...parts[1], takes: [] }] }, 'takes'],
      [{ parts: [parts[0], { places: 2, takes: ['spell.page'] }] }, 'words'], [{ parts: [parts[0], { ...parts[1], resting: 1 }] }, 'resting']] as const) expect(() => parseItemDefinition(row(holds)), error).toThrow(error);
    // It is a small container like any other: no part takes a container.
    const problems = (holds: object) => validateContentDefinitions(bootstrapContentDefinitions().map(entry => entry.id === 'item:quiver_hunter' ? parseItemDefinition({ ...entry, holds }) : entry), { authoredIds: 'all' })
      .errors.filter(({ path }) => path?.startsWith('holds'));
    expect(problems({ parts })).toEqual([]); expect(problems({ parts: [parts[0], { ...parts[1], takes: ['item.quiver'] }] })).toHaveLength(3);
  });
});

describe('every move in the sim asks the rule', () => {
  const world = () => ({
    backpack: place('backpack', 'small', [null, null, null]), chest: place('chest', 'large', [null, null, null]),
    hold: place('hold', 'vehicle', [null, null, null]), furnace: place('furnace', undefined, [null, null, null]),
    hand: place('hand', 'vehicle', [bag, chest, boat]),
  });
  const wanted: Record<string, readonly boolean[]> = {
    backpack: [false, false, false], chest: [true, false, false], hold: [true, true, false], furnace: [false, false, false],
  };
  for (const target of Object.keys(wanted)) it(`into the ${target}`, () => {
    [bag, chest, boat].forEach((stack, fromIndex) => {
      const allowed = wanted[target]![fromIndex];
      const at = { fromContainer: 'hand', fromIndex }, note = `${stack.itemKind} into ${target}`;
      expect(moveItemStacks(world(), { ...at, toContainer: target, toIndex: 0, quantity: 1 }, content).ok, note).toBe(allowed);
      expect(quickMoveItemStack(world(), { ...at, toContainers: [target] }, content).ok, note).toBe(allowed);
      expect(quickMoveAllMatchingStacks(world(), { itemKind: stack.itemKind, fromContainers: ['hand'], toContainers: [target] }, content).ok, note).toBe(allowed);
      expect(distributeItemStack(world(), { ...at, targets: [{ container: target, index: 0 }, { container: target, index: 1 }] }, content).ok, note).toBe(allowed);
      expect(clickContainerSlot(world(), stack, { container: target, index: 0, button: 'right' }, content).ok, note).toBe(allowed);
      expect(quickCraftCursorStack(world(), stack, { mode: 'even', targets: [{ container: target, index: 0 }] }, content).ok, note).toBe(allowed);
      const host = world()[target as 'chest'];
      expect(insertItemStack(host, stack).ok, note).toBe(allowed);
      expect(insertItemStackPartial(host, stack, content).ok, note).toBe(allowed);
      expect(containerAcceptsStack(host, stack, content), note).toBe(allowed);
    });
  });

  it('says no to a swap that would push something filled back into a place too small for it', () => {
    const swap = { fromContainer: 'backpack', fromIndex: 0, toContainer: 'chest', toIndex: 0, quantity: 5 };
    const both = { backpack: place('backpack', 'small', [{ itemKind: 'wood', quantity: 5 }]), chest: place('chest', 'large', [bag]) };
    expect(moveItemStacks(both, swap, content)).toEqual({ ok: false, code: 'slot_rejects_item' });
    expect(moveItemStacks({ ...both, chest: place('chest', 'large', [{ itemKind: 'quiver_hunter', quantity: 1 }]) }, swap, content).ok).toBe(true);
  });
  it('leaves a filled chest where it is when it is clicked, and lets a filled bag into the hand', () => {
    const hold = { hold: place('hold', 'vehicle', [bag, chest]) };
    for (const cursor of [null, { itemKind: 'wood', quantity: 2 }]) {
      expect(clickContainerSlot(hold, cursor, { container: 'hold', index: 1, button: 'left' }, content)).toEqual({ ok: false, code: 'slot_rejects_item' });
      expect(clickContainerSlot(hold, cursor, { container: 'hold', index: 0, button: 'right' }, content)).toMatchObject({ ok: true, cursor: bag });
    }
  });
  it('goes on to the next place that may hold it', () => {
    const moved = quickMoveItemStack(world(), { fromContainer: 'hand', fromIndex: 0, toContainers: ['backpack', 'furnace', 'chest'] }, content);
    expect(moved.ok && [moved.containers.backpack!.slots[0], moved.containers.chest!.slots[0]]).toEqual([null, bag]);
  });
  it('moves the empty ones of a kind and leaves the filled one', () => {
    const from = { hotbar: place('hotbar', 'large', [chest, { itemKind: 'chest', quantity: 2 }]), chest: place('chest', 'large', [null]) };
    const moved = quickMoveAllMatchingStacks(from, { itemKind: 'chest', fromContainers: ['hotbar'], toContainers: ['chest'] }, content);
    expect(moved.ok && [moved.containers.hotbar!.slots, moved.containers.chest!.slots]).toEqual([[chest, null], [{ itemKind: 'chest', quantity: 2 }]]);
  });
  it('tells a place that never takes it from one that is full', () => {
    const quick = (to: string) => quickMoveItemStack(world(), { fromContainer: 'hand', fromIndex: 1, toContainers: [to] }, content);
    expect(quick('chest')).toEqual({ ok: false, code: 'slot_rejects_item' });
  });
  it('leaves everything as it was when the bigger place is full', () => {
    const before = { hotbar: place('hotbar', 'large', [bag]), chest: place('chest', 'large', [{ itemKind: 'quiver_hunter', quantity: 1 }]) };
    const copy = structuredClone(before);
    expect(quickMoveItemStack(before, { fromContainer: 'hotbar', fromIndex: 0, toContainers: ['chest'] }, content)).toEqual({ ok: false, code: 'container_full' });
    expect(before).toEqual(copy);
  });
  it('lets a stack change its place inside a container that would not take it now, and sort', () => {
    const odd = { backpack: place('backpack', 'small', [{ itemKind: 'wood', quantity: 3 }, bag, null]) };
    expect(moveItemStacks(odd, { fromContainer: 'backpack', fromIndex: 1, toContainer: 'backpack', toIndex: 2, quantity: 1 }, content).ok).toBe(true);
    const sorted = sortAndStackContainer(odd.backpack, content);
    expect(sorted.ok && sorted.container.slots.filter(stack => stack?.contents === 1n)).toHaveLength(1);
  });
});

describe('ways around the rule', () => {
  it('does not fill a bag that lies in a bag', () => {
    const wood: ItemStack = { itemKind: 'wood', quantity: 5 };
    const start = { hotbar: place('hotbar', 'large', [{ itemKind: 'quiver_basket', quantity: 1 }, wood]), backpack: place('backpack', 'small', [null]) };
    // The empty bag is an ordinary item, so it may go in.
    const inside = moveItemStacks(start, { fromContainer: 'hotbar', fromIndex: 0, toContainer: 'backpack', toIndex: 0, quantity: 1 }, content);
    expect(inside.ok).toBe(true);
    const move = { fromContainer: 'hotbar', fromIndex: 1, toContainer: 'inner', toIndex: 0, quantity: 5 };
    const inner = (lyingIn: ContainerSize | null | undefined) => ({
      hotbar: start.hotbar, inner: place('inner', 'small', [null], lyingIn === undefined ? {} : { lyingIn }),
    });
    expect(moveItemStacks(inner('small'), move, content)).toEqual({ ok: false, code: 'slot_rejects_item' });
    expect(quickMoveItemStack(inner('small'), { fromContainer: 'hotbar', fromIndex: 1, toContainers: ['inner'] }, content).ok).toBe(false);
    expect(clickContainerSlot(inner('small'), wood, { container: 'inner', index: 0, button: 'left' }, content).ok).toBe(false);
    expect(moveItemStacks(inner(null), move, content).ok).toBe(false);
    // The same bag in a chest or on the ground takes things.
    expect(moveItemStacks(inner('large'), move, content).ok).toBe(true);
    expect(moveItemStacks(inner(undefined), move, content).ok).toBe(true);
  });
  it('never merges, splits or multiplies a filled container', () => {
    const empty: ItemStack = { itemKind: 'chest', quantity: 4 };
    const hold = { hold: place('hold', 'vehicle', [chest, empty, filled('chest', 9n), null]) };
    expect(quickMoveItemStack({ ...hold, other: place('other', 'vehicle', [empty]) }, { fromContainer: 'hold', fromIndex: 0, toContainers: ['other'] }, content).ok).toBe(false);
    expect(pickupAllToCursor(hold, { itemKind: 'chest', quantity: 1 }, ['hold'], content)).toMatchObject({ ok: true, movedQuantity: 4 });
    const sorted = sortAndStackContainer(hold.hold, content);
    expect(sorted.ok && sorted.container.slots).toEqual([empty, chest, filled('chest', 9n), null]);
    // A row that says "two of the same filled chest" is broken and goes nowhere.
    const broken = { hold: place('hold', 'vehicle', [{ ...chest, quantity: 2 }, null]) };
    expect(moveItemStacks(broken, { fromContainer: 'hold', fromIndex: 0, toContainer: 'hold', toIndex: 1, quantity: 1 }, content).ok).toBe(false);
  });
  it('never uses one up as an ingredient, for sale or at a bench', () => {
    const recipe: RecipeDefinition = { id: 'from_chest', kind: 'shapeless', inputs: { chest: 1 }, output: { itemKind: 'wood', quantity: 1 } } as never;
    expect(consumeCraftingRecipeDefinition(place('crafting', undefined, [chest]), recipe)).toEqual({ ok: false, code: 'recipe_inputs_missing' });
    expect(consumeCraftingRecipeDefinition(place('crafting', undefined, [{ itemKind: 'chest', quantity: 1 }]), recipe).ok).toBe(true);
    const carried = (stack: ItemStack) => ({ hotbar: place('hotbar', 'large', [stack, null]), backpack: place('backpack', 'small', [null]) });
    expect(makePiece(carried(chest), recipe, content)).toEqual({ ok: false, code: 'recipe_inputs_missing' });
    expect(planMerchantSale(carried(chest), [{ itemKind: 'chest', quantity: 1 }])).toEqual({ ok: false, code: 'sale_quantity_missing' });
    expect(planMerchantSale(carried({ itemKind: 'chest', quantity: 1 }), [{ itemKind: 'chest', quantity: 1 }]).ok).toBe(true);
    const grid = { ...carried(chest), crafting: place('crafting', undefined, Array.from({ length: 9 }, () => null)) };
    const filledIn = fillCraftingRecipeFromInventory(grid, 'from_chest', content, recipe);
    expect(filledIn).toMatchObject({ ok: true, movedQuantity: 0 });
  });
});

describe('storing it', () => {
  const codec = runtimeStoredStackCodec(registry);
  it('keeps the contents through the row codec and sees two filled chests as different', () => {
    const row = { index: 0, itemKind: 'chest', quantity: 1, durability: 0, lit: true, contents: 7n };
    const build = buildDenseContainer({ id: 'x', capacity: 2, cells: [row], codec, size: 'vehicle' });
    expect(build.container).toMatchObject({ size: 'vehicle', slots: [{ itemKind: 'chest', contents: 7n }, null] });
    expect(diffDenseContainer(build, build.container, codec).upserts).toEqual([]);
    const other = { ...build.container, slots: [{ ...build.container.slots[0]!, contents: 8n }, null] };
    expect(diffDenseContainer(build, other, codec).upserts).toMatchObject([{ index: 0, stack: { contents: 8n } }]);
    expect(() => buildDenseContainer({ id: 'x', capacity: 1, cells: [{ ...row, quantity: 2 }], codec })).toThrow('container_cell_row_invalid');
  });
  it("makes a ship's hold a vehicle, and keeps a filled chest in it whole", () => {
    const hold = { id: 1n, boatId: 2n, capacity: 2, cells: [] };
    const container = cargoContainer(hold, codec);
    expect(container.size).toBe('vehicle');
    expect(cargoChanges(hold, { ...container, slots: [chest, null] }, codec)).toMatchObject([{ index: 0, itemKind: 'chest', contents: 2n }]);
    const gear = { itemKind: 'copper_sword', quantity: 1, gear: { id: 1n } as never };
    expect(() => cargoChanges(hold, { ...container, slots: [gear, null] }, codec)).toThrow('item_not_tradeable');
  });
});

describe('a freight wagon', () => {
  it('takes counted goods only: by hand no container at all, and by hand or loader nothing filled', () => {
    for (const kind of FREIGHT_GOODS) expect(runtimeItemContainerSize(registry, kind), kind).toBeNull();
    const load = (stack: FreightStack) => moveFreight({ slots: 1, stacks: [stack] }, { slots: 8, stacks: [] }, stack);
    expect(load({ kind: 'wood', count: 5 })).toBe(true);
    // A stack that says more than kind and count is refused whole, never cut down to its count.
    expect(load({ kind: 'chest', count: 1, contents: 2n } as FreightStack)).toBe(false);
    expect(moveFreight({ slots: 1, stacks: [{ kind: 'wood', count: 5 }] }, { slots: 8, stacks: [{ kind: 'chest', count: 1, contents: 2n } as FreightStack] }, { kind: 'wood', count: 5 })).toBe(false);
  });
  it('would take filled chests and bags as a vehicle, and no filled boat', () => {
    const wagon = place('wagon', 'vehicle', [null]);
    expect([bag, chest, boat].map(stack => containerAcceptsStack(wagon, stack, content))).toEqual([true, true, false]);
  });
});

/** Thousands of moves by hands that try anything. Whatever is refused changes nothing; whatever is done keeps every
 * item, keeps every filled container exactly once, and never leaves one in a place too small for it. */
describe('random moves', () => {
  const random = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  it.each([1, 2, 3, 4])('keep everything and the rule (seed %i)', (seed) => {
    const next = random(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let containers: Readonly<Record<string, ContainerSnapshot>> = {
      hotbar: place('hotbar', 'large', [bag, { itemKind: 'wood', quantity: 60 }, null, { itemKind: 'chest', quantity: 3 }]),
      backpack: place('backpack', 'small', [{ itemKind: 'quiver_hunter', quantity: 1 }, { itemKind: 'wood', quantity: 90 }, null]),
      chest: place('chest', 'large', [filled('quiver_basket', 4n), null, { itemKind: 'stone', quantity: 10 }]),
      hold: place('hold', 'vehicle', [chest, filled('barrel', 5n), null, null]),
      furnace: place('furnace', undefined, [null, null]),
      inBag: place('inBag', 'small', [null, null], { lyingIn: 'small' }),
    };
    let cursor: ItemStack | null = null, done = 0;
    const ids = Object.keys(containers);
    const count = () => {
      const totals: Record<string, number> = {}, seen: string[] = [];
      for (const stack of [cursor, ...ids.flatMap(id => containers[id]!.slots)]) if (stack !== null) {
        totals[stack.itemKind] = (totals[stack.itemKind] ?? 0) + stack.quantity;
        if (stack.contents !== undefined) seen.push(`${stack.itemKind}:${stack.contents}:${stack.quantity}`);
      }
      return { totals: Object.fromEntries(Object.entries(totals).sort()), seen: seen.sort() };
    };
    const before = count();
    for (let turn = 0; turn < 3000; turn += 1) {
      const from = pick(ids), to = pick(ids);
      const fromIndex = Math.floor(next() * containers[from]!.capacity), toIndex = Math.floor(next() * containers[to]!.capacity);
      const quantity = pick([1, 2, containers[from]!.slots[fromIndex]?.quantity ?? 1]);
      const targets = [{ container: to, index: toIndex }, { container: pick(ids), index: 0 }];
      const kind = Math.floor(next() * 7);
      if (kind < 3) {
        const click: ReturnType<typeof clickContainerSlot> = kind === 0 ? clickContainerSlot(containers, cursor, { container: to, index: toIndex, button: pick(['left', 'right']) }, content)
          : kind === 1 ? quickCraftCursorStack(containers, cursor, { mode: pick(['even', 'one_each']), targets }, content)
            : pickupAllToCursor(containers, cursor, ids, content);
        if (click.ok) { containers = click.containers; cursor = click.cursor; done += 1; }
      } else if (kind === 6) {
        const sorted = sortAndStackContainer(containers[from]!, content);
        if (sorted.ok) { containers = { ...containers, [from]: sorted.container }; done += 1; }
      } else {
        const moved = kind === 3 ? moveItemStacks(containers, { fromContainer: from, fromIndex, toContainer: to, toIndex, quantity }, content)
          : kind === 4 ? quickMoveItemStack(containers, { fromContainer: from, fromIndex, toContainers: [to, pick(ids)] }, content)
            : distributeItemStack(containers, { fromContainer: from, fromIndex, quantity, targets }, content);
        if (moved.ok) { containers = moved.containers; done += 1; }
      }
      for (const id of ids) for (const stack of containers[id]!.slots) if (stack !== null) {
        expect(containerAcceptsStack(containers[id]!, stack, content), `${stack.itemKind} in ${id}`).toBe(true);
      }
    }
    expect(count()).toEqual(before);
    expect(done).toBeGreaterThan(600);
  });
});

it('gives previews the same sizes as the live content', () => {
  for (const kind of ['chest', 'quiver_hunter', 'boat', 'wood']) {
    expect(BOOTSTRAP_ITEM_CONTAINER_CONTENT.containerSizeFor!(kind)).toBe(runtimeItemContainerSize(registry, kind));
  }
});
