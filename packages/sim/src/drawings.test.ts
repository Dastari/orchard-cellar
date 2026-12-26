import { describe, expect, it } from 'vitest';
import { rollLoot } from './behaviour/handlers/loot.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import type { LootContentDefinition } from './content/loot-definition.js';
import { validateContentDefinitions } from './content/validate.js';
import { DRAWING_TAG, drawingItemId, drawingLabel, drawnRecipe } from './drawings.js';
import { labelStars } from './stars.js';

const registry = bootstrapContentRegistry(), chests = [...registry.townLaws.values()].flatMap(({ locked }) => locked.filter(({ loot }) => loot !== undefined));
const drawings = (id: string) => registry.loots.get(id as never)!.groups.flatMap(({ entries }) => entries.flatMap(({ target }) => 'item' in target && target.recipe !== undefined ? [target.recipe] : []));

describe('a drawing', () => {
  it('teaches what stands on its label, and only a drawing does', () => {
    expect(drawnRecipe(registry, 'drawing_uncommon', drawingLabel('travellers_pack'))?.id).toBe('travellers_pack');
    expect(drawnRecipe(registry, 'apple', drawingLabel('travellers_pack'))).toBeNull();
    for (const label of [undefined, '3|2|Ada', 'recipe:no_such_thing', 'travellers_pack', 'recipe:travellers_pack|x']) expect(drawnRecipe(registry, 'drawing_uncommon', label), label).toBeNull();
    // Its label is no star of the farm.
    expect(labelStars(drawingLabel('travellers_pack'))).toBe(0);
  });

  it('exists in each quality, sells for more the finer it is, and is in no shop', () => {
    const sheets = ['common', 'uncommon', 'rare', 'epic'].map((quality) => registry.items.get(drawingItemId(quality) as never)!);
    expect(sheets.map(({ quality }) => quality)).toEqual(['common', 'uncommon', 'rare', 'epic']);
    expect(sheets.map(({ economy }) => economy.sell)).toEqual([10, 25, 80, 250]); expect(sheets.every(({ economy, tags }) => economy.buy === null && tags.includes(DRAWING_TAG))).toBe(true);
    expect([...registry.shops.values()].flatMap(({ offers }) => offers).filter(({ item }) => item.startsWith('item:drawing_'))).toEqual([]);
  });
});

describe('where drawings lie', () => {
  it('gives every chest in the wild drawings of its own, and none lies in two places', () => {
    expect(chests).toHaveLength(7);
    const all = [...chests.map(({ loot }) => drawings(loot!)), drawings('loot:sea_wreck')];
    for (const own of all) expect(own.length).toBeGreaterThan(0);
    expect(new Set(all.flat()).size).toBe(all.flat().length);
  });

  it('is rare: about as often as the chest says, and the goods of the chest are there every time', () => {
    for (const { loot } of chests) {
      const found = Array.from({ length: 2_000 }, (_, seed) => rollLoot(registry.loots, { lootId: loot!, seedParts: ['test', seed] }).drops), sheets = found.flat().filter(({ label }) => label !== undefined);
      expect(sheets.length / 2_000, loot).toBeGreaterThan(.05); expect(sheets.length / 2_000, loot).toBeLessThan(.25);
      expect(sheets.every(({ itemKind, label }) => drawnRecipe(registry, itemKind, label) !== null)).toBe(true);
      expect(found.every((drops) => drops.some(({ label }) => label === undefined))).toBe(true);
    }
  });

  it('gives one that the finder does not know, for as long as the chest has one', () => {
    const lootId = 'loot:wild_giants' as const, own = drawings(lootId), last = own.at(-1)!;
    const labels = (knownRecipes: ReadonlySet<string>) => new Set(Array.from({ length: 600 }, (_, seed) => rollLoot(registry.loots, { lootId, seedParts: ['known', seed], context: { knownRecipes } }).drops).flat().flatMap(({ label }) => label ?? []));
    expect(labels(new Set())).toEqual(new Set(own));
    expect(labels(new Set(own.slice(0, -1)))).toEqual(new Set([last]));
    // After that one finds copies, to give away or to sell.
    expect(labels(new Set(own))).toEqual(new Set(own));
  });

  it('never draws what a bench shows to everybody, or raw goods', () => {
    const drawn = [...registry.loots.keys()].flatMap((id) => drawings(id));
    expect(drawn.length).toBeGreaterThan(80);
    for (const id of drawn) {
      const { stationRequirement: station, requiresKnowledge } = registry.recipes.get(id as never)!;
      expect(station === undefined || station.objectTag === 'station.workbench' || requiresKnowledge === true, id).toBe(true);
    }
  });
});

it('is checked with the content: a drawing names a live recipe of its quality, and nothing else names one', () => {
  const base = bootstrapContentDefinitions(), table = (target: object) => ({ id: 'loot:test_sheet', kind: 'loot', schemaVersion: 1, groups: [{ id: 'one', entries: [{ id: 'one', weight: 1, target: { min: 1, max: 1, ...target } }] }] }) as unknown as LootContentDefinition;
  const issues = (target: object) => validateContentDefinitions([...base, table(target)]).errors.filter(({ definitionId }) => definitionId === 'loot:test_sheet').length;
  expect(issues({ item: 'item:drawing_uncommon', recipe: 'recipe:travellers_pack' })).toBe(0);
  expect(issues({ item: 'item:drawing_common', recipe: 'recipe:travellers_pack' })).toBe(1);
  expect(issues({ item: 'item:drawing_uncommon', recipe: 'recipe:no_such_thing' })).toBe(1);
  expect(issues({ item: 'item:drawing_uncommon' })).toBe(1); expect(issues({ item: 'item:apple', recipe: 'recipe:travellers_pack' })).toBe(1);
});
