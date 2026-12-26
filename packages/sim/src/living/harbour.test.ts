import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { APPEARANCE_FIELDS } from '../appearance.js';
import { NPC_LOOKS, parseNpcDefinition, type NpcContentDefinition, type NpcDayContentDefinition } from '../content/npc-definition.js';
import type { ContentRegistry } from '../content/registry.js';
import { homeFaults, villageHomes, villageHousing } from './harbour.js';
import npcRows from '../../../assets/content/npcs.json' with { type: 'json' };

const registry = bootstrapContentRegistry();
const homes = villageHousing(registry);
const homeOf = (id: string) => homes.assignments.find(({ actor }) => actor.id === id)!;
const withPeople = (...people: readonly NpcContentDefinition[]): ContentRegistry => ({ ...registry, npcs: new Map([...registry.npcs, ...people.map((person) => [person.id, person] as const)]) });
const day = (id: string, next: NpcDayContentDefinition, more: Partial<NpcContentDefinition> = {}) => ({ ...registry.npcs.get(id as 'npc:marlow')!, ...more, day: next });
const bedOf = (id: string) => { const { interior, bed, storage } = homeOf(id); return { spaceId: interior.spaceId, tileX: bed.tileX, tileY: bed.tileY, cupboard: { tileX: storage.tileX, tileY: storage.tileY } }; };
const mage = (next: NpcDayContentDefinition) => day('npc:willow_archivist', next, { id: 'npc:tobit_inkle', runtimeId: '77001', displayName: 'Tobit Inkle' });

describe('the homes of people', () => {
  it('gives the sixteen villagers the beds they always had, and finds no fault', () => {
    expect(homes.assignments.map(({ actor }) => actor.id)).toEqual(villageHomes.map(([id]) => id));
    // Whoever lives in the bakery, the school a cottage by the river, the house on the square, the house by the river or above the rope walk has a bed there, and so has every child; they have no part in the purse of the village.
    expect(homes.others.filter(({ actor }) => actor.child).map(({ actor }) => actor.id).sort()).toEqual([...registry.npcs.values()].filter(({ child }) => child).map(({ id }) => id).sort());
    expect(homes.others.filter(({ actor }) => !actor.child).map(({ actor }) => actor.id).sort()).toEqual(['npc:bakery_baker', 'npc:bakery_old_baker', 'npc:bakery_old_cook', 'npc:bakery_seller', 'npc:cottage_gardener', 'npc:cottage_seamstress', 'npc:cottage_weigher', 'npc:furnisher_father', 'npc:hut_net_mender', 'npc:hut_son', 'npc:school_teacher', 'npc:willow_councillor', 'npc:willow_midwife', 'npc:willow_rope_maker']);
    expect(homeFaults(registry)).toEqual([]);
  });

  it('takes a bed from a person\'s own data, and leaves everybody else where they are', () => {
    const bed = bedOf('npc:willow_smith');
    // Smith and carpenter change houses.
    const moved = withPeople(day('npc:willow_smith', { bed: bedOf('npc:willow_carpenter') }), day('npc:willow_carpenter', { bed }));
    const now = villageHousing(moved), at = (id: string) => now.assignments.find(({ actor }) => actor.id === id)!;
    expect(homeFaults(moved)).toEqual([]);
    expect(at('npc:willow_smith').bed.id).toBe(homeOf('npc:willow_carpenter').bed.id);
    expect(at('npc:willow_carpenter').interior.spaceId).toBe(homeOf('npc:willow_smith').interior.spaceId);
    expect(now.ownsStorage(at('npc:willow_smith').runtimeId, at('npc:willow_smith').interior.spaceId, at('npc:willow_smith').storage.id)).toBe(true);
    expect(now.assignments).toHaveLength(16);
  });

  it('houses somebody new without making them part of the village\'s purse', () => {
    const taken = new Set([...homes.assignments, ...homes.others].map(({ bed }) => bed));
    const free = homes.interiors.flatMap((house) => house.furniture.filter((thing) => thing.kind.endsWith('_bed') && !taken.has(thing)).map((bed) => ({ house, bed })))[0];
    expect(free).toBeDefined();
    const housed = withPeople(mage({ bed: { spaceId: free!.house.spaceId, tileX: free!.bed.tileX, tileY: free!.bed.tileY } })), now = villageHousing(housed);
    expect(now.others.map(({ runtimeId }) => runtimeId).filter((id) => !homes.others.some(({ runtimeId: old }) => old === id))).toEqual(['77001']);
    expect(now.assignments).toHaveLength(16);
    expect(homeFaults(housed)).toEqual([]);
  });

  it('names a bed that is not there, a bed for two and a missing cupboard, and never throws', () => {
    const { cupboard, ...bed } = bedOf('npc:willow_smith');
    expect(homeFaults(withPeople(mage({ bed: { ...bed, tileX: 1, tileY: 1 } })))).toEqual([{ person: 'npc:tobit_inkle', fault: 'no_bed' }]);
    // The new person was given the smith's bed: the smith has none any more.
    expect(homeFaults(withPeople(mage({ bed })))).toEqual([{ person: 'npc:willow_smith', fault: 'bed_taken' }]);
    expect(homeFaults(withPeople(mage({ bed }), day('npc:willow_smith', { bed: { ...bed, cupboard } }))))
      .toEqual([{ person: 'npc:willow_smith', fault: 'bed_taken' }]);
    expect(homeFaults(withPeople(day('npc:willow_smith', { bed })))).toEqual([{ person: 'npc:willow_smith', fault: 'no_cupboard' }]);
  });
});

