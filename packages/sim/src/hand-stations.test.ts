import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { grimoireSpellPagesEnabled, isGrimoireRecipeOutput } from './grimoire.js';
import { materialGaps, supplyGraph } from './living/supply.js';
import { recipeIngredientStacks } from './recipes.js';
import { movementPositionAllowed, positionCollides } from './movement.js';
import { objectBounds, placedObjectObstacles } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap, type Vec2Fixed } from './state.js';
import { benchRecipes } from './trades.js';

const registry = bootstrapContentRegistry();
/** Every station worked by hand, and what is made there. Its powered machine runs on the same tag. */
const STATIONS: Readonly<Record<string, readonly string[]>> = {
  bookbinding: ['arrow_shell_scroll', 'calm_scroll', 'fair_wind_scroll', 'field_grimoire', 'glue', 'ground_charms', 'ink', 'ink', 'lamp_charms', 'lantern_scroll', 'mend_scroll', 'mirror_charms',
    'mist_scroll', 'paper', 'river_charms', 'root_bridge_scroll', 'shelter_charms', 'starfall_book', 'ward_scroll', 'warm_breeze_scroll', 'wayfarer_charms'],
  saw: ['beam', 'cut_stone'],
  mill: ['tannin'], mixer: ['blue_dye', 'red_dye', 'tan_liquor', 'yellow_dye'], flesh: ['clean_hide'], tanning_vat: ['leather', 'soft_leather', 'sole_leather'],
  saddler: ['fine_saddle', 'leather_strip', 'masters_saddle', 'saddle', 'spell_pouch', 'stitched_purse'],
  spin: ['bowstring', 'linen_thread', 'silk_thread', 'string', 'yarn'], loom: ['canvas', 'linen_cloth', 'silk_cloth', 'wool_cloth'],
  tailor: ['banner', 'curtains', 'cushion', 'fine_cushion', 'masters_tapestry', 'pick_roll', 'pin_cushion', 'quilted_lining'],
  sieve: ['ruby_piece'],
  jeweller: ['brilliant_ruby', 'cut_amethyst', 'cut_emerald', 'cut_ruby', 'cut_sapphire', 'cut_topaz', 'fine_brooch', 'fine_chain', 'gold_filigree', 'masters_egg', 'silver_filigree', 'wire_ring'],
  lathe: ['long_shaft', 'turned_bowl', 'turned_handle'], steam_box: ['bent_wood'], joiner: ['barrel', 'chest', 'dart_numbing', 'dart_poison', 'dart_sleep', 'fine_casket', 'masters_cabinet'],
  crusher: ['charged_dust', 'crystal_shard', 'fire_salt', 'grave_dust', 'moon_powder'],
  still: ['bottled_storm', 'cinder_heart', 'ember_phial', 'full_moon_draught', 'moon_oil', 'storm_glass'],
};
const worth = (itemKind: string) => registry.items.get(`item:${itemKind}`)!.economy!;

const stationObjects = (station: string) =>
  [...registry.objects.values()]
    .filter(({ components }) => components.identity?.tags.includes(`station.${station}`))
    .sort((a, b) => a.id.localeCompare(b.id));

