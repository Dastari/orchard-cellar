import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from './definitions.js';
import { fillNames, readNameReferences, spelledNames, textsIn } from './name-references.js';
import townRows from '../../../assets/content/second-town.json' with { type: 'json' };
import before from './fixtures/texts-before-references.json' with { type: 'json' };

const town = townRows.map((entry) => parseContentDefinition(entry.kind as SupportedContentKind, entry));
const content = [...bootstrapContentDefinitions(), ...town];
/** A fern is a plant, whoever is called Fern. */
const PLANTS = /\b(?:Potted|Table) Fern\b/u;

/** Everybody a quest needs: who gives it, whom one speaks with, and whom the quest or the talk about it names. */
const inQuests = () => {
  const people = new Map<string, SupportedContentDefinition>(content.filter(({ kind }) => kind === 'npc').map((person) => [person.id, person])), found = new Set<string>();
  for (const entry of content) {
    const words = JSON.stringify(entry), speakers = [...people.values()].filter((person) => 'dialogue' in person && person.dialogue === entry.id).map(({ id }) => id);
    if (entry.kind !== 'quest' && !(entry.kind === 'dialogue' && words.includes('"quest:'))) continue;
    for (const id of [...speakers, ...(words.match(/npc:[a-z0-9_]+/gu) ?? [])]) if (people.has(id)) found.add(id);
  }
  return Object.fromEntries([...found].sort().map((id) => [id, (people.get(id) as { displayName: string }).displayName]));
};

describe('names of people in the content', () => {
  it('stay as players know them for everybody who takes part in a quest of today (owner, 24 December 2026)', () => {
    expect(inQuests()).toEqual({
      'npc:farmer_bob': 'Farmer Bob', 'npc:fisherman_fin': 'Fisherman Fin', 'npc:marlow': 'Marlow', 'npc:willow_archivist': 'Iona', 'npc:willow_carpenter': 'Rowan',
      'npc:willow_harbour_guide': 'Pip', 'npc:willow_innkeeper': 'Mara', 'npc:willow_smith': 'Bram',
    });
  });

  it('are never typed into a text: point at the person with {name:npc:…} or {first:npc:…}', () => {
    expect(spelledNames(content).filter(({ text }) => !PLANTS.test(text)).map(({ definition, path, spelled, person }) => `${definition} ${path}: ${spelled}, write {first:${person}}`)).toEqual([]);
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
