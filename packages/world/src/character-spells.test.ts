import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { bestFocus, focuses } from '@orchard/sim/pixel-magic';
import * as cells from './container-cells.js';
import * as filled from './filled-containers.js';
import * as characterSpells from './character-spells.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** Spells and items share the hotbar cells. These run the production reducers and inventory functions of index.ts on
 * in-memory tables: whatever the player or the world does, no item may be lost and no cell may hold both. */

type Row = Record<string, unknown>;
const key = (value: unknown) => typeof value === 'object' && value !== null && 'toHexString' in value
  ? (value as { toHexString(): string }).toHexString() : String(value);
function table(primary: string, indexes: Record<string, (row: Row) => unknown[]> = {}) {
  const rows = new Map<string, Row>();
  let next = 1n;
  const index = {
    find: (value: unknown) => rows.get(key(value)) ?? null,
    update: (row: Row) => { rows.set(key(row[primary]), { ...row }); return row; },
    delete: (value: unknown) => rows.delete(key(value)),
  };
  return {
    rows, [primary]: index,
    insert: (row: Row) => {
      const stored = row[primary] === 0n ? { ...row, [primary]: next++ } : { ...row };
      if (rows.has(key(stored[primary]))) throw new Error('duplicate row');
      rows.set(key(stored[primary]), stored);
      return stored;
    },
    ...Object.fromEntries(Object.entries(indexes).map(([name, pick]) => [name, {
      filter: (value: unknown) => [...rows.values()]
        .filter(row => pick(row).map(key).join() === [value].flat().map(key).join()),
    }])),
  } as { rows: Map<string, Row>; insert(row: Row): Row } & Record<string, never>;
}

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
/** The named functions of index.ts, and the bodies of the named reducers, over the given dependencies. */
function authority(functions: readonly string[], reducers: readonly string[], dependencies: Record<string, unknown>) {
  const parts = source.statements.flatMap((node) => {
    if (ts.isFunctionDeclaration(node) && functions.includes(node.name?.text ?? '')) return [node.getText(source)];
    if (!ts.isVariableStatement(node)) return [];
    return node.declarationList.declarations.flatMap((declaration) => {
      const name = declaration.name.getText(source);
      if (name === 'spellBarServices') return [`const ${declaration.getText(source)};`];
      if (!reducers.includes(name) || !declaration.initializer || !ts.isCallExpression(declaration.initializer)) return [];
      return [`const ${name} = ${declaration.initializer.arguments.at(-1)!.getText(source)};`];
    });
  });
  expect(parts).toHaveLength(functions.length + reducers.length + 1);
  const { outputText } = ts.transpileModule(`${parts.join('\n')}\nreturn {${[...functions, ...reducers].join(',')}};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  });
  return new Function(...Object.keys(dependencies), outputText)(...Object.values(dependencies)) as Record<string, (...args: unknown[]) => unknown>;
}

const person = (hex: string) => ({ toHexString: () => hex, isEqual: (other: { toHexString(): string }) => other.toHexString() === hex });
type Person = ReturnType<typeof person>;
const mage = person('a1');
const BOOK = sim.spellBook(sim.bootstrapContentRegistry()), SPELLS = BOOK.primers.get('aether_primer')!;

function world(sender: Person = mage) {
  const byOwner = { by_identity: (row: Row) => [row['identity']] };
  const db = {
    character_spell: table('id', byOwner),
    player_quest_flag: table('id', byOwner),
    spell_book: table('identity'),
    player_container_cell: table('id', { ...byOwner, by_identity_container: row => [row['identity'], row['container']] }),
    inventory_cursor: table('identity'),
    inventory_overflow: table('id', byOwner),
    inventory_overflow_retry: table('identity'),
    inventory_migration: { identity: { find: () => ({ containerLayoutVersion: sim.CURRENT_CONTAINER_LAYOUT_VERSION }) } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0, debugBackpackSlots: 0 }) } },
    world_clock: { id: { find: () => ({ authorityTick: 10n }) } },
    active_chest: { identity: { find: () => null } },
    active_placeable: { identity: { find: () => null } },
    membership: { identity: { find: () => ({ role: 'player', blocked: false }) } },
  };
  const ctx = { sender, db, senderAuth: { jwt: null } };
  const registry = sim.bootstrapContentRegistry();
  const equipped = vi.fn();
  const pockets = { rank: 0 };
  const api = authority([
    'moveOpenMenuItem', 'loadOpenMenuInventory', 'writeOpenMenuInventory', 'loadPlayerInventory', 'writePlayerInventory',
    'equippedInventoryCapacity', 'accessibleInventoryContainerCapacity', 'inventoryContainerCapacity',
    'playerDebugBackpackSlots', 'withSenderErrors', 'requirePlayerContainerCells', 'sameStoredStack', 'activeItemContainerContent',
    'playerInventoryCursor', 'writePlayerInventoryCursor', 'storedStack', 'storedDurability', 'storedLit',
    'carriedPickupContainer', 'writeCarriedPickupContainer', 'returnInventoryCursorToStorage', 'putInventoryCell',
  ], ['inventoryCursorClick', 'inventoryCursorSwapHotbar', 'quickMoveMenuItem', 'inventoryCursorQuickCraft', 'setSpellSlot'], {
    ...sim, ...cells, ...filled, ...characterSpells, SenderError: Error, contentRegistry: () => registry,
    DEFAULT_BACKPACK_CAPACITY: sim.BASE_BACKPACK_CAPACITY,
    requireAuthorizedSender: () => ({ role: 'player' }), accountOf: (who: unknown) => who,
    requirePersistentInventoryAvailable: () => {}, hearthStashSessionAvailable: () => false, riddenShipHold: () => null, cartHoldNamed: () => null,
    advancePlayerStats: () => {}, updateEquippedForIdentity: equipped, refreshSenderQuestsFromInventory: () => {},
    stashOverflow: (_ctx: unknown, identity: Person, stack: Row) => db.inventory_overflow.insert({ id: 0n, identity, ...stack }),
    processorRuntimeForPlaceableBehaviour: () => null, playerSkillRanks: () => ({}), deepPocketsRank: () => pockets.rank,
  });
  const put = (container: string, index: number, itemKind: string, quantity = 1, durability = 0, identity = sender) =>
    db.player_container_cell.insert({
      id: `${identity.toHexString()}:${container}:${index}`, identity, container, index, itemKind, quantity, durability, lit: true,
    });
  /** `[container:index item x quantity]` for every item, and `slot spell` for every spell on the bar. */
  const layout = (identity = sender) => ({
    items: Object.fromEntries([...db.player_container_cell.rows.values()].filter(row => row['identity'] === identity)
      .map(row => [`${row['container']}:${row['index']}`, `${row['itemKind']}x${row['quantity']}`])),
    spells: Object.fromEntries([...db.character_spell.rows.values()].filter(row => row['identity'] === identity)
      .map(row => [row['spell'], row['slot']])),
  });
  const total = () => {
    const sum: Record<string, number> = {};
    const add = (row: Row) => { sum[String(row['itemKind'])] = (sum[String(row['itemKind'])] ?? 0) + Number(row['quantity']); };
    for (const from of [db.player_container_cell, db.inventory_overflow, db.inventory_cursor]) [...from.rows.values()].forEach(add);
    return sum;
  };
  const learn = (identity = sender) => characterSpells.learnSpells(db as never, identity as never, SPELLS);
  const place = (spell: string, slot: number) => api['setSpellSlot']!(ctx, { spell, slot });
  const click = (container: string, index: number) => api['inventoryCursorClick']!(ctx, { container, index, button: 'left' });
  return { db, ctx, api, put, layout, total, learn, place, click, equipped, pockets };
}

/** No hotbar cell holds an item and a spell, and no two spells share a cell. */
function expectSeparate({ items, spells }: ReturnType<ReturnType<typeof world>['layout']>) {
  const slots = Object.values(spells).filter(slot => Number(slot) >= 0);
  expect(new Set(slots).size).toBe(slots.length);
  for (const slot of slots) expect(items[`hotbar:${slot}`]).toBeUndefined();
}

describe('learning', () => {
  it('puts new spells on the free hotbar cells in order, once', () => {
    const w = world();
    w.put('hotbar', 0, 'axe', 1, 50); w.put('hotbar', 2, 'wood', 4);
    w.learn();
    expect(w.layout().spells).toEqual({ fire: 1, rain: 3, wisp: 4 });
    w.place('rain', -1);
    w.learn();
    expect(w.layout().spells).toEqual({ fire: 1, rain: -1, wisp: 4 });
  });
  it('knows a spell that found no free cell, without touching an item', () => {
    const w = world();
    for (let slot = 0; slot < sim.HOTBAR_SLOT_COUNT - 1; slot += 1) w.put('hotbar', slot, 'wood', 1);
    const before = w.total();
    w.learn();
    expect(w.layout().spells).toEqual({ fire: 9, rain: -1, wisp: -1 });
    expect(w.total()).toEqual(before);
  });
  it('gives a character who read the primer earlier their spells on entering the world, and nobody else', () => {
    const w = world();
    characterSpells.ensureLearnedSpells(w.db as never, mage as never, BOOK, {});
    expect(w.layout().spells).toEqual({});
    w.db.spell_book.insert({ identity: mage, learned: true });
    characterSpells.ensureLearnedSpells(w.db as never, mage as never, BOOK, {});
    w.place('fire', -1);
    characterSpells.ensureLearnedSpells(w.db as never, mage as never, BOOK, {});
    expect(w.layout().spells).toEqual({ fire: -1, rain: 1, wisp: 2 });
  });
  it('keeps the bars of two characters of one account apart', () => {
    const w = world(); const second = person('a2');
    w.learn(); w.learn(second);
    w.place('fire', 7);
    expect(w.layout().spells).toEqual({ fire: 7, rain: 1, wisp: 2 });
    expect(w.layout(second).spells).toEqual({ fire: 0, rain: 1, wisp: 2 });
    expect(characterSpells.ownSpellRows(w.db as never, second as never, BOOK).map(row => row.slot)).toEqual([0, 1, 2]);
  });
  it('keeps the cooldown of a scroll without teaching the spell', () => {
    const w = world();
    characterSpells.startCooldown(w.db as never, mage as never, 'wisp', 10n, 40);
    expect(() => w.place('wisp', 3)).toThrow('spell_not_learned');
    w.learn();
    expect(characterSpells.spellRow(w.db as never, mage as never, 'wisp'))
      .toMatchObject({ learned: true, slot: 2, readyTick: 50n, cooldownTicks: 40 });
  });
});

describe('placing a spell', () => {
  it('knows a spell from a skill for as long as the skill has a rank, and keeps what a primer taught', () => {
    const w = world(), row = { ...BOOK.spells.get('wisp')!, id: 'spell:spark' as const, learn: { skill: 'magic_spark' } };
    const book = { ...BOOK, spells: new Map([...BOOK.spells, ['spark', row]]) };
    const sync = (ranks: Record<string, number>) => characterSpells.ensureLearnedSpells(w.db as never, mage as never, book, ranks);
    w.db.spell_book.insert({ identity: mage, learned: true });
    sync({}); expect(w.layout().spells).toEqual({ fire: 0, rain: 1, wisp: 2 });
    sync({ magic_spark: 1 }); expect(w.layout().spells).toMatchObject({ spark: 3 });
    const known = () => characterSpells.ownSpellRows(w.db as never, mage as never, book).filter(({ learned }) => learned).map(({ spell }) => spell);
    expect(known()).toEqual(['fire', 'spark', 'rain', 'wisp']);
    sync({}); expect(known()).toEqual(['fire', 'rain', 'wisp']); expect(w.layout().spells).toMatchObject({ spark: -1 });
    sync({ magic_spark: 2 }); expect(known()).toContain('spark');
    characterSpells.learnQuestSpell(w.db as never, mage as never, 'spark');
    sync({}); expect(known()).toContain('spark');
  });
  it('refuses spells nobody has learned, unknown ids and cells outside the bar', () => {
    const w = world();
    expect(() => w.place('fire', 0)).toThrow('spell_not_learned');
    w.learn();
    expect(() => w.place('meteor', 0)).toThrow('spell_not_learned');
    for (const slot of [-2, 10, 31, 42, 63, 106, 128, 32.5]) expect(() => w.place('fire', slot)).toThrow('index_out_of_capacity');
    expect(w.layout().spells).toEqual({ fire: 0, rain: 1, wisp: 2 });
  });
  it('moves, swaps with another spell and leaves the bar', () => {
    const w = world(); w.learn();
    w.place('fire', 8);
    expect(w.layout().spells).toEqual({ fire: 8, rain: 1, wisp: 2 });
    w.place('fire', 1);
    expect(w.layout().spells).toEqual({ fire: 1, rain: 8, wisp: 2 });
    w.place('wisp', -1);
    w.place('wisp', 1);
    expect(w.layout().spells).toEqual({ fire: 0, rain: 8, wisp: 1 });
  });
  it('swaps with an item, durability and all, and redraws what the character holds', () => {
    const w = world(); w.learn();
    w.put('hotbar', 5, 'axe', 1, 61);
    w.place('fire', 5);
    expect(w.layout()).toEqual({ items: { 'hotbar:0': 'axex1' }, spells: { fire: 5, rain: 1, wisp: 2 } });
    expect(w.db.player_container_cell.rows.get('a1:hotbar:0')).toMatchObject({ durability: 61 });
    expect(w.equipped).toHaveBeenCalled();
  });
  it('sends the item to the first free cell when the spell was not on the bar', () => {
    const w = world(); w.learn(); w.place('fire', -1);
    w.put('hotbar', 5, 'axe', 1, 61);
    w.place('fire', 5);
    expect(w.layout()).toEqual({ items: { 'hotbar:0': 'axex1' }, spells: { fire: 5, rain: 1, wisp: 2 } });
  });
  it('changes nothing when the item has nowhere to go', () => {
    const w = world(); w.learn(); w.place('fire', -1);
    for (let slot = 0; slot < 10; slot += 1) if (slot !== 1 && slot !== 2) w.put('hotbar', slot, 'axe', 1, 50 + slot);
    for (let slot = 0; slot < sim.BASE_BACKPACK_CAPACITY; slot += 1) w.put('backpack', slot, 'axe', 1, 50);
    const items = w.layout().items;
    expect(() => w.place('fire', 5)).toThrow('no_room_for_item');
    expect(w.layout().items).toEqual(items);
  });
});

describe('the spell bars', () => {
  const at = sim.barSlot;
  it('hold a spell the item bar then has room for, and touch no item', () => {
    const w = world(); w.learn();
    w.put('hotbar', 4, 'axe', 1, 61);
    const before = w.layout().items;
    w.place('fire', at(1, 4)); w.place('rain', at(3, 9));
    expect(w.layout()).toEqual({ items: before, spells: { fire: at(1, 4), rain: at(3, 9), wisp: 2 } });
    expect(w.equipped).not.toHaveBeenCalled();
    w.put('backpack', 0, 'apple', 2);
    w.api['quickMoveMenuItem']!(w.ctx, { fromContainer: 'backpack', fromIndex: 0, toContainers: ['hotbar'] });
    expect(w.layout().items['hotbar:0']).toBe('applex2');
    expect(characterSpells.ownSpellRows(w.db as never, mage as never, BOOK).map(row => row.slot)).toEqual([at(1, 4), at(3, 9), 2]);
  });
  it('trade places between two spells, across bars too', () => {
    const w = world(); w.learn();
    w.place('fire', at(1, 0)); w.place('rain', at(2, 0));
    w.place('rain', at(1, 0));
    expect(w.layout().spells).toEqual({ fire: at(2, 0), rain: at(1, 0), wisp: 2 });
    w.place('wisp', at(1, 0));
    expect(w.layout().spells).toEqual({ fire: at(2, 0), rain: 2, wisp: at(1, 0) });
    w.place('rain', -1); w.place('rain', at(1, 0));
    expect(w.layout().spells).toEqual({ fire: at(2, 0), rain: at(1, 0), wisp: at(1, 1) });
  });
  it('give a spell back to the item bar, and the item there finds a cell of its own', () => {
    const w = world(); w.learn(); w.place('fire', at(1, 0));
    w.put('hotbar', 5, 'axe', 1, 61);
    w.place('fire', 5);
    expect(w.layout()).toEqual({ items: { 'hotbar:0': 'axex1' }, spells: { fire: 5, rain: 1, wisp: 2 } });
  });
  it('keep their spells when items fill the item bar', () => {
    const w = world(); w.learn(); w.place('fire', at(1, 0));
    for (let slot = 0; slot < 10; slot += 1) if (slot !== 1 && slot !== 2) w.put('hotbar', slot, 'axe', 1, 50);
    w.put('backpack', 0, 'apple', 2);
    w.click('backpack', 0); w.click('hotbar', 1);
    expect(w.layout().spells).toEqual({ fire: at(1, 0), rain: -1, wisp: 2 });
  });
  it('belong to one character', () => {
    const w = world(), second = person('a2'); w.learn(); w.learn(second);
    w.place('fire', at(1, 3));
    expect(w.layout(second).spells).toEqual({ fire: 0, rain: 1, wisp: 2 });
  });
});

describe('items and spell cells', () => {
  it('puts pickups, quick moves and a returned cursor stack past the spells', () => {
    const w = world(); w.learn();
    const inventory = w.api['loadPlayerInventory']!(w.ctx, mage);
    const carried = w.api['carriedPickupContainer']!(inventory) as sim.ContainerSnapshot;
    const picked = sim.insertItemStackPartial(carried, { itemKind: 'wood', quantity: 5 }, sim.itemContainerContentResolver(sim.bootstrapContentRegistry()));
    if (!picked.ok) throw new Error(picked.code);
    w.api['writeCarriedPickupContainer']!(w.ctx, inventory, carried, picked.container);
    expect(w.layout().items).toEqual({ 'hotbar:3': 'woodx5' });
    w.put('backpack', 0, 'apple', 2);
    w.api['quickMoveMenuItem']!(w.ctx, { fromContainer: 'backpack', fromIndex: 0, toContainers: ['hotbar'] });
    expect(w.layout().items['hotbar:4']).toBe('applex2');
    w.click('hotbar', 4);
    w.api['returnInventoryCursorToStorage']!(w.ctx, mage);
    expect(w.layout()).toEqual({ items: { 'hotbar:3': 'woodx5', 'hotbar:4': 'applex2' }, spells: { fire: 0, rain: 1, wisp: 2 } });
  });
  it('gives the cell to an item placed on it by hand, and the spell steps aside', () => {
    const w = world(); w.learn();
    w.put('backpack', 0, 'apple', 2);
    w.click('backpack', 0); w.click('hotbar', 1);
    expect(w.layout()).toEqual({ items: { 'hotbar:1': 'applex2' }, spells: { fire: 0, rain: 3, wisp: 2 } });
    w.put('backpack', 1, 'wood', 3);
    w.api['inventoryCursorSwapHotbar']!(w.ctx, { container: 'backpack', index: 1, hotbarIndex: 0 });
    expect(w.layout().spells).toEqual({ fire: 4, rain: 3, wisp: 2 });
    w.api['moveOpenMenuItem']!(w.ctx, { fromContainer: 'hotbar', fromIndex: 0, toContainer: 'hotbar', toIndex: 2, quantity: 3 });
    expect(w.layout()).toEqual({ items: { 'hotbar:1': 'applex2', 'hotbar:2': 'woodx3' }, spells: { fire: 4, rain: 3, wisp: 0 } });
  });
  it('takes the spell off a full bar rather than lose either', () => {
    const w = world(); w.learn();
    for (let slot = 3; slot < 10; slot += 1) w.put('hotbar', slot, 'axe', 1, 50);
    w.put('backpack', 0, 'apple', 2);
    w.click('backpack', 0); w.click('hotbar', 1);
    expect(w.layout().spells).toEqual({ fire: 0, rain: -1, wisp: 2 });
    expect(w.layout().items['hotbar:1']).toBe('applex2');
  });
  it('spreads a held stack past a spell', () => {
    const w = world(); w.learn();
    w.put('backpack', 0, 'apple', 4);
    w.click('backpack', 0);
    w.api['inventoryCursorQuickCraft']!(w.ctx, { targetContainers: ['hotbar', 'hotbar'], targetIndexes: [0, 5], mode: 'even' });
    expect(w.layout()).toEqual({ items: { 'hotbar:5': 'applex4' }, spells: { fire: 0, rain: 1, wisp: 2 } });
    expect(w.total()).toEqual({ apple: 4 });
  });
  it('leaves the bar alone when a skill reset closes the Deep Pockets slots', () => {
    const w = world(); w.pockets.rank = 1; w.learn();
    w.put('hotbar', 3, 'axe', 1, 50); w.put('backpack', sim.BASE_BACKPACK_CAPACITY, 'wood', 9);
    const before = w.total(), spells = w.layout().spells;
    w.pockets.rank = 0;
    const inventory = w.api['loadPlayerInventory']!(w.ctx, mage) as { containers: unknown };
    w.api['writePlayerInventory']!(w.ctx, inventory, inventory.containers, inventory.containers);
    expect(w.total()).toEqual(before);
    expect(w.layout()).toEqual({ items: { 'hotbar:3': 'axex1' }, spells });
    expect([...w.db.inventory_overflow.rows.values()]).toMatchObject([{ itemKind: 'wood', quantity: 9 }]);
  });
  it('never loses an item or overlaps a spell in a long run of random moves', () => {
    const w = world(); w.learn();
    ['axe', 'wood', 'apple', 'arrow'].forEach((kind, index) => w.put('hotbar', 4 + index, kind, kind === 'axe' ? 1 : 9, kind === 'axe' ? 50 : 0));
    const before = w.total();
    let seed = 7;
    const roll = (sides: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % sides;
    for (let turn = 0; turn < 400; turn += 1) {
      const container = roll(2) ? 'hotbar' : 'backpack', index = roll(8);
      try {
        const action = roll(4);
        if (action === 0) w.place(SPELLS[roll(SPELLS.length)]!, roll(4) ? roll(11) - 1 : sim.barSlot(1 + roll(3), roll(3)));
        else if (action === 1) w.click(container, index);
        else if (action === 2) w.api['quickMoveMenuItem']!(w.ctx, { fromContainer: container, fromIndex: index, toContainers: [container === 'hotbar' ? 'backpack' : 'hotbar'] });
        else w.api['inventoryCursorSwapHotbar']!(w.ctx, { container, index, hotbarIndex: roll(10) });
      } catch (error) {
        // A refused reducer rolls back. These refusals all come before any item is written.
        expect((error as Error).message).toMatch(/^(source_empty|container_full|slot_rejects_item|same_slot|no_room_for_item|partial_swap_forbidden|target_stack_full)$/);
      }
      expect(w.total()).toEqual(before);
      expectSeparate(w.layout());
    }
  });
});

describe('the staff or wand a caster draws', () => {
  const cell = (itemKind: string, container: string, index: number, durability = 10) => ({ itemKind, container, index, durability, quantity: 1 });
  it('takes the one in the main hand, then a staff before a wand, then the least worn', () => {
    const wand = cell('ash_wand', 'equipment', 3, 2), staff = cell('ash_staff', 'hotbar', 4);
    const bag = [cell('ash_wand', 'backpack', 0, 5), cell('ash_wand', 'backpack', 1, 90), cell('ash_wand', 'backpack', 2, 90)];
    expect(bestFocus([wand, staff, ...bag], true)).toBe(wand);
    expect(bestFocus([staff, ...bag], true)).toBe(staff);
    expect(bestFocus([staff, ...bag], false)).toBe(bag[1]);
  });
  it('ignores worn-out, empty and other cells', () => {
    expect(bestFocus([cell('ash_wand', 'hotbar', 0, 0), cell('stick', 'hotbar', 1), { ...cell('ash_wand', 'hotbar', 2), quantity: 0 }], true)).toBeUndefined();
    expect(bestFocus([cell('toString', 'hotbar', 0)], true)).toBeUndefined();
  });
  it('knows only items that exist and fit the main hand', () => {
    for (const kind of Object.keys(focuses)) expect(sim.activeEquipmentSlotAccepts(3, kind), kind).toBe(true);
  });
});
