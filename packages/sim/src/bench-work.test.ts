import { describe, expect, it } from 'vitest';
import { fewerBlows, FEWEST_BLOWS, benchLuck, benchMotion, BENCH_MOTIONS, benchWorkTerms, FASTEST_WORK_PERCENT, lastGrade, luckyRecipe, soakedGrade, soakGrades, soakPlaces, soakState } from './bench-work.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeRecipeSkillSatisfied } from './content/farming-runtime.js';
import { BLOWS, blowTotal, BRIGHT_TICKS } from './smithing.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { recipeIngredientStacks, type RecipeDefinition } from './recipes.js';
import { villageOrders } from './village-orders.js';
import { SKILL_NODE_DEFINITIONS } from './skill-trees.js';

const registry = bootstrapContentRegistry(), recipes = Object.values(registry.compiled.recipes);
const timed = recipes.filter(({ workSeconds, waitSeconds }) => workSeconds !== undefined || waitSeconds !== undefined);
const recipe = (id: string): RecipeDefinition => registry.compiled.recipes[id]!;
const sell = (itemKind: string) => registry.items.get(`item:${itemKind}`)!.economy.sell;
const parts = (made: RecipeDefinition) => recipeIngredientStacks(made).reduce((total, { itemKind, quantity }) => total + sell(itemKind) * quantity, 0);
/** Everything the trees teach, at the highest rank. */
const MASTER = Object.fromEntries(SKILL_NODE_DEFINITIONS.map(({ id, maxRank }) => [id, maxRank]));
/** What a piece brings on average with these skills, against what went into it. */
function worth(made: RecipeDefinition, ranks: Readonly<Record<string, number>>): { readonly brings: number; readonly costs: number } {
  const { extraPercent, spare } = benchWorkTerms(registry, made, ranks);
  return { brings: sell(made.output.itemKind) * (made.output.quantity + extraPercent / 100),
    costs: parts(made) - spare.reduce((total, { itemKind, percent }) => total + sell(itemKind) * percent / 100, 0) };
}

