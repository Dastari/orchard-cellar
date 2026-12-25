import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './bootstrap-registry.js';
import { supplyGraph } from '../living/supply.js';

const registry = bootstrapContentRegistry();
const graph = supplyGraph(registry);

/** Legacy recipes whose raw material has no world source yet. This list may only shrink. */
const LEGACY_UNREACHABLE_RECIPES: ReadonlySet<string> = new Set(['recipe:silk_thread']);

/** Stations placed in the world (village/shared) even without crafting one for a farm. */
const WORLD_STATIONS: ReadonlySet<string> = new Set([
  'station.anvil',
  'station.cooking_fire',
  'station.forge_hearth',
  'station.kiln',
  'station.lathe',
  'station.mill',
  'station.oven',
  'station.quench_trough',
  'station.sawbench',
  'station.workbench',
]);

function reachableItemsAndStations() {
  const itemById = new Map(graph.items.map((item) => [item.id, item]));
  const reachable = new Set(
    graph.items
      .filter((item) => item.disposition !== 'dormant' && item.disposition !== 'pending-source' && item.sources.length > 0)
      .map((item) => item.id),
  );
  const stationAvailable = (tag: string | undefined): boolean => {
    if (tag === undefined || WORLD_STATIONS.has(tag)) return true;
    for (const object of registry.objects.values()) {
      if (object.retired || !object.components.identity?.tags.includes(tag)) continue;
      const item = object.components.placement?.item;
      if (item === undefined || reachable.has(item)) return true;
    }
    // A machine of the workshop is paid with goods on the spot.
    for (const machine of registry.machines.values())
      if (!machine.retired && machine.engine.type === 'process' && machine.engine.stationTag === tag && (machine.cost ?? []).every(({ item }) => reachable.has(item)) && (machine.item === undefined || reachable.has(machine.item))) return true;
    return false;
  };
  let before: number;
  do {
    before = reachable.size;
    for (const method of graph.methods) {
      if (!stationAvailable(method.station)) continue;
      if (!method.inputs.every(({ item }) => reachable.has(item))) continue;
      if (method.fuelOptions !== undefined && !method.fuelOptions.some((id) => reachable.has(id))) continue;
      for (const { item } of method.outputs) {
        if (itemById.get(item)?.disposition !== 'dormant') reachable.add(item);
      }
    }
  } while (reachable.size !== before);
  return { reachable, stationAvailable };
}

describe('recipe material and station reachability', () => {
  it('makes every active recipe possible with items and stations a player can really get', () => {
    const { reachable, stationAvailable } = reachableItemsAndStations();
    const blocked: string[] = [];
    for (const recipe of registry.recipes.values()) {
      if (recipe.retired) continue;
      const inputs = recipe.recipeKind === 'shaped'
        ? [...new Set(recipe.pattern.flat().filter((cell): cell is `item:${string}` => cell !== null))]
        : recipe.inputs.map(({ item }) => item);
      const missingInputs = inputs.filter((id) => !reachable.has(id));
      const missingStation = !stationAvailable(recipe.stationRequirement?.objectTag);
      if (missingInputs.length > 0 || missingStation) {
        if (!LEGACY_UNREACHABLE_RECIPES.has(recipe.id)) {
          blocked.push(`${recipe.id}: inputs=[${missingInputs.join(',')}] station=${missingStation ? recipe.stationRequirement?.objectTag : 'ok'}`);
        }
      } else {
        expect(LEGACY_UNREACHABLE_RECIPES.has(recipe.id), `${recipe.id} is now reachable; remove from legacy list`).toBe(false);
      }
    }
    expect(blocked).toEqual([]);
  });

  it('can craft the Bookbinder\'s Bench, paper, glue, both ink recipes, BUG-198 furniture and tower ink/paper pieces', () => {
    const { reachable, stationAvailable } = reachableItemsAndStations();
    expect(reachable.has('item:pond_slime')).toBe(true);
    for (const id of [
      'recipe:bookbinders_bench',
      'recipe:paper',
      'recipe:glue',
      'recipe:ink',
      'recipe:ink_pond_slime',
      'recipe:furniture_rustic_landscape',
      'recipe:furniture_rustic_table_tonic',
      'recipe:furniture_townhouse_blue_rug',
      'recipe:furniture_townhouse_potted_bluebells',
      'recipe:furniture_tower_bookcase',
      'recipe:furniture_tower_bookcase_narrow',
      'recipe:furniture_tower_desk_cloth',
      'recipe:furniture_tower_notice_board',
      'recipe:furniture_tower_portrait_blue',
      'recipe:furniture_tower_portrait_red',
      'recipe:furniture_tower_raven',
      'recipe:furniture_tower_scribe_desk',
      'recipe:furniture_tower_star_chart',
      'recipe:furniture_tower_star_chart_small',
    ] as const) {
      const recipe = registry.recipes.get(id);
      expect(recipe, id).toBeDefined();
      expect(stationAvailable(recipe!.stationRequirement?.objectTag), `${id} station`).toBe(true);
      const inputs = recipe!.recipeKind === 'shaped'
        ? recipe!.pattern.flat().filter((cell): cell is `item:${string}` => cell !== null)
        : recipe!.inputs.map(({ item }) => item);
      for (const item of inputs) expect(reachable.has(item), `${id} input ${item}`).toBe(true);
    }
  });
});
