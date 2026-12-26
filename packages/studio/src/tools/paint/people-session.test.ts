import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug, parseContentDefinition, type DialogueContentDefinition, type NpcContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import { workHours } from '@orchard/sim/living/harbour';
import type { Wardrobe } from '@orchard/ui/wardrobe';
import { localWardrobe } from '@orchard/ui/wardrobe/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { changeWords } from './content-session.js';
import { bedOf, bedsOf, besides, colourRows, dressed, everybody, heldKind, homeless, LOOK_PARTS, lookChoices, newPerson, personFaults, pieceName, placesToStand, plainOutfit, READY_OUTFITS, renamed, roomBlocked, standsThere, wayToWork, withBed, withHours, withPeople, type Person } from './people-session.js';
import { TalkSession } from './talk-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n);
const built = (more: readonly SupportedContentDefinition[] = []) => buildContentRegistry([...DEFINITIONS.filter(({ id }) => !more.some(entry => entry.id === id)), ...more.map(entry => parseContentDefinition(entry.kind, entry))].map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const { registry } = built(), who = (id: string) => registry.npcs.get(`npc:${id}` as Person['id'])!;
const table = () => new TalkSession(createItemsTool({ access: 'write', kinds: ['npc', 'dialogue'], head: HEAD, history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: vi.fn(async () => undefined) }) }), () => undefined);
/** The world with these people in place of the ones that are live. */
const world = (...people: readonly Person[]) => ({ ...registry, npcs: new Map([...registry.npcs, ...people.map(person => [person.id, person] as const)]) });
/** What the world says to these people. Nothing: it takes them. */
const refused = (...entries: readonly SupportedContentDefinition[]) => built(entries).report.errors.map(({ message }) => message);
let wardrobe: Wardrobe; beforeAll(async () => { wardrobe = (await localWardrobe()).wardrobe!; });

describe('who lives here', () => {
  // The villages, the roads and camps, the children, and the five of the mage tower.
  it('knows everybody, but no boat and no horse', () => { const all = everybody(table()); expect(all).toHaveLength(72); expect(all.some(({ id }) => /horse|boat|sloop/u.test(id))).toBe(false); });
  it('offers the island first and every room by its name', () => { const places = placesToStand(registry); expect(places[0]).toEqual({ spaceId: 0, name: 'Main island' }); expect(places.length).toBeGreaterThan(12); expect(new Set(places.map(({ spaceId }) => spaceId)).size).toBe(places.length); for (const { home } of everybody(table())) expect(places.some(({ spaceId }) => spaceId === home.spaceId)).toBe(true); });
  it('finds nothing wrong with the people who are live', () => { expect(everybody(table()).flatMap(person => personFaults(registry, person, wardrobe).map(({ words }) => `${person.displayName}: ${words}`))).toEqual([]); });
});

