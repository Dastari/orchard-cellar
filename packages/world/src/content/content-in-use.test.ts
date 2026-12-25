import { readFileSync } from 'node:fs';
import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, plantedFruitTreeId, type SupportedContentDefinition } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { CONTENT_IN_USE, contentInUse, contentInUseRefusal, requireContentUnused } from './content-in-use.js';

const PACK = bootstrapContentDefinitions();
const registryOf = (definitions: readonly SupportedContentDefinition[]) => buildContentRegistry(definitions.map(entry => ({ id: entry.id, kind: entry.kind, json: contentDefinitionTransportValue(entry) }))).registry;
const copy = (id: string, as: string, change: (text: string) => string = text => text) => JSON.parse(change(JSON.stringify({ ...PACK.find(entry => entry.id === id)!, id: as, displayName: `Try ${id.split(':')[1]}` }))) as SupportedContentDefinition;
const WITH = registryOf([...PACK, copy('item:apple', 'item:try_apple'), copy('item:chest', 'item:try_chest'), copy('object:chest', 'object:try_chest', text => text.replaceAll('"item:chest"', '"item:try_chest"'))]), PLAIN = registryOf(PACK);
const without = (...ids: string[]) => registryOf(PACK.filter(({ id }) => !ids.includes(id)));

type Db = Parameters<typeof contentInUse>[0];
type Rows = Partial<Record<keyof Db, readonly object[]>>;
/** The tables a check reads, with these rows; the others are empty. `find` and the indexes look at the column they are named after. */
const world = (rows: Rows): Db => new Proxy({}, { get: (_, table: string) => {
  const list = (rows[table as keyof Db] ?? []) as Record<string, unknown>[], find = (column: string) => ({ find: (value: unknown) => list.find(row => row[column] === value) ?? null });
  return { iter: () => list, by_identity: { filter: (who: unknown) => list.filter(({ identity }) => identity === who) }, identity: find('identity'), chestId: find('chestId'), placeableId: find('placeableId') };
} }) as Db;
const said = (rows: Rows, before = WITH, after = PLAIN) => contentInUse(world(rows), before, after).map(({ id, places }) => `${id}: ${[...places].map(([where, many]) => `${many} ${where}`).join(', ')}`);
const apples = (quantity: number) => ({ itemKind: 'try_apple', quantity });

const GOODS: readonly (readonly [Rows, string])[] = [
  [{ player_container_cell: [{ container: 'hotbar', ...apples(9) }, { container: 'backpack', ...apples(5) }, { container: 'equipment', ...apples(1) }, { container: 'stash', ...apples(7) }, { container: 'backpack', itemKind: 'apple', quantity: 40 }] }, '14 carried, 1 worn, 7 in storage'],
  [{ inventory_cursor: [apples(2)] }, '2 carried'],
  [{ inventory_overflow: [apples(3)] }, '3 waiting to be collected'],
  [{ placeable_container_cell: [apples(4)] }, '4 in storage'],
  [{ world_item: [apples(6)] }, '6 on the ground'],
  [{ world_projectile: [{ ammunitionItemKind: 'try_apple' }] }, '1 on the ground'],
  [{ ship_hold: [{ cells: [apples(8), { itemKind: 'apple', quantity: 1 }] }] }, '8 on ships'],
  [{ parcel: [{ ...apples(5), sender: 'one', recipient: 'two' }, { itemKind: 'apple', quantity: 9 }] }, '5 on the way or in a warehouse'],
  [{ player_trade_offer: [apples(2)] }, '2 offered in a trade'],
  [{ player_cooking_job: [{ inputKind: 'raw_fish', outputKind: 'try_apple', quantity: 2 }] }, '2 being made'],
  [{ outdoor_reward_claim: [{ claimed: false, itemsJson: JSON.stringify([apples(3)]) }, { claimed: true, itemsJson: JSON.stringify([apples(50)]) }] }, '3 waiting to be collected'],
  [{ freight_lot: [{ ledger: JSON.stringify({ stock: [{ itemKind: 'try_apple', available: 2, reserved: 3 }], lots: [{ itemKind: 'try_apple', quantity: 3 }] }) }] }, '5 on the way or in a warehouse'],
  [{ freight_lot: ['cart_in_transit', 'reserved_at_warehouse', 'aboard_ship', 'delivered'].map(status => ({ ledger: JSON.stringify({ kind: 'commercial_shipment', status, ...apples(2) }) })) }, '2 on the way or in a warehouse'],
  [{ freight_lot: [{ ledger: JSON.stringify({ lotId: 'shipment/1', collected: false }) }, { ledger: JSON.stringify({ bins: [{ id: 'stable', item: 'try_apple', units: 1 }], jobs: [{ phase: 'carrying', source: 'stable', quantity: 4 }, { phase: 'settled', source: 'stable', quantity: 9 }] }) }] }, '5 on the way or in a warehouse'],
  [{ workshop: [{ stateJson: JSON.stringify({ v: 2, machines: [{ kind: 'press', input: [{ kind: 'try_apple', count: 3 }], output: [{ kind: 'barrel', count: 1, filled: { kind: 'try_apple', count: 2 } }] }] }) }] }, '5 in workshops'],
  [{ rail_network: [{ stateJson: JSON.stringify({ network: {}, trains: [{ cars: [{ kind: 'freight_car', cargo: { slots: 8, stacks: [{ kind: 'try_apple', count: 12 }] } }] }] }) }] }, '12 on trains'],
];

