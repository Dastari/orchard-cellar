import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import * as cells from './container-cells.js';
import { checkManifest } from './player-freight.js';
vi.mock('spacetimedb/server', () => ({ SenderError: Error }));

/**
 * Storage inside storage (Craft-D5) on the server: the real reducers of index.ts run against in-memory tables, each
 * call as one transaction. No table stores contents yet, so the filled containers here are rows with one more value.
 * Moves the rule forbids are refused; moves it allows are refused too, until the tables can hold them, and never cut
 * a filled container down to an empty one.
 */
type Row = Record<string, unknown>;
const text = (value: unknown): string => Array.isArray(value) ? value.map(text).join('|')
  : typeof value === 'object' && value !== null && 'toHexString' in value ? (value as { toHexString(): string }).toHexString() : String(value);

function table(primary: string, indexes: Record<string, (row: Row) => unknown> = {}) {
  let rows = new Map<string, Row>();
  let next = 1n;
  const store = (row: Row) => { rows.set(text(row[primary]), { ...row }); return row; };
  const index = { find: (value: unknown) => rows.get(text(value)) ?? null, update: store, delete: (value: unknown) => rows.delete(text(value)) };
  return {
    id: index, [primary]: index, insert: (row: Row) => store(row[primary] === 0n ? { ...row, [primary]: next++ } : row),
    iter: () => [...rows.values()][Symbol.iterator](),
    ...Object.fromEntries(Object.entries(indexes).map(([name, of]) => [name, { filter: (value: unknown) => [...rows.values()].filter(row => text(of(row)) === text(value)) }])),
    all: () => [...rows.values()], save: () => new Map(rows), restore: (saved: Map<string, Row>) => { rows = saved; },
  } as never as { id: typeof index; insert(row: Row): Row; all(): Row[]; save(): Map<string, Row>; restore(saved: Map<string, Row>): void };
}

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
/** The functions and reducers of index.ts by name, with everything else they call given from outside. */
function authority(names: readonly string[], dependencies: Record<string, unknown>) {
  const definitions = names.map((name) => {
    for (const node of source.statements) {
      if (ts.isFunctionDeclaration(node) && node.name?.text === name) return node.getText(source).replace(/^export /u, '');
      if (!ts.isVariableStatement(node)) continue;
      const declaration = node.declarationList.declarations.find(({ name: id }) => id.getText(source) === name);
      if (declaration?.initializer === undefined || !ts.isCallExpression(declaration.initializer)) continue;
      return `const ${name} = ${declaration.initializer.arguments.find(ts.isArrowFunction)!.getText(source)};`;
    }
    throw new Error(`Missing authority ${name}`);
  });
  return new Function(...Object.keys(dependencies), ts.transpileModule(`${definitions.join('\n')}\nreturn {${names.join(',')}};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText)(...Object.values(dependencies)) as Record<string, (...input: unknown[]) => unknown>;
}

const identity = (hex: string) => ({ toHexString: () => hex, isEqual: (other: { toHexString(): string }) => other.toHexString() === hex });
const alice = identity('a1'), bob = identity('b2');
const registry = sim.bootstrapContentRegistry();
const CHEST = 40n, FURNACE = 41n;
interface Stack { itemKind: string; quantity?: number; contents?: bigint }

function world(ship = false) {
  const byOwner = (row: Row) => row['identity'];
  const db = {
    inventory_migration: table('identity'), player_survival: table('identity'),
    player_container_cell: table('id', { by_identity: byOwner, by_identity_container: row => [row['identity'], row['container']] }),
    placeable_container_cell: table('id', { by_placeable: row => row['placeableId'] }),
    world_placeable_slot: table('id', { by_placeable: row => row['placeableId'] }), placeable_container_copy: table('placeableId'),
    world_placeable: table('id'), active_placeable: table('identity'), active_chest: table('identity'), player_position: table('identity'),
    inventory_overflow: table('id', { by_identity: byOwner }), inventory_overflow_retry: table('identity'), inventory_cursor: table('identity'),
    player_skill_node: table('id', { by_identity: byOwner }), world_clock: table('id'), membership: table('identity'), freight_lot: table('id'),
    ship_hold: table('id'), world_item: table('id'), player_trade_offer: table('id'), player_wallet: table('identity'),
  };
  db.world_clock.insert({ id: 0, authorityTick: 10n });
  for (const who of [alice, bob]) {
    db.inventory_migration.insert({ identity: who, containerLayoutVersion: sim.CURRENT_CONTAINER_LAYOUT_VERSION });
    db.player_survival.insert({ identity: who, selectedSlot: 0, debugBackpackSlots: 0 });
    db.player_position.insert({ identity: who, spaceId: 0, x: 0, y: 0, facing: 'down', equippedKind: 'empty', equippedLit: true });
  }
  db.world_placeable.insert({ id: CHEST, kind: 'chest', definitionId: 'object:chest', spaceId: 0, tileX: 0, tileY: 0 });
  db.world_placeable.insert({ id: FURNACE, kind: 'furnace', definitionId: 'object:furnace', spaceId: 0, tileX: 0, tileY: 0 });
  if (ship) db.ship_hold.insert({ id: 71n, boatId: 99n, owner: alice, capacity: 8, cells: [] });
  const none = () => null, nothing = () => {};
  const api = authority([
    'loadOpenMenuInventory', 'writeOpenMenuInventory', 'loadPlayerInventory', 'writePlayerInventory', 'ensurePlaceableContainerCells', 'loadPlaceableCells',
    'loadPlaceableBuild', 'authoredPlaceableDefinition', 'genericPlaceableCapacity', 'genericChest', 'loadHearthStashBuild', 'equippedInventoryCapacity', 'deepPocketsRank',
    'playerSkillRanks', 'accessibleInventoryContainerCapacity', 'inventoryContainerCapacity', 'playerDebugBackpackSlots', 'withSenderErrors',
    'requirePlayerContainerCells', 'sameStoredStack', 'activeItemContainerContent', 'playerInventoryCursor', 'writePlayerInventoryCursor', 'storedStack',
    'storedDurability', 'storedLit', 'moveOpenMenuItem', 'inventoryCursorClick', 'inventoryCursorQuickCraft', 'inventoryCursorSwapHotbar', 'quickMoveMenuItem',
    'quickMoveAllMenuItems', 'distributeOpenMenuItem', 'sortMenuContainer', 'throwMenuItem', 'dropCursorStack', 'dropSelected', 'returnInventoryCursorToStorage',
    'stashOverflow', 'planPlayerOverflowDrain', 'applyPlayerOverflowDrain', 'putInventoryCell', 'writeInventorySlot', 'selectedInventorySlot',
    'hotbarAndBackpackCells', 'carriedCellsInSlotOrder', 'removePlayerCarriedItem', 'removePlayerBuildItem', 'carriedPickupContainer', 'insertPlayerCarriedItem',
    'setTradeOfferItem', 'insertEscrowStacksIntoInventory', 'tradeStack', 'tradeOfferId',
  ], {
    ...sim, ...cells, SenderError: Error, contentRegistry: () => registry, DEFAULT_BACKPACK_CAPACITY: sim.BASE_BACKPACK_CAPACITY, checkManifest,
    riddenShipHold: (ctx: { sender: unknown }) => ctx.sender === alice ? db.ship_hold.id.find(71n) : null,
    spellSlotRestrictions: () => undefined, settleSpellSlots: nothing, requireAuthorizedSender: nothing, accountOf: (who: unknown) => who,
    requirePersistentInventoryAvailable: nothing, hearthStashSessionAvailable: () => true, activeHearthLobbyDefinition: () => ({ stashCapacity: 20 }),
    hearthStashFrameRestrictions: () => ({}), advancePlayerStats: nothing, updateEquippedForIdentity: nothing, refreshSenderQuestsFromInventory: nothing,
    refreshPlayerQuests: nothing, resetTradeAcceptance: nothing, recordPlayerStatistic: nothing, handsOccupiedFor: () => false, mountedNpcFor: none,
    dropWorldItemStack: (_ctx: unknown, drop: Row) => db.world_item.insert({ id: 0n, ...drop }), nextActionStartedTick: () => 1n,
    parseDirection: () => 'down', itemDropPosition: () => ({ x: 0, y: 0 }),
    requireActiveTrade: () => ({ id: 'trade' }), PLAYER_TRADE_OFFER_SLOTS: 8, firstIndexRow: (rows: Iterable<Row>) => [...rows][0] ?? null, processorAdapterForPlaceableBehaviour: none, processorRuntimeForPlaceableBehaviour: none,
    placeableFrameRestrictions: () => ({}), chestWithinReach: () => true, requireWorldModificationAuthorized: nothing, cellarInterfaceForPlaceable: none,
    raisePlaceableSlotChangedEvent: nothing, syncGenericChestLegacyMirror: nothing,
  });
  const ctxFor = (who: typeof alice) => ({ sender: who, timestamp: { microsSinceUnixEpoch: 1n }, db, senderAuth: { jwt: null }, connectionId: null });
  const row = (stack: Stack) => ({ durability: 0, lit: true, quantity: 1, ...stack });
  /** One reducer call: a refusal takes back everything it wrote. */
  const call = (who: typeof alice, name: string, ...input: unknown[]) => {
    const saved = Object.values(db).map(entry => entry.save());
    try { return api[name]!(ctxFor(who), ...input); } catch (error) {
      Object.values(db).forEach((entry, index) => entry.restore(saved[index]!));
      throw error;
    }
  };
  return {
    db, api, call,
    give: (who: typeof alice, container: sim.PlayerContainerId, index: number, stack: Stack) => db.player_container_cell.insert({ id: cells.playerCellId(who as never, container, index), identity: who, container, index, ...row(stack) }),
    put: (placeableId: bigint, index: number, stack: Stack) => db.placeable_container_cell.insert({ id: cells.placeableCellId(placeableId, index), placeableId, index, ...row(stack) }),
    open: (who: typeof alice, placeableId: bigint) => db.active_placeable.insert({ identity: who, placeableId }),
    hold: (who: typeof alice, stack: Stack) => db.inventory_cursor.insert({ identity: who, ...row(stack) }),
    /** Everything anybody has, wherever it lies. */
    goods: () => [...db.player_container_cell.all(), ...db.placeable_container_cell.all(), ...db.inventory_cursor.all(), ...db.inventory_overflow.all(),
      ...db.world_item.all(), ...db.player_trade_offer.all(), ...(db.ship_hold.all().flatMap(ship => ship['cells'] as Row[]))]
      .map(found => `${found['itemKind']}x${found['quantity']}${found['contents'] === undefined ? '' : `#${found['contents']}`}`).sort(),
  };
}
const bag: Stack = { itemKind: 'backpack', contents: 1n }, chest: Stack = { itemKind: 'chest', contents: 2n };
const REFUSED = /slot_rejects_item|container_full|container_not_empty|item_not_tradeable/u;

describe('the size of every place on the server', () => {
  it('comes from the player, the content or the vehicle', () => {
    const w = world(true); w.open(alice, CHEST);
    const sizes = () => Object.fromEntries(Object.entries((w.call(alice, 'loadOpenMenuInventory') as { containers: Record<string, sim.ContainerSnapshot> }).containers).map(([id, { size }]) => [id, size]));
    expect(sizes()).toEqual({ hotbar: 'large', backpack: 'small', equipment: 'large', crafting: undefined, stash: 'large', chest: 'large', 'cargo:71': 'vehicle' });
    w.open(alice, FURNACE);
    expect(sizes()).toMatchObject({ placeable: undefined });
    expect(w.api['carriedPickupContainer']!(w.call(alice, 'loadPlayerInventory', alice))).toMatchObject({ id: 'carried', size: 'small' });
  });
});

describe('forbidden moves are refused and change nothing', () => {
  const ways: readonly (readonly [string, (from: string, index: number, to: string, kind: string) => readonly unknown[]])[] = [
    ['moveOpenMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, toContainer: to, toIndex: 2, quantity: 1 }]],
    ['quickMoveMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, toContainers: [to] }]],
    ['quickMoveAllMenuItems', (from, _index, to, itemKind) => [{ itemKind, fromContainers: [from], toContainers: [to] }]],
    ['distributeOpenMenuItem', (from, index, to) => [{ fromContainer: from, fromIndex: index, targetContainers: [to, to], targetIndexes: [1, 2], quantity: 1 }]],
  ];
  for (const [name, input] of ways) it(name, () => {
    const w = world(true); w.open(alice, CHEST); w.give(alice, 'hotbar', 0, bag); w.give(alice, 'hotbar', 1, chest);
    const before = w.goods();
    // A filled bag into the bag or the grid, a filled chest into a chest, the stash or the bag.
    for (const [index, to] of [[0, 'backpack'], [0, 'crafting'], [1, 'chest'], [1, 'stash'], [1, 'backpack'], [1, 'crafting']] as const) {
      expect(() => w.call(alice, name, ...input('hotbar', index, to, index === 0 ? 'backpack' : 'chest')), `${name} ${index} ${to}`).toThrow(/slot_rejects_item|container_full/u);
    }
    w.open(alice, FURNACE);
    expect(() => w.call(alice, name, ...input('hotbar', 0, 'placeable', 'backpack'))).toThrow(/slot_rejects_item|container_full/u);
    // Allowed by the rule, but there is no column for the contents yet: refused as well, never stored as an empty one.
    expect(() => w.call(alice, name, ...input('hotbar', 1, 'cargo:71', 'chest'))).toThrow('item_not_tradeable');
    expect(() => w.call(alice, name, ...input('hotbar', 0, 'stash', 'backpack'))).toThrow('container_not_empty');
    expect(w.goods()).toEqual(before);
  });
  it('with the cursor', () => {
    const w = world(); w.open(alice, CHEST); w.hold(alice, bag); w.give(alice, 'backpack', 0, { itemKind: 'wood', quantity: 5 });
    const before = w.goods();
    for (const index of [0, 3]) for (const button of ['left', 'right']) {
      expect(() => w.call(alice, 'inventoryCursorClick', { container: 'backpack', index, button })).toThrow('slot_rejects_item');
    }
    expect(() => w.call(alice, 'inventoryCursorQuickCraft', { targetContainers: ['backpack'], targetIndexes: [2], mode: 'even' })).toThrow('container_full');
    expect(() => w.call(alice, 'inventoryCursorClick', { container: 'chest', index: 0, button: 'left' })).toThrow('container_not_empty');
    expect(() => w.call(alice, 'dropCursorStack', 'left')).toThrow('container_not_empty');
    expect(() => w.call(alice, 'returnInventoryCursorToStorage', alice)).toThrow('container_not_empty');
    expect(w.goods()).toEqual(before);
  });
  it('by a swap with the hotbar key', () => {
    const w = world(); w.open(alice, CHEST); w.give(alice, 'hotbar', 0, chest); w.put(CHEST, 0, { itemKind: 'wood', quantity: 5 });
    const before = w.goods();
    expect(() => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'chest', index: 0, hotbarIndex: 0 })).toThrow('slot_rejects_item');
    expect(() => w.call(alice, 'inventoryCursorSwapHotbar', { container: 'backpack', index: 0, hotbarIndex: 0 })).toThrow('slot_rejects_item');
    expect(w.goods()).toEqual(before);
  });
  it('by a drop, a trade, custody or a sorted chest', () => {
    const w = world(); w.open(alice, CHEST); w.give(alice, 'hotbar', 0, bag); w.put(CHEST, 0, bag); w.put(CHEST, 5, { itemKind: 'apple', quantity: 2 });
    const before = w.goods();
    expect(() => w.call(alice, 'dropSelected')).toThrow('container_not_empty');
    expect(() => w.call(alice, 'throwMenuItem', { container: 'hotbar', index: 0, wholeStack: true })).toThrow('container_not_empty');
    expect(() => w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 0, tradeSlot: 0, quantity: 1 })).toThrow('container_not_empty');
    expect(() => w.call(alice, 'stashOverflow', alice, bag)).toThrow('container_not_empty');
    expect(() => w.call(alice, 'sortMenuContainer', { container: 'chest' })).toThrow('container_not_empty');
    expect(w.goods()).toEqual(before);
  });
  it('is not used up as an ingredient, a delivery or a building part', () => {
    const w = world(); w.give(alice, 'hotbar', 0, chest); w.hold(alice, { ...chest, contents: 3n });
    expect(() => w.call(alice, 'removePlayerCarriedItem', 'chest', 1)).toThrow('quest_delivery_items_missing');
    expect(() => w.call(alice, 'removePlayerBuildItem', 'chest')).toThrow('build_item_missing');
    w.give(alice, 'hotbar', 1, { itemKind: 'chest', quantity: 2 });
    w.call(alice, 'removePlayerCarriedItem', 'chest', 1); w.call(alice, 'removePlayerBuildItem', 'chest');
    expect(w.goods()).toEqual(['chestx1#2', 'chestx1#3']);
  });
  it('stays in custody when what is waiting there may not go into the bag', () => {
    const w = world(); w.db.inventory_overflow.insert({ id: 0n, identity: alice, durability: 0, lit: true, quantity: 1, ...chest });
    w.db.inventory_overflow.insert({ id: 0n, identity: alice, durability: 0, lit: true, itemKind: 'wood', quantity: 5 });
    w.call(alice, 'applyPlayerOverflowDrain', alice, w.call(alice, 'planPlayerOverflowDrain', alice));
    expect(w.goods()).toEqual(['chestx1#2', 'woodx5']);
    expect(w.db.inventory_overflow.all()).toMatchObject([{ itemKind: 'chest', contents: 2n }]);
  });
});

describe('everything else goes on as before', () => {
  it('moves empty bags, chests and boats like any other goods', () => {
    const w = world(true); w.open(alice, CHEST);
    w.give(alice, 'hotbar', 0, { itemKind: 'backpack' }); w.give(alice, 'hotbar', 1, { itemKind: 'chest', quantity: 9 }); w.give(alice, 'hotbar', 2, { itemKind: 'boat' });
    const before = w.goods();
    for (const [index, to] of [[0, 'backpack'], [1, 'chest'], [2, 'cargo:71']] as const) {
      w.call(alice, 'quickMoveMenuItem', { fromContainer: 'hotbar', fromIndex: index, toContainers: [to] });
    }
    expect(w.goods()).toEqual(before);
    expect(w.db.placeable_container_cell.all()).toMatchObject([{ placeableId: CHEST, itemKind: 'chest', quantity: 9 }]);
    expect(w.db.ship_hold.id.find(71n)?.['cells']).toMatchObject([{ itemKind: 'boat' }]);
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
  it('refuses the second of two players who put filled bags into the last free place', () => {
    // Both windows are open; the first player's bag takes the place, so the second finds it taken by something it cannot join.
    const w = world(); w.open(alice, CHEST); w.open(bob, CHEST);
    for (let index = 1; index < 16; index += 1) w.put(CHEST, index, { itemKind: 'stone', quantity: 99 });
    w.put(CHEST, 0, bag); w.give(bob, 'hotbar', 0, { ...bag, contents: 8n });
    const before = w.goods();
    for (const [name, input] of [
      ['quickMoveMenuItem', { fromContainer: 'hotbar', fromIndex: 0, toContainers: ['chest'] }],
      ['distributeOpenMenuItem', { fromContainer: 'hotbar', fromIndex: 0, targetContainers: ['chest'], targetIndexes: [0], quantity: 1 }],
    ] as const) expect(() => w.call(bob, name, input)).toThrow(REFUSED);
    expect(w.goods()).toEqual(before);
  });
});
