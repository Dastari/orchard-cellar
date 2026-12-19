import { AUTHORITY_HZ, type ContentRegistry } from '@orchard/sim';
import { spendable } from '@orchard/sim/living/production';
import type { InnContext, InnState } from './inn-orders.js';

export const missingFruit = 'Deliver missing fruit at the ferry landing';
export const fruitCapacity = 48;
const kettle = 4;
export const teaCapacity = 12;
export const steepTicks = 30 * AUTHORITY_HZ;

export interface TeaSupply {
  apple: number;
  pear: number;
  batch?: { ready: number; cups: number };
  shortage?: string;
}

// A single opening lot for new and pre-tea snapshots. Zero stock persists.
function supply(s: InnState) {
  return (s.teaSupply ??= { apple: fruitCapacity, pear: fruitCapacity });
}

function available(s: InnState, business: 'inn' | 'merchant') {
  const e = s.economy!;
  const cash = business === 'inn' ? spendable(s.fish, 'inn') : e.merchant.accounts[0]!.bronze;
  return e.orders.reduce((n, o) => (o.business === business ? n - o.budgetBronze : n), cash);
}

export function sellFruit(s: InnState, fruit: 'apple' | 'pear', ctx: InnContext) {
  if (!ctx.at('landing')) throw Error('Deliver fruit at the ferry landing');
  if (!s.economy || available(s, 'merchant') < 1) throw Error('Merchant has no spare bronze');
  const lot = supply(s);
  if (lot[fruit] >= fruitCapacity) throw Error('Merchant fruit store full');
  ctx.debit(fruit, 1);
  lot[fruit]++;
  s.economy.merchant.accounts[0]!.bronze--;
  delete lot.shortage;
  return 1;
}

// Only called with a cook physically at the kitchen. Settle one transition
// per sample. A paid batch holds its yield across reloads and content edits.
export function workTea(s: InnState, registry: ContentRegistry, tick: number) {
  const lot = supply(s);
  const space = teaCapacity - (s.tea ?? 0);
  if (lot.batch) {
    if (tick < lot.batch.ready || space < lot.batch.cups) return;
    s.tea = (s.tea ?? 0) + lot.batch.cups;
    delete lot.batch;
    return;
  }
  if (space <= 0) return;
  const recipe = registry.recipes.get('recipe:orchard_tea');
  if (
    !recipe ||
    recipe.recipeKind !== 'shapeless' ||
    recipe.output.item !== 'item:orchard_tea' ||
    recipe.requiresKnowledge ||
    recipe.stationRequirement ||
    recipe.skillRequirement ||
    recipe.inputs.length !== 2
  ) {
    lot.shortage = 'Orchard tea recipe unavailable';
    return;
  }
  const apple = recipe.inputs.find((i) => i.item === 'item:apple')?.count;
  const pear = recipe.inputs.find((i) => i.item === 'item:pear')?.count;
  const cups = recipe.output.count;
  if (!apple || !pear || ![apple, pear, cups].every((n) => Number.isSafeInteger(n) && n > 0)) {
    lot.shortage = 'Orchard tea recipe unavailable';
    return;
  }
  const cost = apple + pear;
  const runs = Math.min(
    Math.floor(Math.min(space, kettle) / cups),
    Math.floor(lot.apple / apple),
    Math.floor(lot.pear / pear),
    Math.floor(available(s, 'inn') / cost),
  );
  if (runs < 1) {
    lot.shortage =
      lot.apple < apple || lot.pear < pear
        ? missingFruit
        : Math.min(space, kettle) < cups
          ? 'No room for a recipe batch'
          : 'Inn needs bronze for fruit';
    return;
  }
  const merchant = s.economy!.merchant.accounts[0]!;
  if (!Number.isSafeInteger(merchant.bronze + runs * cost)) throw Error('Invalid fruit payment');
  s.fish.accounts[0]!.bronze -= runs * cost;
  merchant.bronze += runs * cost;
  lot.apple -= runs * apple;
  lot.pear -= runs * pear;
  lot.batch = { ready: tick + steepTicks, cups: runs * cups };
  delete lot.shortage;
}

export function teaNotice(s: InnState) {
  const lot = s.teaSupply;
  const stock = s.tea ?? 0;
  const batch = lot?.batch;
  const status = batch
    ? stock + batch.cups > teaCapacity
      ? 'Batch waiting for shelf space'
      : batch.cups + ' brewing · cook needed from tick ' + batch.ready
    : stock === teaCapacity
      ? 'Shelf full'
      : (lot?.shortage ?? 'Waiting for kitchen shift');
  return [
    'Orchard tea ' + stock + '/' + teaCapacity,
    status,
    lot && 'Merchant · apples ' + lot.apple + ' · pears ' + lot.pear,
  ]
    .filter(Boolean)
    .join(' · ');
}