describe('the world before it takes a definition away', () => {
  it.each(GOODS)('finds goods wherever they are: %j', (rows, where) => { expect(said(rows)).toEqual([`item:try_apple: ${where}`]); });

  it('counts what has moved to the new storage once, and what has not moved at all', () => {
    const moved = { identity: 'moved' }, away = { identity: 'away' };
    const rows: Rows = {
      inventory_migration: [{ ...moved, containerLayoutVersion: 99 }, { ...away, containerLayoutVersion: 0 }], player_survival: [moved, away],
      player_container_cell: [{ ...moved, container: 'backpack', ...apples(5) }], inventory_slot: [{ ...moved, ...apples(5) }, { ...away, ...apples(2) }], hearth_stash_slot: [{ ...moved, ...apples(7) }, { ...away, ...apples(3) }],
      placeable_container_copy: [{ placeableId: 1n }], world_placeable_slot: [{ placeableId: 1n, ...apples(10) }, { placeableId: 2n, ...apples(20) }],
      chest_migration_mapping: [{ chestId: 1n }], world_chest_slot: [{ chestId: 1n, ...apples(100) }, { chestId: 2n, ...apples(200) }],
    };
    expect(said(rows)).toEqual(['item:try_apple: 7 carried, 223 in storage']);
  });

  it('finds what stands in the world, by its definition or by its older name', () => {
    const chest = { kind: 'try_chest', definitionId: 'object:try_chest' };
    expect(said({ world_placeable: [chest, { ...chest, definitionId: '' }, { ...chest, carriedBy: 'somebody' }, { kind: 'chest', definitionId: 'object:chest' }], player_container_cell: [{ container: 'backpack', itemKind: 'try_chest', quantity: 1 }] }))
      .toEqual(['item:try_chest: 1 carried', 'object:try_chest: 2 placed, 1 carried']);
    expect(said({ world_combat_target: [{ kind: 'x', definitionId: 'object:chest' }], world_chest: [{ id: 1n }, { id: 2n }], chest_migration_mapping: [{ chestId: 1n }] }, PLAIN, without('object:chest'))).toEqual(['object:chest: 2 placed']);
  });

  it('finds crops, planted trees, machines, boats and what was bought for a homestead', () => {
    const boat = [...PLAIN.npcs.values()].find(({ mount }) => mount?.adapter === 'boat')!, tree = [...PLAIN.resources.values()].find(({ id }) => id.includes('apple')) ?? [...PLAIN.resources.values()][0]!;
    expect(said({ world_crop: [{ cropKind: 'turnip' }, { cropKind: 'carrot' }] }, PLAIN, without('crop:turnip'))).toEqual(['crop:turnip: 1 growing']);
    // The trees of the wild belong to nobody.
    expect(said({ world_resource: [{ id: plantedFruitTreeId(0, 9, 9), kind: 'x', definitionId: tree.id }, { id: 7n, kind: 'x', definitionId: tree.id }] }, PLAIN, without(tree.id))).toEqual([`${tree.id}: 1 growing`]);
    expect(said({ workshop: [{ stateJson: JSON.stringify({ machines: [{ kind: 'press' }, { kind: 'press' }, { kind: 'mill' }] }) }] }, PLAIN, without('machine:press'))).toEqual(['machine:press: 2 placed']);
    expect(said({ world_npc: [{ id: 5n, kind: boat.runtimeKind ?? boat.id.slice(4) }] }, PLAIN, without(boat.id))).toEqual([`${boat.id}: 1 placed`]);
    expect(said({ homestead_upgrade: [{ upgradeKind: 'rich_soil' }] }, PLAIN, without('upgrade:rich_soil'))).toEqual(['upgrade:rich_soil: 1 bought for a homestead']);
  });

  it('keeps a quest while somebody is in the middle of it, and lets it go when all have finished', () => {
    const quest = [...PLAIN.quests.values()][0]!, other = [...PLAIN.quests.values()][1]!, questId = quest.id.slice('quest:'.length), after = without(quest.id);
    expect(said({ player_quest: [{ questId, state: 'active' }, { questId, state: 'complete' }, { questId, state: 'turned_in' }, { questId: other.id.slice('quest:'.length), state: 'active' }] }, PLAIN, after)).toEqual([`${quest.id}: 2 under way`]);
    expect(said({ player_quest: [{ questId, state: 'turned_in' }] }, PLAIN, after)).toEqual([]); expect(said({ player_quest: [{ questId, state: 'active' }] }, PLAIN, PLAIN)).toEqual([]);
    expect(() => requireContentUnused(world({ player_quest: [{ questId, state: 'active' }] }), PLAIN, after, message => new Error(message))).toThrow(`${CONTENT_IN_USE}${quest.title} (1 under way)`);
  });

  it('treats a thing that is retired like one that is gone, and lets one stay retired', () => {
    const retired = registryOf(PACK.map(entry => entry.id === 'item:apple' ? { ...entry, retired: true } as SupportedContentDefinition : entry)), rows: Rows = { world_item: [{ itemKind: 'apple', quantity: 1 }] };
    expect(said(rows, PLAIN, retired)).toEqual(['item:apple: 1 on the ground']); expect(said(rows, retired, retired)).toEqual([]); expect(said(rows, retired, PLAIN)).toEqual([]);
  });

  it('counts the goods of a numbered hold once, where they are, and a packed chest as the object it comes back as', () => {
    expect(said({ ship_hold: [{ cells: [apples(8)], container: 5n }], placeable_container_cell: [apples(8)] })).toEqual(['item:try_apple: 8 in storage']);
    const packed = (kind: string) => ({ kind: 'packed', stateJson: JSON.stringify({ kind, definitionId: `object:${kind}` }) });
    expect(said({ container: [packed('try_chest'), packed('chest'), { kind: 'pouch', stateJson: '{}' }] })).toEqual(['object:try_chest: 1 in storage']);
  });

  it('takes a change that harms nobody without reading one table, and one that takes an unused thing away', () => {
    const closed = new Proxy({}, { get: () => { throw new Error('read'); } }) as Db;
    expect(contentInUse(closed, PLAIN, WITH)).toEqual([]); expect(contentInUse(closed, PLAIN, PLAIN)).toEqual([]);
    expect(said({ world_item: [{ itemKind: 'apple', quantity: 1 }], player_container_cell: [{ container: 'backpack', ...apples(0) }] })).toEqual([]);
  });

  it('says what and how many, and nobody by name', () => {
    const rows: Rows = { player_container_cell: [{ id: 'c200:backpack:1', identity: 'c200', container: 'backpack', ...apples(9) }, { container: 'hotbar', itemKind: 'try_chest', quantity: 2 }], placeable_container_cell: [apples(7)], world_placeable: [{ kind: 'try_chest', definitionId: 'object:try_chest' }] };
    expect(() => requireContentUnused(world(rows), WITH, PLAIN, message => new Error(message))).toThrow(`${CONTENT_IN_USE}Try apple (9 carried, 7 in storage); Try chest (2 carried, 1 placed)`);
    const many = Array.from({ length: 30 }, (_, index) => ({ id: `item:${index}`, name: `Thing ${index}`, places: new Map([['carried', 1] as const]) }));
    expect(contentInUseRefusal(many)).toMatch(/Thing 11 \(1 carried\); and 18 more$/u);
  });
});

