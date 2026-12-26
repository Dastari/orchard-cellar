import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import type { SupportedContentDefinition } from './definitions.js';
import blocked from './blocked-names.json' with { type: 'json' };
import { heOrShe, mixedUp, nameFault, namedThings, nameSpelledByHand, nameUses, nameWarnings, textChanges, withOtherFamilyName, withOtherName, wornOut } from './names.js';

const definitions: ReadonlyMap<string, SupportedContentDefinition> = new Map(loadBootstrapPackDefinitions().map((entry) => [entry.id, entry]));
const regions = [{ id: 'long-meadow', name: 'Long Meadow', kind: 'region' as const }, { id: 'sea', name: '', kind: 'island' as const }], things = namedThings(definitions, regions), thing = (id: string) => things.find((entry) => entry.id === id)!;

describe('all names of the game in one list', () => {
  it('has everything under its heading, once', () => {
    expect(new Set(things.map(({ id }) => id)).size).toBe(things.length);
    expect([thing('npc:marlow'), thing('npc:horse'), thing('npc:boat'), thing('enemy:cinder_skull'), thing('item:apple'), thing('place:bob_farm'), thing('space:willow_inn'), thing('region:long-meadow')].map(({ group }) => group)).toEqual(['people', 'creatures', 'items', 'creatures', 'items', 'places', 'places', 'regions']);
    expect(things.some(({ id }) => id === 'region:sea')).toBe(false);
    expect(things.every(({ name }) => name !== '' && !/[{}]/u.test(name))).toBe(true);
    expect(thing('place:bob_farm').follows).toEqual(['npc:farmer_bob']);
  });
  it('knows every text a name stands in, also through another name', () => {
    const made = new Map<string, SupportedContentDefinition>([...definitions, ['quest:x', { id: 'quest:x', kind: 'quest', title: 'To {name:place:bob_farm}' } as unknown as SupportedContentDefinition]]), uses = nameUses(made);
    expect(uses.get('place:bob_farm')).toEqual([{ definition: 'quest:x', path: 'title', text: 'To {name:place:bob_farm}' }]);
    expect(uses.get('npc:farmer_bob')).toContainEqual({ definition: 'quest:x', path: 'title', text: 'To {name:place:bob_farm}' });
    expect(uses.get('npc:farmer_bob')).toContainEqual(expect.objectContaining({ definition: 'place:bob_farm', path: 'name' }));
  });
  it('counts what somebody typed by hand', () => {
    const typed = { id: 'quest:y', kind: 'quest', title: 'Ask Marlow' } as unknown as SupportedContentDefinition;
    expect(nameSpelledByHand(definitions).get('npc:marlow')).toBeUndefined(); expect(nameSpelledByHand(new Map([...definitions, [typed.id, typed]])).get('npc:marlow')).toBe(1);
  });
});

describe('he and she', () => {
  const said = (id: string, from: ReadonlyMap<string, SupportedContentDefinition> = definitions) => heOrShe(from, id, nameUses(from).get(id) ?? []).map(({ definition, word }) => `${definition} ${word}`);
  it('finds the texts that say it of a person, and leaves out the ones about somebody else', () => {
    expect(said('npc:farmer_bob')).toEqual(expect.arrayContaining(['dialogue:tool_merchant He', 'quest:farmer_bob_fast_strawberries his']));
    expect(said('npc:fisherman_fin')).toContain('quest:fisherman_first_catch his'); expect(said('npc:marlow')).toContain('dialogue:tool_merchant man');
    expect(said('npc:willow_cook')).toContain('balance:shop_wish_kitchen_dish herself');
    // The innkeeper speaks of a gull.
    expect(said('npc:willow_innkeeper')).toEqual([]); expect(said('npc:horse')).toEqual([]); expect(said('item:apple')).toEqual([]);
  });
  it('looks at the whole of a quest, and only at what is said together in a talk', () => {
    const quest = { id: 'quest:z', kind: 'quest', title: 'For {first:npc:marlow}', summary: 'Look at his tent.' } as unknown as SupportedContentDefinition;
    const talk = { id: 'dialogue:z', kind: 'dialogue', nodes: [{ speaker: '{name:npc:marlow}', body: 'She left.' }, { speaker: 'x', body: 'Ask {first:npc:marlow}.', choices: [{ label: 'Where is he?' }] }] } as unknown as SupportedContentDefinition;
    const with2 = new Map([...definitions, [quest.id, quest], [talk.id, talk]]); expect(said('npc:marlow', with2).filter((entry) => /:z /u.test(entry)).sort()).toEqual(['dialogue:z he', 'quest:z his']);
  });
});