describe('the day', () => {
  it('writes hours the world takes, and leaves the break out when it is in the middle', () => {
    const smith = who('willow_smith'), early = withHours(smith, { from: 7, to: 15, rest: 11 }); expect(early.day).toEqual({ ...smith.day, hours: { from: 7, to: 15 } }); expect(refused(early)).toEqual([]); expect(workHours(world(early), early)).toEqual({ from: 7, to: 15, rest: 11, fire: false });
    expect(withHours(smith, { from: 7, to: 15, rest: 9 }).day).toEqual({ ...smith.day, hours: { from: 7, to: 15, rest: 9 } }); expect(withHours(smith, { from: 3, to: 30, rest: 40 }).day!.hours).toEqual({ from: 6, to: 22, rest: 21 }); expect(withHours(early, null)).toEqual(smith);
  });
  it('keeps what somebody does at night when their hours or their bed change, and brings nothing in for whoever does nothing', () => {
    const plain = Object.fromEntries(Object.entries(who('willow_smith')).filter(([key]) => key !== 'day')) as unknown as Person, night = { call: 'knock' as const, words: ['It is late.'] }, called: Person = { ...plain, day: { night } }, bed = bedOf(registry, 'npc:willow_smith')!;
    for (const other of [withHours(called, { from: 7, to: 15 }), withBed(called, bed)]) { expect(other.day!.night).toEqual(night); expect(refused(other)).toEqual([]); }
    expect([withHours(withHours(called, { from: 7, to: 15 }), null), withBed(withBed(called, bed), null)]).toEqual([called, called]);
    for (const other of [withHours(withHours(plain, { from: 7, to: 15 }), null), withBed(withBed(plain, bed), null)]) expect('day' in other).toBe(false);
  });
  it('shows every bed, who sleeps in it, and the cupboard that goes with it', () => {
    const beds = bedsOf(registry, 'npc:willow_smith'); expect(beds.filter(({ sleeper }) => sleeper !== null)).toHaveLength(40); const mine = bedOf(registry, 'npc:willow_smith')!; expect(mine.sleeper!.id).toBe('npc:willow_smith'); expect(mine.cupboard).not.toBeNull();
    const free = beds.find(({ sleeper, cupboard }) => sleeper === null && cupboard !== null)!, moved = withBed(who('willow_smith'), free), next = world(moved); expect(refused(moved)).toEqual([]); expect(bedOf(next, moved.id)).toMatchObject({ spaceId: free.spaceId, tileX: free.tileX, tileY: free.tileY }); expect(personFaults(next, moved, wardrobe)).toEqual([]);
    expect(bedsOf(next, 'npc:marlow').find(({ spaceId, tileX, tileY }) => spaceId === mine.spaceId && tileX === mine.tileX && tileY === mine.tileY)!.sleeper).toBeNull(); expect(withBed(moved, null)).toEqual(who('willow_smith'));
  });
  it('says whose bed it is when two people have the same one', () => {
    const taken = { ...who('willow_archivist'), id: 'npc:tobit', runtimeId: '77001', displayName: 'Tobit' } as Person, theirs = withBed({ ...taken, home: { ...taken.home, tileX: taken.home.tileX + 1 } }, bedOf(registry, 'npc:willow_smith')!); const next = world(theirs), smith = who('willow_smith');
    // Whoever is given a bed gets it, so it is the smith who misses theirs.
    expect(personFaults(next, theirs, wardrobe)).toEqual([]); expect(personFaults(next, smith, wardrobe).map(({ words }) => words)).toEqual(['Somebody else sleeps in their bed']); expect(homeless(next, theirs.id).map(({ displayName }) => displayName)).toEqual([smith.displayName]);
  });
  it('tells the way to work as it is walked', () => {
    const words = (id: string) => wayToWork(registry, who(id)).steps.map(({ icon }) => icon); expect(words('farmer_bob')).toEqual(['home', 'walk', 'work']); expect(words('delve_quartermaster')).toContain('ferry'); expect(words('willow_harbour_guide')).toEqual(['home', 'walk', 'work']); expect(words('willow_innkeeper')).toEqual(['home', 'work']);
    for (const person of everybody(table())) expect(wayToWork(registry, person).fault).toBeNull();
    const nowhere = { ...who('willow_smith'), id: 'npc:guest', runtimeId: '77002' } as Person; expect(wayToWork(world(nowhere), nowhere).steps).toHaveLength(1);
  });
});

describe('the place', () => {
  it('knows walls and furniture of a room, and who stands where', () => {
    const smith = who('willow_smith'); expect(roomBlocked(registry, smith.home.spaceId, smith.home)).toBe(false); expect(roomBlocked(registry, smith.home.spaceId, { tileX: 0, tileY: 0 })).toBe(true); expect(roomBlocked(registry, 0, smith.home)).toBeNull();
    expect(standsThere(everybody(table()), 'npc:marlow', smith.home.spaceId, smith.home)!.id).toBe(smith.id); expect(standsThere(everybody(table()), smith.id, smith.home.spaceId, smith.home)).toBeNull();
    const wall = { ...smith, home: { ...smith.home, tileX: 0, tileY: 0 } }; expect(personFaults(world(wall), wall, wardrobe).map(({ job }) => job)).toEqual(['place']);
  });
  it('finds room beside somebody', () => { const smith = who('willow_smith'), near = besides(registry, [...registry.npcs.values()], smith, () => false); expect(near).not.toEqual(smith.home); expect(roomBlocked(registry, near.spaceId, near)).toBe(false); });
});