describe('the world as a whole', () => {
  const source = readFileSync(new URL('../index.ts', import.meta.url), 'utf8'), check = readFileSync(new URL('./content-in-use.ts', import.meta.url), 'utf8');
  it('asks before it deletes a definition, for a change and for taking one back', () => {
    const start = source.indexOf('function commitContentPublication('), body = source.slice(start, start + 6000);
    expect(body.indexOf('requireContentUnused(')).toBeGreaterThan(0); expect(body.indexOf('requireContentUnused(')).toBeLessThan(body.indexOf('ctx.db.content_definition.id.delete('));
    expect(source.split('ctx.db.content_definition.id.delete(')).toHaveLength(2);
  });
  it('knows every table with goods in it: a new one is read here, or named with the reason why not', () => {
    const NOT_READ: Readonly<Record<string, string>> = {
      board_order: 'what a village asks for, which nobody has given yet', village_store: 'the stock of a village, which holds nothing back like that of the towns',
      fish_record: 'a note of what somebody has caught', heaviest_fish: 'a note of the heaviest catch of all',
      bow_charge: 'the bow in the hand, which is in the bag', player_process_job_receipt: 'a note of a job that is done', quest_world_item: 'things of a quest, which names them itself',
      shop_spared: 'a number of goods that are counted where they lie',
    };
    const tables = [...source.matchAll(/^const \w+ = table\(\s*\{[\s\S]*?name: '(\w+)'[\s\S]*?^\);/gmu)].filter(([text]) => /\b(?:item|output|input|ammunitionItem)Kind: t\./u.test(text)).map(([, name]) => name!);
    expect(tables.length).toBeGreaterThan(12); expect(tables.filter(name => !(name in NOT_READ) && !check.includes(`db.${name}.`))).toEqual([]);
  });
});
