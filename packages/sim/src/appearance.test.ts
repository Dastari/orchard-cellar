import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_FIELDS,
  generatePlayerAppearance,
  isPlayerAppearanceSelection,
  runtimePlayerAppearanceCatalog,
  settledAppearance,
} from './appearance.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';

const catalog = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!;

describe('generatePlayerAppearance', () => {
  it('is stable for the same identity regardless of hex casing', () => {
    const identity = '0123456789abcdef0123456789abcdef';
    expect(generatePlayerAppearance(catalog, identity)).toEqual(generatePlayerAppearance(catalog, identity.toUpperCase()));
    expect(generatePlayerAppearance(catalog, identity)).toEqual({
      hairKind: 'balding', shirtKind: 'farmer_purple',
      pantsKind: 'farmer_green', shoesKind: 'blue',
      hairColour: 'grey', skin: 'deep', eyes: 'natural', beard: 'none',
    });
  });

  it('only returns supported modular parts', () => {
    const appearance = generatePlayerAppearance(catalog, 'deadbeef'.repeat(8));
    expect(isPlayerAppearanceSelection(catalog, appearance)).toBe(true);
    expect(['teal', 'rose']).not.toContain(appearance.hairColour);
  });

  it('gives a varied set of identities varied looks', () => {
    const looks = new Set(Array.from({ length: 32 }, (_, index) => JSON.stringify(
      generatePlayerAppearance(catalog, index.toString(16).padStart(64, '0')),
    )));
    expect(looks.size).toBeGreaterThan(20);
  });

  it('accepts only offered names, in every field', () => {
    const look = settledAppearance({ hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_blue', shoesKind: 'red' });
    expect(isPlayerAppearanceSelection(catalog, look)).toBe(true);
    expect(isPlayerAppearanceSelection(catalog, { ...look, hairKind: 'bald', hairColour: 'teal', skin: 'deep', eyes: 'violet', beard: 'long_braided' })).toBe(true);
    for (const field of APPEARANCE_FIELDS) expect(isPlayerAppearanceSelection(catalog, { ...look, [field]: 'admin' }), field).toBe(false);
  });

  it('reads appearances from before the wardrobe as the style, colour and plain traits they had', () => {
    const clothes = { shirtKind: 'farmer_red', pantsKind: 'farmer_black', shoesKind: 'black' };
    const settled = settledAppearance({ hairKind: 'hair_4_ginger', ...clothes, hairColour: '' });
    expect(settled).toEqual({ hairKind: 'flicked_bob', ...clothes, hairColour: 'ginger', skin: 'light', eyes: 'natural', beard: 'none' });
    expect(settledAppearance(settled)).toEqual(settled);
    expect(settledAppearance({ hairKind: 'hair_5_grey', ...clothes, hairColour: 'rose', skin: 'ebony', eyes: 'amber', beard: 'full' }))
      .toEqual({ hairKind: 'long', ...clothes, hairColour: 'rose', skin: 'ebony', eyes: 'amber', beard: 'full' });
  });

  it('offers what content from before the wardrobe can mean', () => {
    const old = buildContentRegistry(bootstrapContentDefinitions().map((definition) => ({ id: definition.id, kind: definition.kind,
      json: definition.kind !== 'loadout' ? definition : { ...definition, appearance: {
        hairKinds: ['hair_1_brown', 'hair_2_black', 'hair_6_brown'], shirtKinds: ['farmer_red'], pantsKinds: ['farmer_red'], shoesKinds: ['red'] } } })));
    const offered = runtimePlayerAppearanceCatalog(old.registry)!;
    expect(offered).toEqual({ hairKinds: ['mop', 'quiff', 'pinned_bun'], shirtKinds: ['farmer_red'], pantsKinds: ['farmer_red'], shoesKinds: ['red'],
      hairColours: ['brown', 'black'], skins: ['light'], eyes: ['natural'], beards: ['none'] });
    expect(isPlayerAppearanceSelection(offered, generatePlayerAppearance(offered, 'someone'))).toBe(true);
  });

  it('resolves a renamed active loadout and fails closed for missing content', () => {
    const definitions = bootstrapContentDefinitions().map((definition) => definition.kind === 'loadout'
      ? { ...definition, id: 'loadout:renamed_arrival' as const,
        appearance: { ...definition.appearance, hairKinds: ['custom_hair'] } }
      : definition);
    const renamed = buildContentRegistry(definitions.map((definition) => ({
      id: definition.id, kind: definition.kind, json: definition,
    })));
    expect(renamed.report.valid).toBe(true);
    expect(runtimePlayerAppearanceCatalog(renamed.registry)?.hairKinds).toEqual(['custom_hair']);
    expect(generatePlayerAppearance(runtimePlayerAppearanceCatalog(renamed.registry)!, 'identity').hairKind)
      .toBe('custom_hair');
    expect(runtimePlayerAppearanceCatalog(buildContentRegistry([]).registry)).toBeNull();
    const loadout = bootstrapContentDefinitions().find((definition) => definition.kind === 'loadout')!;
    const retired = buildContentRegistry([{
      id: loadout.id, kind: loadout.kind, json: { ...loadout, retired: true },
    }]);
    expect(runtimePlayerAppearanceCatalog(retired.registry)).toBeNull();
  });
});
