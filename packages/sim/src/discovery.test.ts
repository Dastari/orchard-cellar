import { statelessRoll } from './checks.js';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseRecipeDefinition } from './content/definitions.js';
import { DISCOVERY_SKILLS, discover, discoveryChance, leadsTo } from './discovery.js';
import { recipeAtGrid, recipeWays } from './recipe-ways.js';
import { runtimeRecipeDefinition } from './content/runtime.js';

const registry = bootstrapContentRegistry(), recipes = [...registry.recipes.values()].filter(({ retired }) => retired !== true);
const quality = (id: string) => ['common', 'uncommon', 'rare', 'epic', 'legendary'].indexOf(registry.items.get(registry.recipes.get(`recipe:${id}`)!.output.item)!.quality ?? 'common');
const tries = (recipeId: string, first: boolean, known: (id: string) => boolean = () => false, many = 20_000) => Array.from({ length: many }, (_, turn) => discover(registry, { recipeId, first, known, seedParts: ['somebody', turn] })).filter((id) => id !== null);

describe('what making something leads to', () => {
  it('stays with its family, as good as the piece or one step better', () => {
    const boots = leadsTo(registry, 'curled_boots'); expect(boots.length).toBeGreaterThan(5);
    for (const { id, family, trade } of recipes) for (const other of leadsTo(registry, id.slice(7))) {
      const found = registry.recipes.get(`recipe:${other}`)!;
      expect([found.family, found.trade], `${id} to ${other}`).toEqual([family, trade]); expect([0, 1], `${id} to ${other}`).toContain(quality(other) - quality(id.slice(7)));
    }
  });
  it('leads nowhere from raw goods, and from goods of a trade that teach nothing', () => {
    for (const id of ['planks', 'sticks', 'nails', 'linen_thread']) expect(leadsTo(registry, id), id).toEqual([]);
    const boots = registry.recipes.get('recipe:curled_boots')!, dull = { ...boots, experience: undefined } as unknown as typeof boots;
    expect(leadsTo({ ...registry, recipes: new Map([...registry.recipes, [boots.id, dull]]) }, 'curled_boots')).toEqual([]);
  });
  it('never offers what is special, what a bench shows anyway, or what is earned by a deed', () => {
    const ways = recipeWays(registry), open = recipes.filter(({ discoverable }) => discoverable === true); expect(open.length).toBeGreaterThan(200);
    for (const { id } of open) {
      expect(quality(id.slice(7)), id).toBeLessThan(3);
      for (const way of ['start', 'orders', 'seals', 'delve'] as const) expect(ways.get(id), id).not.toContain(way);
      if (!recipeAtGrid(runtimeRecipeDefinition(registry, id.slice(7))!.station)) expect(ways.get(id), id).not.toContain('bench');
    }
  });
  it('can reach everything that may be discovered', () => {
    const reached = new Set(recipes.flatMap(({ id }) => leadsTo(registry, id.slice(7))));
    expect(recipes.filter(({ id, discoverable }) => discoverable === true && !reached.has(id.slice(7))).map(({ id }) => id)).toEqual([]);
  });
});

describe('the chance', () => {
  it('is 5 in 100 for the first piece of a kind and 1 in 100 later', () => {
    expect(discoveryChance(registry)).toEqual({ first: 50, later: 10 });
    const first = tries('curled_boots', true).length / 200, later = tries('curled_boots', false).length / 200;
    expect(first).toBeGreaterThan(4); expect(first).toBeLessThan(6); expect(later).toBeGreaterThan(.6); expect(later).toBeLessThan(1.4);
  });
  it('doubles both chances once, and only in the trade learned', () => {
    for (const [trade, id] of Object.entries(DISCOVERY_SKILLS)) {
      expect(registry.compiled.skillNodes.find(node => node.id === id)?.description).toContain('Double');
      const recipeId = recipes.find(row => row.trade === trade && leadsTo(registry, row.id.slice(7)).length > 0)!.id.slice(7);
      for (const first of [true, false]) {
        const chance = first ? 50 : 10, other = trade === 'leather' ? DISCOVERY_SKILLS.jewels : DISCOVERY_SKILLS.leather;
        const turn = Array.from({ length: 2000 }, (_, seed) => seed).find(seed => {
          const roll = statelessRoll([seed, 'discovery.chance'], 1000);
          return roll >= chance && roll < chance * 2;
        })!;
        const tryWith = (node: string) => discover(registry, { recipeId, first, known: () => false, ranks: { [node]: 1 }, seedParts: [turn] });
        expect(tryWith(id)).not.toBeNull(); expect(tryWith(other)).toBeNull();
      }
    }
  });
  it('finds only what one does not know, everything of it sooner or later, and nothing once all is known', () => {
    const all = leadsTo(registry, 'curled_boots'), [taught, ...rest] = all;
    expect([...new Set(tries('curled_boots', true))].sort()).toEqual(all);
    expect([...new Set(tries('curled_boots', true, (id) => id === taught))].sort()).toEqual(rest);
    expect(tries('curled_boots', true, () => true)).toEqual([]);
  });
  it('gives the same answer for the same press', () => {
    const once = () => discover(registry, { recipeId: 'curled_boots', first: true, known: () => false, seedParts: ['a', 7] }); expect(once()).toBe(once());
  });
  it('is nothing when its numbers are gone or retired', () => {
    const row = registry.balances.get('balance:trade_discovery_first_per_mille')!;
    expect(discoveryChance({ balances: new Map() })).toEqual({ first: 0, later: 0 });
    expect(discoveryChance({ balances: new Map([[row.id, { ...row, retired: true }]]) }).first).toBe(0);
  });
});

it('refuses content that can be discovered from nowhere', () => {
  expect(() => parseRecipeDefinition({ ...registry.recipes.get('recipe:curled_boots')!, family: undefined })).toThrow(/family/u);
});
