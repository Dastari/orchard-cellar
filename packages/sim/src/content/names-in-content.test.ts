import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from './definitions.js';
import { fillNames, fullName, readNameReferences, spelledNames, textsIn } from './name-references.js';
import townRows from '../../../assets/content/second-town.json' with { type: 'json' };
import before from './fixtures/texts-before-references.json' with { type: 'json' };

const town = townRows.map((entry) => parseContentDefinition(entry.kind as SupportedContentKind, entry));
const content = [...bootstrapContentDefinitions(), ...town];
const typedForm = (id: string, spelled: string): string => content.some((entry) => entry.id === id && entry.kind === 'npc' && entry.familyName === spelled) ? 'family' : 'first';
/** Fern is a plant as well as a person. */
const PLANTS = /\b(?:Potted|Table) Fern\b/u;

describe('names of people in the content', () => {
  it('are never typed into a text: point at the person with {name:npc:…} or {first:npc:…}', () => {
    expect(spelledNames(content).filter(({ text }) => !PLANTS.test(text)).map(({ definition, path, spelled, person }) => `${definition} ${path}: ${spelled}, write {${typedForm(person, spelled)}:${person}}`)).toEqual([]);
  });

  it('are first names only where nobody has written a family name', () => {
    const people = content.flatMap((entry) => entry.kind === 'npc' && entry.mount === undefined ? [entry] : []), called = (id: string) => fullName(people.find((entry) => entry.id === id)!);
    expect([called('npc:willow_cook'), called('npc:fisherman_fin'), called('npc:willow_furnisher'), called('npc:willow_storekeeper')]).toEqual(['Nell Swigg', 'Fin Profett', 'Ada Morgen', 'Tavi Morgen']);
    expect(['npc:marlow', 'npc:farmer_bob', 'npc:willow_resident_reader', 'npc:willow_resident_orchard', 'npc:delve_quartermaster'].map(called)).toEqual(['Marlow', 'Farmer Bob', 'Ellis', 'Wren', 'Orrin']);
  });

  it('are found when somebody types one again', () => {
    const talk = content.find(({ id }) => id === 'dialogue:farmer_bob')!, typed = JSON.parse(JSON.stringify(talk)) as { nodes: { body: string }[] };
    typed.nodes[0]!.body = 'Ask Marlow. Marlowe and {first:npc:marlow} are fine.';
    expect(spelledNames(content.map((entry) => entry === talk ? typed as unknown as SupportedContentDefinition : entry)).filter(({ text }) => !PLANTS.test(text))).toEqual([expect.objectContaining({ definition: 'dialogue:farmer_bob', path: 'nodes[0].body', person: 'npc:marlow', spelled: 'Marlow' })]);
  });

  /** How every text read on the day it got its references, with the names of that day. A text that was written anew since then is not asked for. */
  it('read exactly as they did before they were references', () => {
    const then = new Map(Object.entries(before.names).map(([id, [displayName, shortName]]) => [id, { id, displayName, ...(shortName === undefined ? {} : { shortName }) } as unknown as SupportedContentDefinition]));
    for (const [written, read] of before.texts) expect(fillNames(written!, then)).toBe(read);
    const known = new Set(before.texts.map(([written]) => written)), today = content.flatMap((entry) => [...textsIn(entry)].map(([, text]) => text)).filter((text) => readNameReferences(text).length > 0);
    expect(before.texts.length).toBeGreaterThan(90); expect(today.filter((text) => known.has(text)).length).toBeGreaterThan(0);
  });
});
