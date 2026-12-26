import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './bootstrap-registry.js';

// Owner rules (2026-09-24): crafting uses logical, Minecraft-style shaped
// patterns (the core material swapped per tier); only mixing/processing recipes
// are shapeless. Every shape is unique, and nothing can be crafted and resold
// for more than its materials.
const registry = bootstrapContentRegistry();
const recipes = [...registry.recipes.values()];
const sell = (id: string) => registry.items.get(id as never)?.economy.sell ?? 0;
const SHAPELESS_ALLOWED = new Set([
  'recipe:bed_straw', 'recipe:cellar_supper', 'recipe:pantry_lunch', 'recipe:orchard_tea', 'recipe:compost', 'recipe:planks', 'recipe:string',
  'recipe:beam', 'recipe:cut_stone', 'recipe:field_grimoire', 'recipe:glue', 'recipe:ink', 'recipe:ink_pond_slime', 'recipe:paper', 'recipe:buckle',
  'recipe:fire_salt', 'recipe:charged_dust', 'recipe:moon_powder', 'recipe:grave_dust', 'recipe:crystal_shard',
  'recipe:ember_phial', 'recipe:storm_glass', 'recipe:moon_oil', 'recipe:cinder_heart', 'recipe:bottled_storm', 'recipe:full_moon_draught',
  // A whole building of 42 pieces does not fit into nine cells (Guild-D4).
  'recipe:garden_pavilion',
  // Nor does a gate of 16.
  'recipe:garden_gate',
  // Eleven strings on one hook, at the long wheel of the rope walk.
  'recipe:rope_walk_rope',
  'recipe:flour', 'recipe:rye_flour', 'recipe:dough', 'recipe:bread', 'recipe:hearty_stew', 'recipe:meat_pie', 'recipe:vegetable_pie', 'recipe:fruit_tart', 'recipe:fish_pie', 'recipe:omelette', 'recipe:cranberry_rice', 'recipe:date_cake', 'recipe:saffron_rice', 'recipe:valerian_tea',
  // Written and bound at the book binder's bench.
  'recipe:arrow_shell_scroll', 'recipe:calm_scroll', 'recipe:fair_wind_scroll', 'recipe:lantern_scroll', 'recipe:mend_scroll', 'recipe:mist_scroll',
  'recipe:root_bridge_scroll', 'recipe:ward_scroll', 'recipe:warm_breeze_scroll', 'recipe:wayfarer_charms', 'recipe:lamp_charms', 'recipe:river_charms',
  'recipe:shelter_charms', 'recipe:mirror_charms', 'recipe:ground_charms', 'recipe:starfall_book',
  // Taken out of the crate or sack a machine packed.
  'recipe:unpack_apple_crate', 'recipe:unpack_brick_crate', 'recipe:unpack_flour_sack', 'recipe:unpack_plank_crate',
  // A whole bench of 17 pieces does not fit into nine cells.
  'recipe:alchemy_bench',
  // What went wrong at that bench rots like anything else.
  'recipe:compost_from_dregs',
]);
/** Deliberate value-adding products and tiny material conversions. Good dishes are meant to earn (Farm-D4): each needs
 * something no shop sells, and the shops get full of them after a few a day (balance:shop_appetite_dishes). */
// A hide in the vat becomes leather with time, as it always did in the barrel.
const RESALE_EXEMPT = new Set(['recipe:leather_vat', 'recipe:spin_string', 'recipe:orchard_tea', 'recipe:planks', 'recipe:sticks', 'recipe:string', 'recipe:topaz_ore',
  'recipe:hearty_stew', 'recipe:meat_pie', 'recipe:vegetable_pie', 'recipe:fruit_tart', 'recipe:fish_pie', 'recipe:omelette', 'recipe:cranberry_rice', 'recipe:date_cake', 'recipe:saffron_rice']);