describe('stations worked by hand', () => {
  it.each(Object.entries(STATIONS))('offers everything that is made at station.%s', (station, goods) => {
    expect(benchRecipes(registry, station).map(({ output }) => output.itemKind).sort()).toEqual([...goods].sort());
    const objects = stationObjects(station);
    expect(objects.length).toBeGreaterThan(0);
    for (const object of objects) {
      expect(object.components.frame?.ref, object.id).toBe('frame:bench');
      expect(registry.compiled.recipes[object.id.slice('object:'.length)]?.station, object.id).toBe('workbench');
    }
  });

  it('distinguishes the full Bookbinder\'s Bench from the 3-page Apprentice\'s Bookbinding Press and enables the press with spell pages', () => {
    const benches = stationObjects('bookbinding');
    expect(benches.map(({ id }) => id)).toEqual(['object:apprentice_bookbinders_press', 'object:bookbinders_bench']);
    const press = registry.objects.get('object:apprentice_bookbinders_press')!;
    const big = registry.objects.get('object:bookbinders_bench')!;
    expect(press.maxBindPages).toBe(3);
    expect(big.maxBindPages).toBeUndefined();
    expect(worth('apprentice_bookbinders_press').sell!).toBeLessThan(worth('bookbinders_bench').sell!);
    expect(grimoireSpellPagesEnabled(registry)).toBe(true);
    expect(isGrimoireRecipeOutput(registry, 'apprentice_bookbinders_press')).toBe(true);
    expect(isGrimoireRecipeOutput(registry, 'bookbinders_bench')).toBe(false);
  });

  it('writes and draws with ink in the tower, and leaves coal to what burns', () => {
    const tower = [...registry.recipes.values()].filter(({ id }) => id.startsWith('recipe:furniture_tower_'));
    const using = (item: string) => tower.filter((recipe) => JSON.stringify(recipe).includes(`"item:${item}"`)).map(({ id }) => id.slice('recipe:furniture_tower_'.length)).sort();
    expect(using('coal')).toEqual(['black_candles', 'brazier']);
    expect(using('ink')).toEqual(['bookcase_narrow', 'desk_cloth', 'notice_board', 'portrait_blue', 'portrait_red', 'raven', 'scribe_desk', 'star_chart', 'star_chart_small']);
    expect(using('paper')).toEqual(['bookcase', 'bookcase_narrow', 'notice_board']);
  });

  it('makes every station and every recipe made on it possible with things a player can really get', () => {
    const gaps = new Set(materialGaps(supplyGraph(registry), true));
    for (const station of Object.keys(STATIONS)) {
      for (const object of stationObjects(station)) {
        const stationItem = object.components.placement!.item;
        expect(gaps.has(stationItem), `${stationItem} must be obtainable`).toBe(false);
      }
      for (const recipe of benchRecipes(registry, station)) {
        for (const { itemKind } of recipeIngredientStacks(recipe)) {
          expect(gaps.has(`item:${itemKind}`), `${recipe.id} input item:${itemKind} must be obtainable`).toBe(false);
        }
        expect(gaps.has(`item:${recipe.output.itemKind}`), `${recipe.id} output must be obtainable`).toBe(false);
      }
    }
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
    // Tanning is worth its time, in the barrel as in the vat, and so is twisting string, by hand as at the wheel. It
    // makes no money out of a shop, for nobody sells hides or fiber.
    const worthIt = new Set(['leather_vat', 'spin_string']);
    for (const raw of ['raw_hide', 'clean_hide', 'fiber']) expect(worth(raw).buy ?? null, raw).toBeNull();
    for (const station of Object.keys(STATIONS)) for (const recipe of benchRecipes(registry, station)) {
      if (worthIt.has(recipe.id)) continue;
      const goods = recipeIngredientStacks(recipe).reduce((sum, { itemKind, quantity }) => {
        const { buy, sell } = worth(itemKind);
        return sum + (buy ?? sell ?? 0) * quantity;
      }, 0);
      expect((worth(recipe.output.itemKind).sell ?? 0) * recipe.output.quantity, recipe.id).toBeLessThanOrEqual(goods);
    }
  });

  it.each(Object.keys(STATIONS))('lets a player walk all round station.%s and stand where it is used', (station) => {
    for (const object of stationObjects(station)) {
      const { line, feet, use } = objectBounds(object.components.sprite!.asset)!;
      const kind = object.id.slice('object:'.length), blocked = new Uint8Array(16 * 16);
      const map: CollisionMap = { width: 16, height: 16, blocked, obstacles: placedObjectObstacles(registry, [{ kind, definitionId: object.id, tileX: 7, tileY: 7, open: false, stateJson: '{}' }]).flat() };
      const at = (x: number, y: number): Vec2Fixed => ({ x: (7 * 16 + 8 + x) * U, y: (8 * 16 + y) * U });
      const [left, top, right, bottom] = feet[0]!;
      // One step outside each edge; a player's box is 8 wide and lies 12 to 6 above their own foot line.
      const ring = { south: at((left + right) >> 1, bottom + 12), west: at(left - 4, line), north: at((left + right) >> 1, top + 6), east: at(right + 4, line) };
      for (const [side, place] of Object.entries(ring)) expect(positionCollides(place, map), `${object.id} ${side}`).toBe(false);
      for (const [side, [dx, dy]] of Object.entries({ south: [0, -1], west: [1, 0], north: [0, 1], east: [-1, 0] } as const)) {
        const from = ring[side as keyof typeof ring];
        expect(movementPositionAllowed(from, { x: from.x + dx * U, y: from.y + dy * U }, map), `${object.id} into it from the ${side}`).toBe(false);
      }
      const [side, from, to] = use![0]!;
      expect(side, object.id).toBe('south');
      for (let x = from; x <= to; x += 1) expect(positionCollides(at(x, bottom + 12), map), `${object.id} at ${x}`).toBe(false);
      // In front below the line, behind it above.
      expect(bottom + 12, object.id).toBeGreaterThanOrEqual(line);
      expect(top + 6, object.id).toBeLessThan(line);
    }
  });
});
