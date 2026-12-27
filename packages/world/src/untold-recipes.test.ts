import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { alice, bob, registry, storageWorld, type Stack } from './storage-world.fixture.js';
import { foundRecipeRows, tryPauseTicks } from './untold-recipes.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** Recipes told to nobody, through the real reducers. This one is made up: a real one stands only on the private wiki. */
const SAMPLE = { id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shaped', pattern: [['item:fiber', null, 'item:fiber'], [null, 'item:stone', null]] };
const RIGHT: Readonly<Record<number, Stack>> = { 0: { itemKind: 'fiber', quantity: 3 }, 2: { itemKind: 'fiber', quantity: 3 }, 4: { itemKind: 'stone', quantity: 3 } };
function world(laid: Readonly<Record<number, Stack>> = RIGHT, recipes: readonly object[] = [SAMPLE]) {
  const w = storageWorld(); w.bench.editor = true; w.call(bob, 'setUntoldRecipes', { recipes: JSON.stringify(recipes) }); w.bench.editor = false;
  for (const [index, stack] of Object.entries(laid)) w.give(alice, 'crafting', Number(index), stack);
  const known = () => w.db.player_known_recipe.all().map(({ recipeId, sourceKind }) => [recipeId, sourceKind]);
  return { ...w, known, attempt: () => w.call(alice, 'tryGoods'), wait: (ticks: bigint) => { const clock = w.db.world_clock.id.find(0)!; w.db.world_clock.id.update({ ...clock, authorityTick: (clock['authorityTick'] as bigint) + ticks }); } };
}
const said = (run: () => unknown): string => { try { run(); return 'nothing'; } catch (error) { return (error as Error).message; } };

describe('trying goods that fit nothing one knows', () => {
  it('makes the piece, takes the goods for one, and the character knows the recipe from then on', () => {
    const w = world(); w.attempt();
    expect(w.db.inventory_cursor.all()).toMatchObject([{ itemKind: 'torch', quantity: 1 }]); expect(w.count()).toMatchObject({ fiber: 4, stone: 2, torch: 1 }); expect(w.known()).toEqual([['sample_untold', 'try']]);
    w.call(alice, 'craftInventoryRecipe', { recipeId: 'sample_untold', craftAll: false }); expect(w.count()).toMatchObject({ fiber: 2, stone: 1, torch: 2 });
  });
  it('costs nothing when nothing comes of it, and everything that is wrong gives the same answer', () => {
    const nearly = { ...RIGHT, 4: { itemKind: 'stick', quantity: 1 } }, answers = [world(nearly), world({ 0: { itemKind: 'plank', quantity: 1 } }), world({}), Object.assign(world(), {})].map((w, at) => {
      if (at === 3) w.bench.missing = true;
      const before = w.goods(), told = said(w.attempt); expect(w.goods()).toEqual(before); expect(w.known()).toEqual([]);
      return [told, w.db.untold_try.all().map(({ nextTick }) => nextTick)];
    });
    expect(new Set(answers.map(answer => JSON.stringify(answer, (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value))).size).toBe(1); expect(answers[0]![0]).toBe('nothing');
  });
  it('lets one try only every few seconds, right or wrong', () => {
    const w = world({ 0: { itemKind: 'plank', quantity: 1 } }), pause = tryPauseTicks(registry); expect(pause).toBeGreaterThanOrEqual(20n);
    w.attempt(); expect(w.attempt).toThrow('try_too_soon'); w.db.player_container_cell.all().forEach(({ id }) => w.db.player_container_cell.id.delete(id));
    for (const [index, stack] of Object.entries(RIGHT)) w.give(alice, 'crafting', Number(index), stack);
    w.wait(pause - 1n); expect(w.attempt).toThrow('try_too_soon'); expect(w.known()).toEqual([]);
    w.wait(1n); w.attempt(); expect(w.known()).toHaveLength(1);
  });
  it('asks for an empty hand before it looks, so a full hand tells nothing', () => {
    for (const laid of [RIGHT, { 0: { itemKind: 'plank', quantity: 1 } }]) { const w = world(laid); w.hold(alice, { itemKind: 'stone', quantity: 1 }); expect(w.attempt).toThrow('try_hand_full'); }
  });
  it('is no recipe at all for whoever has not found it: the answer is the same as for a name that does not exist', () => {
    const w = world();
    for (const [name, input, refusal] of [
      ['craftInventoryRecipe', { craftAll: false }, 'recipe_inputs_missing'],
      ['fillCraftingRecipe', {}, 'recipe_not_found'],
      ['makeAtStation', { count: 1 }, 'recipe_not_found'],
    ] as const) {
      for (const recipeId of ['sample_untold', 'no_such_recipe']) {
        expect(said(() => w.call(alice, name, { ...input, recipeId }))).toBe(refusal);
      }
    }
    expect(w.known()).toEqual([]);
  });
  it('sends a recipe only to the character who found it', () => {
    const w = world(), sent = (who: unknown) => foundRecipeRows(w.db.untold_recipe as never, w.db.player_known_recipe as never, who).map(({ id }) => id);
    expect(sent(alice)).toEqual([]); w.attempt(); expect(sent(alice)).toEqual(['recipe:sample_untold']); expect(sent(bob)).toEqual([]);
  });
});

describe('the list of a release', () => {
  it('is taken only from somebody who may write content, and says what is wrong without a name', () => {
    const w = storageWorld(), give = (recipes: string) => w.call(alice, 'setUntoldRecipes', { recipes });
    expect(() => give('[]')).toThrow('content_editor_required'); w.bench.editor = true;
    expect(() => give('[{')).toThrow('untold_recipes_unreadable'); expect(said(() => give(JSON.stringify([{ ...SAMPLE, id: 'recipe:pickaxe' }])))).toBe('untold_recipes_invalid:1: there is a recipe with this id already');
    expect(w.db.untold_recipe.all()).toEqual([]);
  });
  it('changes what it names, keeps the rest, and the same list twice writes nothing', () => {
    const w = world({}); w.bench.editor = true;
    w.call(alice, 'setUntoldRecipes', { recipes: JSON.stringify([SAMPLE]) }); expect(w.log.done).toBe(0);
    w.call(alice, 'setUntoldRecipes', { recipes: '[]' }); expect(w.db.untold_recipe.all()).toHaveLength(1);
    w.call(alice, 'setUntoldRecipes', { recipes: JSON.stringify([{ ...SAMPLE, retired: true }]) }); w.bench.editor = false;
    for (const [index, stack] of Object.entries(RIGHT)) w.give(alice, 'crafting', Number(index), stack);
    w.attempt(); expect(w.known()).toEqual([]);
  });
  it('keeps the recipe list, retry timer and recipe book off the public subscription', () => {
    const received = JSON.parse(readFileSync(new URL('../client-receives.json', import.meta.url), 'utf8'));
    for (const table of ['untold_recipe', 'untold_try', 'player_known_recipe']) expect(received.tables).not.toHaveProperty(table);
    expect(received.views.own_untold_recipes).toEqual({ columns: ['id', 'json'], perCaller: true });
    expect(received.views.own_known_recipes.perCaller).toBe(true);
  });
  it('lies in tables nobody can read, and one view shows what the caller found', () => {
    const tables = readFileSync(new URL('./untold-recipes.ts', import.meta.url), 'utf8'), source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(tables).toContain("table({ name: 'untold_recipe' }, {"); expect(tables).toContain("table({ name: 'untold_try' }, {"); expect(tables).not.toContain('public');
    expect(source.match(/db\.untold_recipe\b/gu)).toHaveLength(1); expect(source).toContain('foundRecipeRows(ctx.db.untold_recipe, ctx.db.player_known_recipe, ctx.sender)');
  });
});