function trimmed(pattern: readonly (readonly (string | null)[])[]): string {
  const rows = pattern.map((row, y) => ({ row, y })).filter(({ row }) => row.some((cell) => cell !== null)).map(({ y }) => y);
  const width = Math.max(...pattern.map((row) => row.length));
  const cols = Array.from({ length: width }, (_, x) => x).filter((x) => pattern.some((row) => row[x] != null));
  return pattern.slice(rows[0], rows.at(-1)! + 1)
    .map((row) => cols.map((x) => row[x] ?? '.').slice(0, cols.at(-1)! - cols[0]! + 1).join(','))
    .join('/');
}

describe('crafting patterns', () => {
  it('keeps shapeless recipes to mixing and processing only', () => {
    // What takes its time at a trade bench, or blows on the anvil, has no grid to lay a pattern in.
    expect(recipes.filter((recipe) => recipe.recipeKind === 'shapeless' && recipe.workSeconds === undefined && recipe.waitSeconds === undefined && recipe.blows === undefined).map((recipe) => recipe.id).sort())
      .toEqual([...SHAPELESS_ALLOWED].sort());
  });

  it('gives every shaped recipe a unique pattern (the first match would win)', () => {
    const byPattern = new Map<string, string[]>();
    for (const recipe of recipes) {
      if (recipe.recipeKind !== 'shaped') continue;
      const key = trimmed(recipe.pattern);
      byPattern.set(key, [...(byPattern.get(key) ?? []), recipe.id]);
    }
    expect([...byPattern.values()].filter((ids) => ids.length > 1)).toEqual([]);
  });

  it('never resells a crafted output for more than its materials', () => {
    const loops = recipes.filter((recipe) => !RESALE_EXEMPT.has(recipe.id)).flatMap((recipe) => {
      const inputs = recipe.recipeKind === 'shaped'
        ? recipe.pattern.flat().reduce((sum, cell) => sum + (cell === null ? 0 : sell(cell)), 0)
        : recipe.inputs.reduce((sum, input) => sum + sell(input.item) * input.count, 0);
      const output = sell(recipe.output.item) * recipe.output.count;
      return output > inputs ? [`${recipe.id}: ${output} > ${inputs}`] : [];
    });
    expect(loops).toEqual([]);
  });

  it('crafts every sword and bow tier from the same shape with its core material swapped', () => {
    const shape = (id: string) => {
      const recipe = registry.recipes.get(`recipe:${id}` as never);
      return recipe?.recipeKind === 'shaped' ? recipe.pattern.map((row) => row.map((cell) => (cell === null ? '.' : cell === 'item:stick' || cell === 'item:string' ? cell : 'M')).join(' ')) : null;
    };
    const sword = shape('sword');
    for (const id of ['wooden_sword', 'stone_sword', 'copper_sword', 'silver_sword', 'gold_sword']) expect(shape(id)).toEqual(sword);
    const bow = shape('copper_bow');
    for (const id of ['iron_bow', 'silver_bow', 'gold_bow']) expect(shape(id)).toEqual(bow);
  });

  it('gives each sword and bow tier distinct stats', () => {
    for (const family of [
      ['wooden_sword', 'stone_sword', 'copper_sword', 'sword', 'silver_sword', 'gold_sword',
        'hearth_common_sword', 'hearth_uncommon_sword', 'hearth_rare_sword', 'hearth_epic_sword', 'hearth_legendary_sword'],
      ['bow', 'copper_bow', 'iron_bow', 'silver_bow', 'gold_bow',
        'hearth_common_bow', 'hearth_uncommon_bow', 'hearth_rare_bow', 'hearth_epic_bow', 'hearth_legendary_bow'],
    ]) {
      const damage = family.map((id) => registry.items.get(`item:${id}` as never)?.combat?.baseDamageCenti);
      expect(damage.every((value) => typeof value === 'number')).toBe(true);
      expect(new Set(damage).size).toBe(family.length);
      expect([...damage].sort((a, b) => a! - b!)).toEqual(damage);
    }
  });
});