describe('work at a bench', () => {
  it('has a bench with a motion and a moving picture for every piece that takes time', () => {
    expect(timed.length).toBeGreaterThan(8);
    for (const { id, station } of timed) {
      const benches = [...registry.objects.values()].filter(({ components }) => components.identity?.tags.includes(`station.${station}`) && components.frame?.ref === 'frame:bench');
      expect(benches.length, id).toBeGreaterThan(0);
      for (const { components } of benches) {
        expect(BENCH_MOTIONS.map((motion) => `motion.${motion}`)).toContain(`motion.${benchMotion(components.identity!.tags)}`);
        expect(components.identity!.tags.some((tag) => tag.startsWith('motion.')), `${station} says how the hands move`).toBe(true);
        expect(components.states?.['work'], station).toMatchObject({ type: 'enum' });
        expect(components.overrides?.map(({ when }) => when['work']), station).toEqual(expect.arrayContaining(['working', 'done']));
      }
    }
  });

  it('is quicker with skill, and never quicker than the hands can be', () => {
    const saddle = recipe('saddle'), plain = benchWorkTerms(registry, saddle, {}).ticks;
    expect(plain).toBe(saddle.workSeconds! * AUTHORITY_HZ);
    // Broken numbers and skills of another trade help nobody.
    expect(benchWorkTerms(registry, saddle, { leather_sure_stitch: -1, tool_mining: 3 }).ticks).toBe(plain);
    expect(benchWorkTerms(registry, saddle, { leather_sure_stitch: 1 }).ticks).toBe(plain * 80 / 100);
    expect(benchWorkTerms(registry, saddle, { leather_sure_stitch: 9 }).ticks).toBe(plain);
    const master = benchWorkTerms(registry, saddle, MASTER).ticks;
    expect(master).toBeLessThan(plain); expect(master).toBeGreaterThanOrEqual(plain * FASTEST_WORK_PERCENT / 100);
  });

  it('gives luck only from learnt skills, and takes it off the goods', () => {
    const saddle = recipe('saddle');
    expect(benchWorkTerms(registry, saddle, {})).toMatchObject({ extraPercent: 0, spare: [] });
    const { spare } = benchWorkTerms(registry, saddle, MASTER);
    expect(spare).toContainEqual({ itemKind: 'leather', percent: 24 });
    const terms = benchWorkTerms(registry, recipe('leather_strip'), MASTER);
    expect(terms.extraPercent).toBe(10);
    expect(benchLuck(terms, () => 99)).toEqual({ extra: 0, spared: [] });
    expect(luckyRecipe(recipe('leather_strip'), benchLuck(terms, () => 0)).output.quantity).toBe(3);
    const spared = luckyRecipe(saddle, { extra: 0, spared: ['leather'] });
    expect(recipeIngredientStacks(spared).find(({ itemKind }) => itemKind === 'leather')!.quantity).toBe(3);
  });

  it('makes a smith quicker at the anvil: metal stays bright longer and a piece needs fewer blows', () => {
    const sword = recipe('arming_sword'), plain = benchWorkTerms(registry, sword, {}), master = benchWorkTerms(registry, sword, MASTER);
    expect(plain).toMatchObject({ brightTicks: BRIGHT_TICKS, blows: sword.blows });
    expect(master.brightTicks).toBe(BRIGHT_TICKS * 136n / 100n);
    // Eleven blows, and forty in a hundred less.
    expect([blowTotal(sword.blows!), blowTotal(master.blows!)]).toEqual([11, 7]);
    // A weaponsmith knows nothing about armour, and what is not worked hot has no blows.
    expect(benchWorkTerms(registry, recipe('sallet'), { smith_weaponsmith: 3 }).blows).toEqual(recipe('sallet').blows);
    expect(benchWorkTerms(registry, recipe('nails'), MASTER).blows).toBeUndefined();
  });

  it('never takes a kind of blow out of a design, and leaves at least three blows', () => {
    for (const { blows, id } of recipes) if (blows !== undefined) {
      const few = fewerBlows(blows, 90);
      expect(blowTotal(few), id).toBeGreaterThanOrEqual(Math.min(FEWEST_BLOWS, blowTotal(blows)));
      for (const blow of BLOWS) { expect(few[blow], id).toBeLessThanOrEqual(blows[blow]); expect(few[blow] > 0, id).toBe(blows[blow] > 0); }
    }
  });

  it('keeps the finest goods for those who have learnt the trade', () => {
    for (const [id, needed, trade] of [['fine_saddle', 5, 'leather'], ['masters_saddle', 11, 'leather'], ['fine_cushion', 5, 'tailoring'], ['masters_tapestry', 11, 'tailoring'], ['fine_brooch', 5, 'jewels'], ['masters_egg', 9, 'jewels'],
      ['fine_casket', 5, 'woodwork'], ['masters_cabinet', 10, 'woodwork'], ['fine_lantern_bracket', 5, 'smithing'], ['masters_rose', 14, 'smithing']] as const) {
      const ranks = (count: number) => { let left = count; return Object.fromEntries(SKILL_NODE_DEFINITIONS.filter(({ specialization }) => specialization === trade).map(({ id: node, maxRank }) => { const take = Math.min(left, maxRank); left -= take; return [node, take]; })); };
      expect(runtimeRecipeSkillSatisfied(registry, id, ranks(needed - 1))).toBe(false);
      expect(runtimeRecipeSkillSatisfied(registry, id, ranks(needed))).toBe(true);
    }
  });
});

