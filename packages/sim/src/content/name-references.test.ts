import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRows } from './bootstrap-registry.js';
import { bootstrapDefinitionsOfKind } from './bootstrap-pack-loader.js';
import type { ContentDefinitionRow, SupportedContentDefinition } from './definitions.js';
import { fillNames, fillNamesIn, nameReferenceProblems, readNameReferences, writtenLength, writtenName } from './name-references.js';
import { buildContentRegistry } from './registry.js';

const made = (id: string, fields: object): SupportedContentDefinition => ({ id, kind: id.split(':')[0], schemaVersion: 1, ...fields }) as unknown as SupportedContentDefinition;
const names = new Map([
  made('npc:sample_farmer', { displayName: 'Farmer Sample', shortName: 'Sample' }),
  made('npc:sample_cook', { displayName: 'Testina' }),
  made('npc:sample_long', { displayName: 'Testina of the Mill' }),
  made('item:sample_seeds', { displayName: '{first:npc:sample_farmer}’s Seeds' }),
  made('place:sample_a', { name: '{name:place:sample_b}' }), made('place:sample_b', { name: '{name:place:sample_a}' }),
  made('creature:sample_hen', { species: 'chicken' }),
].map((entry) => [entry.id, entry] as const));

describe('names in texts', () => {
  it('fills in the whole name, the short one, and names inside names', () => {
    expect(fillNames('{name:npc:sample_farmer} sent me. Ask {first:npc:sample_farmer} or {first:npc:sample_cook}.', names)).toBe('Farmer Sample sent me. Ask Sample or Testina.');
    expect(fillNames('Bring {name:item:sample_seeds}!', names)).toBe('Bring Sample’s Seeds!');
    expect(fillNames('Hits {percent} harder.', names)).toBe('Hits {percent} harder.');
  });

  it('never shows braces for a name that is lost, and never runs in a circle', () => {
    for (const text of ['{name:npc:sample_gone_away}', '{first:npc:sample_gone_away}', '{name:place:sample_a}', '{name:creature:sample_hen}']) expect(fillNames(text, names)).not.toMatch(/[{}:_]/u);
    expect(fillNames('{name:npc:sample_gone_away}', names)).toBe('Sample Gone Away'); expect(fillNames('{first:npc:sample_long}', names)).toBe('Testina of the Mill');
  });

  it('says what is wrong with a reference', () => {
    const problems = (text: string) => nameReferenceProblems(text, names);
    expect(problems('Hits {percent} harder, says {name:npc:sample_cook} to {first:npc:sample_farmer} about {name:item:sample_seeds}.')).toEqual([]);
    expect(problems('[{"npc":"npc:sample_cook","says":"{name:npc:sample_cook}","at":{"x":1}}]')).toEqual([]);
    for (const [text, says] of [
      ['{name:npc:nobody}', 'points at nothing'], ['{name:place:sample_a}', 'leads back to itself'], ['{name:creature:sample_hen}', 'without a name'], ['{first:npc:sample_long}', 'needs a shortName'],
      ['{nme:npc:sample_cook}', 'is not a name reference'], ['{name npc sample_cook}', 'is not a name reference'], ['{name:npc:sample_cook', 'is not a name reference'], ['{Name:npc:sample_cook}', 'is not a name reference'], ['{npc:sample_cook}', 'is not a name reference'],
    ] as const) expect(problems(text).join(), text).toContain(says);
  });

  it('leaves everything without a reference the very same object', () => {
    const value = { a: ['x', { b: 'y {percent}' }], c: { d: '{name:npc:sample_cook}' } }, filled = fillNamesIn(value, names);
    expect(filled).toEqual({ a: ['x', { b: 'y {percent}' }], c: { d: 'Testina' } }); expect(filled.a).toBe(value.a); expect(fillNamesIn(value.a, names)).toBe(value.a);
    const hidden = Object.freeze(Object.defineProperty({ says: '{name:npc:sample_cook}' }, 'onUse', { value: [] })) as { readonly says: string; readonly onUse?: unknown };
    expect(fillNamesIn(hidden, names).onUse).toBe(hidden.onUse); expect(Object.keys(fillNamesIn(hidden, names))).toEqual(['says']);
    expect(writtenLength('To {name:npc:sample_farmer}')).toBe(4); expect(readNameReferences('{first:npc:sample_cook}')).toEqual([{ form: 'first', id: 'npc:sample_cook' }]);
    expect(writtenName(names.get('npc:sample_long'), 'first')).toBeUndefined();
  });
});

