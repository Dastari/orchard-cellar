import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, AUTHORITY_TICKS_PER_DAY as day } from '@orchard/sim';
import {
  advanceEconomy,
  innBoard,
  openInn,
  purchaseHouseholdDrink,
  runInn,
  type InnState,
} from './inn-orders.js';
import { steepTicks } from './tea-supply.js';

const registry = bootstrapContentRegistry();
const town = 'willowharbour';
const household = 'reader';
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));
const sample = (s: InnState, tick: number, staffed = true) =>
  advanceEconomy(registry, s, { town, tick, revision: s.revision, ...(staffed ? { kitchen: 'cook' } : {}) });
function setup() {
  const state = sample(openInn(registry), 0, false);
  state.fish.accounts[0]!.bronze -= 250;
  state.economy!.households.push({ id: household, bronze: 250, earned: 0, spent: 0, meals: 0 });
  return state;
}
function drink(s: InnState, tick: number) {
  return purchaseHouseholdDrink(registry, s, { town, household, tick, revision: s.revision });
}
it('buys finite fruit, brews and sells 48 cups over twelve days without donations, including restart', () => {
  const start = setup();
  const run = (initial: InnState) => {
    let s = initial;
    for (let i = 0; i < 12; i++) {
      const tick = i * day + 1;
      const brewing = sample(s, tick);
      expect(brewing.teaSupply).toMatchObject({ apple: 44 - 4 * i, pear: 44 - 4 * i, batch: { cups: 4 } });
      expect(sample(brewing, tick)).toBe(brewing);
      expect(sample(brewing, tick + steepTicks - 1)).toBe(brewing);
      expect(sample(brewing, tick + steepTicks, false)).toBe(brewing);
      s = sample(restart(brewing), tick + steepTicks + 1);
      expect(s.tea).toBe(4);
      for (let n = 0; n < 4; n++) {
        const sale = drink(s, tick + steepTicks + 2 + n);
        expect(sale.receipt.item).toBe('orchard_tea');
        s = sale.state;
      }
    }
    return sample(s, 13 * day);
  };
  const end = run(start);
  expect(end).toEqual(run(restart(start)));
  expect(end.tea).toBe(0);
  expect(end.teaSupply).toMatchObject({ apple: 0, pear: 0 });
  expect(innBoard(end, 'actor')).toContain('Deliver missing fruit');
  expect(end.economy!.households[0]!.drinks).toBe(48);
  expect(end.economy!.merchant.accounts[0]!.bronze - start.economy!.merchant.accounts[0]!.bronze).toBe(96);
  expect(end.fish.accounts[0]!.bronze).toBe(
    start.fish.accounts[0]!.bronze + end.economy!.households[0]!.spent - 96,
  );
  expect(() => drink(end, 13 * day + 1)).toThrow('Drink unavailable');
});

it('holds a paid batch behind donations, leaving order IDs, wage and receipts intact', () => {
  const s = setup();
  s.tea = 11;
  const brewing = sample(s, 1);
  const debit = vi.fn();
  const ctx = { actor: 'player', tick: 2, at: () => true, learned: false, debit };
  const donated = runInn(registry, brewing, brewing.revision, 'stock/tea', ctx).state;
  expect(debit).toHaveBeenCalledExactlyOnceWith('orchard_tea', 1);
  expect(sample(donated, steepTicks + 2)).toBe(donated);
  expect(innBoard(donated, 'player')).toContain('waiting for shelf space');
  const bought = drink(donated, steepTicks + 3);
  const ready = sample(bought.state, steepTicks + 4);
  expect(ready.tea).toBe(12);
  expect(ready.teaSupply?.batch).toBeUndefined();
  expect(sample(ready, steepTicks + 5)).toBe(ready);
  expect(ready.fish.jobs).toEqual(s.fish.jobs);
  expect(ready.last).toEqual(s.last);
  expect(ready.economy!.orders).toEqual(s.economy!.orders);
  expect(ready.economy!.merchant.accounts).toEqual(brewing.economy!.merchant.accounts);
});

it('pays once per delivered fruit, rejects stale and remote sales and cannot brew from apples alone', () => {
  const s = setup();
  s.teaSupply = { apple: 0, pear: 0 };
  const debit = vi.fn();
  const ctx = { actor: 'player', tick: 1, at: (site: string) => site === 'landing', learned: false, debit };
  const sell = (x: InnState, revision: number) => runInn(registry, x, revision, 'sell/apple', ctx);
  expect(() => runInn(registry, s, s.revision, 'sell/apple', { ...ctx, at: () => false })).toThrow('landing');
  const apple = sell(s, s.revision);
  expect(apple.pay).toBe(1);
  expect(() => sell(apple.state, s.revision)).toThrow('changed');
  expect(debit).toHaveBeenCalledExactlyOnceWith('apple', 1);
  const stalled = sample(apple.state, 2);
  expect(stalled.teaSupply?.batch).toBeUndefined();
  const pear = runInn(registry, stalled, stalled.revision, 'sell/pear', { ...ctx, tick: 3 });
  expect(pear.pay).toBe(1);
  expect(debit).toHaveBeenLastCalledWith('pear', 1);
  const done = sample(sample(pear.state, 4), 4 + steepTicks);
  expect(done.tea).toBe(1);
  expect(done.economy!.merchant.accounts).toEqual(s.economy!.merchant.accounts);
});
it('cannot spend the reserved porter wage or substitute a missing recipe', () => {
  const s = setup();
  s.fish.accounts[0]!.bronze = 30;
  const poor = sample(s, 1);
  expect(innBoard(poor, 'player')).toContain('needs bronze');
  expect(poor.fish.accounts[0]!.bronze).toBe(30);
  const absent = advanceEconomy({ ...registry, recipes: new Map() }, s, {
    town,
    tick: 1,
    revision: s.revision,
    kitchen: 'cook',
  });
  expect(innBoard(absent, 'player')).toContain('recipe unavailable');
  expect(absent.teaSupply?.batch).toBeUndefined();
});

it('uses the registered quantities and locks the paid yield across a content change', () => {
  const recipe = registry.recipes.get('recipe:orchard_tea')!;
  if (recipe.recipeKind !== 'shapeless') throw Error('Expected shapeless tea');
  const recipes = new Map(registry.recipes);
  recipes.set(recipe.id, {
    ...recipe,
    inputs: recipe.inputs.map((i) => (i.item === 'item:pear' ? { ...i, count: 3 } : i)),
    output: { ...recipe.output, count: 2 },
  });
  const s = setup();
  const brewing = advanceEconomy({ ...registry, recipes }, s, {
    town,
    tick: 1,
    revision: s.revision,
    kitchen: 'cook',
  });
  expect(brewing.teaSupply).toMatchObject({ apple: 46, pear: 42, batch: { cups: 4 } });
  expect(brewing.fish.accounts[0]!.bronze).toBe(s.fish.accounts[0]!.bronze - 8);
  expect(sample(restart(brewing), steepTicks + 1).tea).toBe(4);
});
