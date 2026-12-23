import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { recipeIngredientStacks } from './recipes.js';
import { benchRecipes } from './trades.js';

const registry = bootstrapContentRegistry();
/** Every station worked by hand, and what is made there. Its powered machine runs on the same tag. */
const STATIONS: Readonly<Record<string, readonly string[]>> = {
  saw: ['beam', 'cut_stone'],
  crusher: ['charged_dust', 'crystal_shard', 'fire_salt', 'grave_dust', 'moon_powder'],
  still: ['bottled_storm', 'cinder_heart', 'ember_phial', 'full_moon_draught', 'moon_oil', 'storm_glass'],
};
const worth = (itemKind: string) => registry.items.get(`item:${itemKind}`)!.economy!;

describe('stations worked by hand', () => {
  it.each(Object.entries(STATIONS))('offers everything that is made at station.%s', (station, goods) => {
    expect(benchRecipes(registry, station).map(({ output }) => output.itemKind).sort()).toEqual([...goods].sort());
    const object = [...registry.objects.values()].find(({ components }) => components.identity?.tags.includes(`station.${station}`));
    expect(object?.components.frame?.ref).toBe('frame:bench');
    expect(registry.compiled.recipes[object!.id.slice('object:'.length)]?.station).toBe('workbench');
  });

  it('grinds the same amounts by hand and in the powered crusher', () => {
    const amounts = (rows: readonly { readonly item: string; readonly count: number }[]) => rows.map(({ item, count }) => `${count} ${item.slice('item:'.length)}`).sort();
    const jobs = [...registry.processes.values()].filter(({ stationTag }) => stationTag === 'station.crusher');
    for (const recipe of benchRecipes(registry, 'crusher')) {
      const job = jobs.find(({ outputs }) => outputs[0]!.item === `item:${recipe.output.itemKind}`)!;
      expect(amounts([job.input, ...(job.moreInputs ?? [])]), recipe.id)
        .toEqual(recipeIngredientStacks(recipe).map(({ itemKind, quantity }) => `${quantity} ${itemKind}`).sort());
      expect(job.outputs[0]!.count).toBe(recipe.output.quantity);
    }
  });

  it('makes 100 raw goods into 20 refined, 4 fine and 1 perfect ingredient', () => {
    const ladder = [['fireleaf', 'fire_salt', 'ember_phial', 'cinder_heart'], ['crystal_shard', 'charged_dust', 'storm_glass', 'bottled_storm'], ['moonwort', 'moon_powder', 'moon_oil', 'full_moon_draught']];
    const all = [...benchRecipes(registry, 'crusher'), ...benchRecipes(registry, 'still')];
    const raw = (kind: string, count: number, line: readonly string[]): number => {
      const recipe = all.find(({ output }) => output.itemKind === kind), before = line[line.indexOf(kind) - 1];
      if (recipe === undefined || before === undefined) return count;
      const need = recipeIngredientStacks(recipe).find(({ itemKind }) => itemKind === before)!.quantity;
      return raw(before, count * need / recipe.output.quantity, line);
    };
    for (const line of ladder) expect([raw(line[1]!, 20, line), raw(line[2]!, 4, line), raw(line[3]!, 1, line)]).toEqual([100, 100, 100]);
  });

  it('never sells for more than its goods, so no shop turns a station into money', () => {
    for (const station of Object.keys(STATIONS)) for (const recipe of benchRecipes(registry, station)) {
      const goods = recipeIngredientStacks(recipe).reduce((sum, { itemKind, quantity }) => {
        const { buy, sell } = worth(itemKind);
        return sum + (buy ?? sell ?? 0) * quantity;
      }, 0);
      expect((worth(recipe.output.itemKind).sell ?? 0) * recipe.output.quantity, recipe.id).toBeLessThanOrEqual(goods);
    }
  });
});