describe('names in the content of the game', () => {
  const change = (id: string, edit: (definition: Record<string, unknown>) => void): readonly ContentDefinitionRow[] => bootstrapContentRows().map((row) => {
    if (row.id !== id) return row;
    const definition = JSON.parse(row.json as string) as Record<string, unknown>; edit(definition);
    return { ...row, json: JSON.stringify(definition) };
  });

  it('shows the name and keeps the reference to be saved again', () => {
    const { registry, report } = buildContentRegistry(change('item:strawberry_seeds', (item) => { item['displayName'] = 'Seeds of {name:npc:marlow}'; }));
    const marlow = registry.npcs.get('npc:marlow')!.displayName;
    expect(report.errors).toEqual([]);
    expect(registry.items.get('item:strawberry_seeds')!.displayName).toBe(`Seeds of ${marlow}`);
    expect(registry.definitions.get('item:strawberry_seeds')).toMatchObject({ displayName: 'Seeds of {name:npc:marlow}' });
    expect(registry.items.get('item:strawberry_seeds')!.onUse).toEqual([]); expect(registry.items.get('item:wood')).toBe(registry.definitions.get('item:wood'));
  });

  it('knows what people call somebody', () => {
    const rows = change('npc:farmer_bob', (person) => { person['shortName'] = 'Bobby'; }).map((row) => row.id !== 'item:strawberry_seeds' ? row
      : { ...row, json: JSON.stringify({ ...JSON.parse(row.json as string) as object, displayName: '{first:npc:farmer_bob}’s Seeds' }) });
    const { registry, report } = buildContentRegistry(rows);
    expect(report.errors).toEqual([]); expect(registry.items.get('item:strawberry_seeds')!.displayName).toBe('Bobby’s Seeds');
  });

  it('refuses a name that points at nothing, and a text that is too long once the name stands in it', () => {
    const lost = buildContentRegistry(change('item:strawberry_seeds', (item) => { item['displayName'] = '{name:npc:nobody_here} Seeds'; })).report;
    expect(lost.valid).toBe(false); expect(lost.errors).toContainEqual(expect.objectContaining({ code: 'unresolved_reference', definitionId: 'item:strawberry_seeds', path: 'displayName' }));
    const place = bootstrapContentDefinitions().find(({ kind }) => kind === 'place')!.id;
    const long = buildContentRegistry(change(place, (entry) => { entry['name'] = `${'a'.repeat(46)} {name:npc:marlow}`; })).report;
    expect(long.errors).toContainEqual(expect.objectContaining({ code: 'parse_error', definitionId: place }));
  });

  it('shows no braces anywhere in the game', () => {
    const { registry, report } = buildContentRegistry(bootstrapContentRows(), { authoredIds: 'all' });
    expect(report.errors).toEqual([]);
    const shown = JSON.stringify([registry.items, registry.objects, registry.npcs, registry.dialogues, registry.quests, registry.places, registry.spaces].map((map) => [...map.values()] as unknown[]));
    expect(shown).not.toMatch(/\{(?:name|first):/u);
    for (const kind of ['dialogue', 'item', 'quest'] as const) expect(JSON.stringify(bootstrapDefinitionsOfKind(kind))).not.toMatch(/\{(?:name|first):/u);
  });
});
