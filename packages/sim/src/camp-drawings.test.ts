import { expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import type { EncounterContentDefinition } from './content/outdoor-encounter-definition.js';
import { parseContentDefinition } from './content/definitions.js';
import { validateContentDefinitions } from './content/validate.js';
import { drawingItemId, drawnRecipe } from './drawings.js';
import { runtimeHearthEncounterDefinition } from './hearth-encounters.js';
import { damageOutdoorEncounter, newOutdoorEncounter, parseEncounterRewardProfile, type EncounterRewardProfile } from './outdoor-encounters.js';
import { recipeWayHints, recipeWays } from './recipe-ways.js';

/** The leader of a camp carries a drawing. The camp here is a real one with one more drop. */
const registry = bootstrapContentRegistry(), CAMP = 'encounter:wreck_camp' as const, camp = registry.encounters.get(CAMP)!;
const carrying = (drop: object): EncounterContentDefinition => parseContentDefinition('encounter', { ...camp, reward: { ...camp.reward, drops: [...camp.reward.drops, { minimum: 1, maximum: 1, chanceBasisPoints: 10_000, ...drop }] } }) as EncounterContentDefinition;
const SHEET = { item: 'item:drawing_uncommon', recipe: 'recipe:riding_boots' }, world = { ...registry, encounters: new Map([...registry.encounters, [CAMP, carrying(SHEET)]]) } as typeof registry;
const reward = runtimeHearthEncounterDefinition(world, camp.runtimeId)!.reward;
const won = (profile: EncounterRewardProfile, share = 1000, seed = 1) => damageOutdoorEncounter(newOutdoorEncounter('camp', 1000, profile, seed), 'a', 1000, 1n, 5n, () => ({ experience: 1000, drops: share })).completion!.grants[0]!.items;

it('gives a drawing that says what it teaches, also after the reward was stored', () => {
  for (const profile of [reward, parseEncounterRewardProfile(JSON.stringify(reward))]) {
    const sheet = won(profile).find(({ itemKind }) => itemKind === 'drawing_uncommon')!; expect(sheet).toEqual({ itemKind: 'drawing_uncommon', quantity: 1, label: 'recipe:riding_boots' });
    expect(drawnRecipe(registry, sheet.itemKind, sheet.label)?.id).toBe('riding_boots');
  }
  expect(won(reward).filter(({ label }) => label !== undefined)).toHaveLength(1); expect(() => parseEncounterRewardProfile(JSON.stringify({ ...reward, drops: [{ ...reward.drops[0], label: 3 }] }))).toThrow('invalid_encounter_rewards');
});
it('never lays two different drawings on one pile, and two of the same are one', () => {
  const line = (label: string) => ({ itemKind: 'drawing_uncommon', minimum: 1, maximum: 1, chanceBasisPoints: 10_000, label });
  expect(won({ revision: 'x', combatExperience: 0, drops: [line('recipe:riding_boots'), line('recipe:fur_mitts'), line('recipe:riding_boots')] })).toEqual([
    { itemKind: 'drawing_uncommon', quantity: 2, label: 'recipe:riding_boots' }, { itemKind: 'drawing_uncommon', quantity: 1, label: 'recipe:fur_mitts' }]);
});
it('counts as a way to learn the recipe, and the hint names the leader and nobody else of the camp', () => {
  const line = `${registry.enemies.get('enemy:wreck_mistress')!.displayName} may carry a drawing of it.`;
  expect(recipeWayHints(world, 'riding_boots')).toContain(line); expect(recipeWayHints(registry, 'riding_boots')).not.toContain(line);
  const only = carrying({ item: 'item:drawing_common', recipe: 'recipe:iron_pickaxe' }); expect(recipeWays({ ...registry, encounters: new Map([[CAMP, only]]) } as typeof registry).get('recipe:iron_pickaxe')).toContain('drawing');
});
it('is checked with the content like every other drawing', () => {
  const base = bootstrapContentDefinitions().filter(({ id }) => id !== CAMP), issues = (drop: object) => validateContentDefinitions([...base, carrying(drop)]).errors.filter(({ definitionId }) => definitionId === CAMP).length;
  expect(issues(SHEET)).toBe(0); expect(issues({ ...SHEET, item: 'item:drawing_common' })).toBe(1); expect(issues({ ...SHEET, recipe: 'recipe:no_such_thing' })).toBe(1);
  expect(issues({ item: 'item:drawing_uncommon' })).toBe(1); expect(issues({ item: 'item:rope', recipe: 'recipe:riding_boots' })).toBe(1);
});

it('offers the pry bar in the handbook, at the wreckers and in both sea drawing pools', () => {
  const sheet = { item: drawingItemId(registry.items.get('item:pry_bar')!.quality), recipe: 'recipe:pry_bar' };
  expect(recipeWays(registry).get(sheet.recipe)).toEqual(['book', 'drawing']);
  expect(camp.reward.drops).toContainEqual({ ...sheet, minimum: 1, maximum: 1, chanceBasisPoints: 500 });
  for (const id of ['loot:sea_wreck', 'loot:sea_chest'] as const) {
    const group = registry.loots.get(id)!.groups.find(({ id }) => id === 'drawing')!;
    expect(group.entries).toContainEqual(expect.objectContaining({ weight: 4, target: expect.objectContaining(sheet) }));
  }
});