describe('a person\'s day and outfit', () => {
  const smith = registry.npcs.get('npc:willow_smith')!;
  const looks = { hairKind: 'bun', shirtKind: 'farmer_blue', pantsKind: 'farmer_black', shoesKind: 'brown', hairColour: 'grey', skin: 'tan', eyes: 'natural', beard: 'none' };
  it('knows the same looks as a player has', () => { expect(NPC_LOOKS).toEqual(APPEARANCE_FIELDS); });
  it('is read as it was written, and is not there when nobody wrote it', () => {
    const day = { hours: { from: 7, to: 15, rest: 11 }, bed: { spaceId: 65_524, tileX: 9, tileY: 13, cupboard: { tileX: 11, tileY: 12 } } };
    const waitsForNew = { until: 1, playedMinutes: 120 };
    expect(parseNpcDefinition({ ...smith, day: { waitsForNew } }).day).toEqual({ waitsForNew });
    for (const wrong of [{ until: 12 }, { until: 24 }, { playedMinutes: 0 }]) expect(() => parseNpcDefinition({ ...smith, day: { waitsForNew: { ...waitsForNew, ...wrong } } })).toThrow('$.day.waitsForNew');
    const outfit = { looks, wears: { head: { piece: 'head_wizard_hat', way: 'cloth.teal/cloth.purple/metal.gold/-' }, body: { piece: 'body_long_robe' } }, holds: { piece: 'staff_orb' } };
    const written = parseNpcDefinition({ ...smith, day, outfit });
    expect(written.day).toEqual(day); expect(written.outfit).toEqual(outfit);
    expect(parseNpcDefinition(JSON.stringify(written))).toEqual(written);
    expect(parseNpcDefinition(smith)).toEqual(smith);
    // The people of the bakery, the school and the cottages keep hours and a bed of their own; below it is about all others.
    const everybody = [...registry.npcs.values()], housed = new Set(homes.others.map(({ actor }) => actor.id)), dressed = homes.others.filter(({ actor }) => !actor.child).map(({ actor }) => actor.id), authored = everybody.filter(({ id }) => !housed.has(id));
    expect(everybody.filter((person) => 'outfit' in person && person.day?.bed).map(({ id }) => id).sort()).toEqual(dressed.sort());
    // Whoever has clothes written down has them, and nobody else does: the villagers are drawings of their own, the guards, the buyer and the travellers wear clothes.
    expect(everybody.filter((person) => 'outfit' in person).map((person) => person.id as string).sort()).toEqual(npcRows.filter((row) => 'outfit' in row).map((row) => row.id).sort());
    for (const id of ['npc:farmer_bob', 'npc:fisherman_fin', 'npc:marlow', 'npc:willow_smith']) expect(registry.npcs.get(id)).not.toHaveProperty('outfit');
    // Three people of the main island have a bed of their own, and with two more they wait for somebody new. The shops of the village say how one wakes them; the tower keeps its own hours.
    const own = ['npc:farmer_bob', 'npc:fisherman_fin', 'npc:marlow'], days = (has: 'bed' | 'waitsForNew') => authored.filter((person) => person.day?.[has]).map((person) => person.id as string).sort();
    expect(days('bed')).toEqual(own); expect(days('waitsForNew')).toEqual([...own, 'npc:willow_carpenter', 'npc:willow_harbour_guide']);
    const shops = ['npc:willow_archivist', 'npc:willow_carpenter', 'npc:willow_furnisher', 'npc:willow_innkeeper', 'npc:willow_smith', 'npc:willow_storekeeper'];
    expect(authored.filter((person) => person.day?.night).map((person) => person.id as string).sort()).toEqual(shops);
    const tower = ['garden', 'gate', 'library', 'observatory', 'yard'].map(role => 'npc:tower_' + role);
    expect(authored.filter(person => person.day?.hours).map(person => person.id).sort()).toEqual(tower);
    expect(authored.filter((person) => 'day' in person).map((person) => person.id as string).sort()).toEqual([...new Set([...days('waitsForNew'), ...shops, ...tower])].sort());
  });
  it.each([
    [{ hours: { from: 5, to: 12 } }], [{ hours: { from: 8, to: 23 } }], [{ hours: { from: 12, to: 13 } }], [{ hours: { from: 8, to: 12, rest: 12 } }], [{ hours: { from: 8.5, to: 12 } }],
  ])('refuses hours that nobody can keep: %j', (day) => { expect(() => parseNpcDefinition({ ...smith, day })).toThrow(/\$\.day\.hours/u); });
  it('refuses an outfit with a strange place, three colours or half a face', () => {
    expect(() => parseNpcDefinition({ ...smith, outfit: { looks, wears: { shield: { piece: 'shield_hearth_common' } } } })).toThrow(/unknown place/u);
    expect(() => parseNpcDefinition({ ...smith, outfit: { looks, wears: { head: { piece: 'head_crown', way: 'cloth.red/-/-' } } } })).toThrow(/four colours/u);
    expect(() => parseNpcDefinition({ ...smith, outfit: { looks: { ...looks, skin: undefined } } })).toThrow(/looks\.skin/u);
  });
});