describe('the coins of the trades', () => {
  it('makes no coins from nothing, with no skill or with every skill there is', () => {
    const loops = timed.flatMap((made) => [{}, MASTER].flatMap((ranks) => {
      const { brings, costs } = worth(made, ranks);
      return brings > costs ? [`${made.id}: ${brings} > ${costs}`] : [];
    }));
    // A hide becomes leather with time, as it does in the barrel: see the next test. String is twisted fiber, which no
    // shop sells, at the wheel as by hand.
    expect(loops.filter((line) => !/^(leather_vat|soft_leather|sole_leather|spin_string):/u.test(line))).toEqual([]);
    expect(worth(recipe('spin_string'), MASTER).brings).toBe(worth(recipe('string'), {}).brings);
  });

  it('makes no coins at the anvil or the workbench either: no skill turns an honest piece into a coin machine', () => {
    const turned = recipes.filter(({ trade }) => trade !== undefined).filter((made) => {
      const plain = worth(made, {}), master = worth(made, MASTER);
      // The leathers of the vat are paid for time, and the next test holds what skill adds to them.
      return !['soft_leather', 'sole_leather'].includes(made.id) && plain.brings <= plain.costs && master.brings > master.costs;
    });
    expect(turned.map(({ id }) => id)).toEqual([]);
  });

  it('makes no coins from a full purse: buying everything in shops costs more than any order for the goods pays', () => {
    const buys = (itemKind: string) => { const { buy } = registry.items.get(`item:${itemKind}`)!.economy; return buy ?? Infinity; };
    const cheapest = new Map<string, number>([...registry.items.keys()].map((id) => [id.slice('item:'.length), buys(id.slice('item:'.length))]));
    // What a thing costs in coins alone, with every skill: bought, or made from what is cheapest.
    for (let round = 0; round < 8; round += 1) for (const made of recipes) {
      const { extraPercent, spare } = benchWorkTerms(registry, made, MASTER);
      const cost = recipeIngredientStacks(made).reduce((total, { itemKind, quantity }) => total + cheapest.get(itemKind)! * (quantity - (spare.find((entry) => entry.itemKind === itemKind)?.percent ?? 0) / 100), 0) / (made.output.quantity + extraPercent / 100);
      if (cost < cheapest.get(made.output.itemKind)!) cheapest.set(made.output.itemKind, cost);
    }
    const goods = villageOrders(registry).filter((order) => registry.items.get(order.item)!.tags.some((tag) => tag.startsWith('trade_good.')) || order.itemKind === 'turned_handle');
    expect(goods.length).toBeGreaterThan(8);
    for (const order of goods) expect((sell(order.itemKind) * order.quantity + order.bonusBronze) / order.quantity, order.id).toBeLessThanOrEqual(cheapest.get(order.itemKind)!);
  });

  it('pays the same for a hide from the vat as for one from the barrel, and a tanner\'s skill adds less than a tenth', () => {
    const barrel = registry.processes.get('process:tan_hide')!, out = barrel.outputs[0]!;
    const perHide = sell(out.item.slice('item:'.length)) * out.count / barrel.input.count;
    for (const id of ['leather_vat', 'soft_leather', 'sole_leather']) {
      expect(worth(recipe(id), {}).brings, id).toBeLessThanOrEqual(perHide);
      expect(worth(recipe(id), MASTER).brings, id).toBeLessThanOrEqual(perHide * 1.1);
    }
  });

  it('never throws good goods away: a finished piece brings most of what went into it', () => {
    for (const made of timed.filter(({ output }) => registry.items.get(`item:${output.itemKind}`)!.tags.some((tag) => tag.startsWith('trade_good.')))) {
      const { brings, costs } = worth(made, {});
      expect(brings, made.id).toBeGreaterThanOrEqual(costs * 0.8);
    }
  });
});

describe('the tanning vat', () => {
  const grades = soakGrades(registry, 'tanning_vat', {}), at = (since: number, liquor: number, seconds: number) => soakedGrade(grades, { since, liquor }, since + seconds * AUTHORITY_HZ)?.recipe.output.itemKind ?? null;
  it('turns a hide into soft leather, then leather, then sole leather', () => {
    expect([899, 900, 1799, 1800, 3599, 3600, 90_000].map((seconds) => at(100, 4, seconds))).toEqual([null, 'soft_leather', 'soft_leather', 'leather', 'leather', 'sole_leather', 'sole_leather']);
  });
  it('goes no further than its liquor', () => {
    expect([1, 2, 4].map((liquor) => at(5, liquor, 90_000))).toEqual(['soft_leather', 'leather', 'sole_leather']);
    expect(lastGrade(grades, { since: 5, liquor: 3 })?.recipe.id).toBe('leather_vat');
  });
  it('is quicker for a tanner', () => {
    const quick = soakGrades(registry, 'tanning_vat', { explorer_root: 1, leather_tanner: 3 });
    expect(quick.map(({ ticks }) => ticks)).toEqual(grades.map(({ ticks }) => ticks * 0.7));
  });
  it('remembers its places in the state of the object', () => {
    const states = registry.objects.get('object:tanning_vat')!.components.states, places = [{ since: 7, liquor: 4 }, { since: 0, liquor: 0 }, { since: 9, liquor: 1 }, { since: 0, liquor: 0 }];
    expect(soakPlaces(states, soakState(places))).toEqual(places);
    expect(soakPlaces(states, {})).toHaveLength(4);
    expect(soakPlaces(registry.objects.get('object:saddlers_bench')!.components.states, {})).toEqual([]);
  });
});