describe('another name', () => {
  it('changes nothing but the name, for everything on the list', () => {
    for (const { id, group } of things) {
      const entry = definitions.get(id); if (group === 'regions') continue;
      const without = (value: object) => Object.fromEntries(Object.entries(value).filter(([key]) => !['displayName', 'name', 'title', 'shortName'].includes(key))), after = withOtherName(entry!, 'Zebedee Quist');
      expect(without(after), id).toEqual(without(entry!)); expect(after.id).toBe(id);
    }
  });
  it('tells which texts read differently, and leaves out those that do not', () => {
    const uses = nameUses(definitions).get('npc:farmer_bob')!, as = (name: string) => textChanges(uses, definitions, new Map(definitions).set('npc:farmer_bob', withOtherName(definitions.get('npc:farmer_bob')!, name)));
    expect(as('Farmer Zeb')).toHaveLength(uses.length); expect(as('Farmer Zeb')).toContainEqual(expect.objectContaining({ before: "Farmer Bob's farm", after: "Farmer Zeb's farm" }));
    const old = as('Old Bob'); expect(old.length).toBeGreaterThan(0); expect(old.length).toBeLessThan(uses.length); expect(as('Farmer Bob')).toEqual([]);
  });
  it('gives a whole family another name, and nobody else', () => {
    expect([thing('npc:willow_cook').family, thing('npc:marlow').family]).toEqual(['Swigg', undefined]);
    expect(withOtherFamilyName(definitions, 'npc:willow_furnisher', 'Quist').map(({ id }) => id).sort()).toEqual(['npc:child_salome', 'npc:furnisher_father', 'npc:willow_furnisher', 'npc:willow_storekeeper']); expect(withOtherFamilyName(definitions, 'npc:marlow', 'Quist')).toEqual([]);
    const typed = { id: 'quest:y', kind: 'quest', title: 'Bread for the Swigg table' } as unknown as SupportedContentDefinition; expect(nameSpelledByHand(new Map([...definitions, [typed.id, typed]])).get('npc:willow_cook')).toBe(1);
    expect(things.flatMap((entry) => entry.family === undefined ? [] : nameWarnings(things, entry, entry.name).filter(({ words }) => words.startsWith(entry.family!)))).toEqual([]);
  });
  it('refuses what cannot be a name', () => {
    expect(['', ' Zeb', 'x'.repeat(49), '{name:npc:marlow}', 'a\nb'].map((name) => nameFault(name) !== null)).toEqual([true, true, true, true, true]); expect(nameFault("O'Hara-Smith")).toBeNull(); expect(nameFault('x'.repeat(41), 40)).toContain('40');
  });
  it('warns of a worn-out, a doubled and a similar name', () => {
    const kinds = (id: string, name: string) => nameWarnings(things, thing(id), name).map(({ kind }) => kind);
    expect(kinds('npc:farmer_bob', 'Elara')).toContain('blocked'); expect(kinds('npc:farmer_bob', 'Farmer Elara')).toContain('blocked'); expect(kinds('npc:farmer_bob', 'Zebedee')).toEqual([]);
    expect(kinds('npc:farmer_bob', 'Marlow')).toContain('doubled'); expect(kinds('npc:farmer_bob', 'Farmer Bob')).toEqual([]); expect(kinds('npc:farmer_bob', 'Phin')).toEqual(['similar']);
    expect(kinds('item:apple', 'Anvil')).toEqual(['doubled']); expect(kinds('item:apple', 'Raven')).toEqual([]); expect(kinds('item:boat', 'Wooden Boat')).toEqual([]);
    expect(nameWarnings(things, thing('place:marlow_camp'), "Marlow's camp")).toEqual([]);
  });
  it('hears which names are alike', () => {
    expect([mixedUp('Tom', 'Tom'), mixedUp('Marlow', 'Mara'), mixedUp('Fin', 'Phin'), mixedUp('Bella', 'Della'), mixedUp('Bob', 'Greta')]).toEqual(['the same name', 'both begin alike', 'they sound alike', 'one letter apart', null]);
    expect(wornOut('Ravenhollow', 'places')).toBe('ravenhollow'); expect(wornOut('Quarry Downs', 'regions')).toBeNull(); expect(wornOut('Ravenhollow', 'items')).toBeNull();
  });
  it('has a list that anybody may read', () => { expect(blocked.names.length).toBeGreaterThan(150); expect([...blocked.names, ...blocked.surnames].every((name) => /^[A-Z][a-z]+$/u.test(name))).toBe(true); });
});