describe('the looks', () => {
  it('offers only what the world and the wardrobe know, for every part', () => {
    const smith = who('willow_smith'), outfit = plainOutfit(wardrobe);
    for (const { id } of LOOK_PARTS) for (const held of ['magic', 'work', 'weapons'] as const) { const choices = lookChoices(outfit, id, wardrobe, held); expect(choices.length, id).toBeGreaterThan(3); expect(choices.filter(({ chosen }) => chosen), id).toHaveLength(1); expect(new Set(choices.map(choice => choice.id)).size).toBe(choices.length); if (id !== 'holds') break; }
    const some = LOOK_PARTS.flatMap(({ id }) => lookChoices(outfit, id, wardrobe).slice(-1).map(({ outfit: made }) => made)); for (const made of [...some, ...READY_OUTFITS.map(ready => dressed(outfit, ready))]) { const person = { ...smith, outfit: made }; expect(refused(person)).toEqual([]); expect(personFaults(world(person), person, wardrobe)).toEqual([]); }
  });
  it('gives a piece other colours of the same kind of stuff, and its own ones back', () => {
    const outfit = dressed(plainOutfit(wardrobe), READY_OUTFITS.find(({ name }) => name === 'Wizard')!), rows = colourRows(outfit, 'head', wardrobe); expect(rows.map(({ name }) => name)).toEqual(['Main', 'Edge', 'Detail', 'Inside']); expect(rows[2]!.choices.every(({ id }) => id.startsWith('metal.'))).toBe(true);
    const teal = rows[0]!.choices.find(({ id }) => id === 'cloth.teal')!; expect(teal.inks).toHaveLength(3); expect(teal.outfit.wears!.head!.way).toMatch(/^cloth\.teal\//u); expect(refused({ ...who('willow_smith'), outfit: teal.outfit })).toEqual([]);
    const back = colourRows(teal.outfit, 'head', wardrobe)[0]!.choices.find(({ id }) => id === wardrobe.pieces['head_wizard_hat']!.way!.split('/')[0])!; expect(back.outfit.wears!.head).toEqual({ piece: 'head_wizard_hat' });
    expect(colourRows(outfit, 'hair', wardrobe)[0]!.choices.length).toBeGreaterThan(8); expect(colourRows(outfit, 'skin', wardrobe)).toEqual([]); expect(colourRows({ looks: { ...outfit.looks, hairKind: 'bald' } }, 'hair', wardrobe)).toEqual([]);
  });
  it('keeps the colours of a piece that is chosen again, and what lies under it', () => {
    const outfit = plainOutfit(wardrobe), robe = lookChoices(outfit, 'body', wardrobe).find(({ id }) => id === 'body_long_robe')!.outfit, red = colourRows(robe, 'body', wardrobe)[0]!.choices.find(({ id }) => id === 'cloth.red')!.outfit; expect(lookChoices(red, 'body', wardrobe).find(({ chosen }) => chosen)!.outfit).toEqual(red);
    const shirt = lookChoices(red, 'body', wardrobe)[0]!.outfit; expect(shirt.wears).toBeUndefined(); expect(shirt.looks.pantsKind).toBe(outfit.looks.pantsKind);
  });
  it('says a piece like a person does, and leaves the armour of players to them', () => {
    expect([pieceName('body_long_robe'), pieceName('head_chefs_hat'), pieceName('farmer_white_brown'), pieceName('staff_orb')]).toEqual(['Long robe', "Cook's hat", 'White', 'Orb staff']); expect([heldKind('wand_star'), heldKind('ladle'), heldKind('rapier')]).toEqual(['magic', 'work', 'weapons']);
    expect(LOOK_PARTS.flatMap(({ id }) => lookChoices(plainOutfit(wardrobe), id, wardrobe, 'weapons')).some(({ id }) => /hearth|sword_iron/u.test(id))).toBe(false);
  });
});

describe('coming and going', () => {
  it('changes the name in their own letters too', () => {
    const bob = who('farmer_bob'), talk = registry.dialogues.get(bob.dialogue!)!, [person, letters] = renamed(bob, talk, 'Bob the Elder') as [NpcContentDefinition, DialogueContentDefinition]; expect(person.displayName).toBe('Bob the Elder'); expect(letters.nodes.every(({ speaker }) => speaker !== bob.displayName)).toBe(true); expect(refused(person, letters)).toEqual([]);
  });
  it('gives a new name to every text that points at them, and saves only the name', () => {
    const session = table(), nell = who('willow_cook'), saved = () => session.model.snapshot().definitions, before = new Map(saved().map(entry => [entry.id, entry])), mara = () => JSON.stringify(session.talk('dialogue:willow_innkeeper'));
    expect(mara()).toContain('Nell tends the kitchen'); expect(session.change('name', renamed(nell, session.talk(nell.dialogue), 'Tamsin Reed'))).toBe(true);
    expect(mara()).toContain('Tamsin tends the kitchen'); expect(session.talk(nell.dialogue)!.nodes.every(({ speaker }) => speaker === 'Tamsin Reed')).toBe(true);
    expect(saved().filter(entry => JSON.stringify(entry) !== JSON.stringify(before.get(entry.id))).map(({ id }) => id)).toEqual([nell.id]); expect(session.changes.map(({ id }) => id)).toEqual([nell.id]);
    session.undo(); expect(mara()).toContain('Nell tends the kitchen'); expect(session.changes).toEqual([]);
  });
  it('makes a name that is typed into a letter point at the person', () => {
    const session = table(), talk = session.talk('dialogue:willow_smith')!, first = talk.nodes[0]!; expect(first.speaker).toBe('Bram');
    session.change('words', [{ ...talk, nodes: talk.nodes.map(node => node === first ? { ...node, body: 'Ask Rowan or Farmer Bob.' } : node) }]);
    expect(session.talk(talk.id)!.nodes[0]!.body).toBe('Ask Rowan or Farmer Bob.'); expect(session.model.snapshot().definitions.find(({ id }) => id === talk.id)).toMatchObject({ nodes: expect.arrayContaining([expect.objectContaining({ body: 'Ask {first:npc:willow_carpenter} or {name:npc:farmer_bob}.', speaker: '{name:npc:willow_smith}' })]) as unknown });
  });
  it('makes somebody new whom the world takes, with a number nobody has', () => {
    const session = table(), smith = who('willow_smith'), made = newPerson(session, registry, 'Isaura Venn', smith, besides(registry, everybody(session), smith, () => false)); expect(made.person.id).toBe('npc:isaura_venn'); expect(refused(made.person, made.talk)).toEqual([]);
    expect(session.change('Isaura Venn', [made.person, made.talk])).toBe(true); const next = withPeople(registry, session), second = newPerson(session, next, 'Isaura Venn', smith, smith.home); expect(second.person.id).toBe('npc:isaura_venn_2'); expect(second.person.runtimeId).not.toBe(made.person.runtimeId);
    expect(personFaults(next, made.person, wardrobe)).toEqual([]); expect(everybody(session)).toHaveLength(73);
  });
  it('says when only the nights of somebody are different', () => {
    const session = table(), smith = who('willow_smith'); session.change('nights', [{ ...smith, day: { ...smith.day, night: { call: 'bell', words: ['Ring, and I come.'] } } }]); expect(changeWords(session.changes[0]!)).toBe('Other nights');
  });
  it('says in a line what is different about a person', () => {
    const session = table(), smith = who('willow_smith'); session.change('all', [{ ...withHours(smith, { from: 7, to: 15 }), displayName: 'Ada Stone', facing: 'left', outfit: plainOutfit(wardrobe) }]); expect(changeWords(session.changes[0]!)).toBe(`Name Ada Stone, was ${smith.displayName}. Other looks. Turned round. Works 7:00 to 15:00`);
  });
});
