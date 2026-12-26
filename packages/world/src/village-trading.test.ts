import { expect, it } from 'vitest';
import { AUTHORITY_HZ as hz, AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry } from '@orchard/sim';
import { canBuyProvision } from './economy.js';
import { advanceEconomy, openInn, purchaseHouseholdDrink, type InnState } from './inn-orders.js';
import { settleResidentShifts } from './resident-payroll.js';
import { residentRoster } from './residents.js';
import { steepTicks } from './tea-supply.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const town = 'willowharbour';
const kitchen = roster.find((p) => p.role === 'cook')!;
const orchard = roster.find((p) => p.role === 'resident_orchard')!;
const start = Math.ceil(Math.max(kitchen.start, orchard.start) / hz) * hz;

// Controlled attendance isolates the cash cycle. No player restocks fruit,
// chooses a wage recipient or tops up a household's balance.
function trade(restart: boolean) {
  let state: InnState = openInn(registry);
  state.teaSupply = { apple: 0, pear: 0 };
  const repeatPay = new Set<string>();
  const buyers = new Set<string>();
  let lastDaySold = -1;
  for (let d = 0; d < 36; d++) {
    for (let t = 0; t < day; t += hz) {
      const tick = d * day + t;
      const workers = new Map(
        roster
          .filter((p) => t >= p.start && t < p.end && (t < p.pause || t >= p.pause + 375))
          .map((p) => [p.role, p.id]),
      );
      const payroll = { calendar: BigInt(tick), workers };
      if (t === 0 || t === start || t === start + steepTicks) {
        state = advanceEconomy(registry, state, {
          town,
          tick,
          revision: state.revision,
          payroll,
          ...(t === 0 ? {} : { kitchen: 'cook' }),
        });
        if (t === start && restart) state = JSON.parse(JSON.stringify(state));
      } else {
        settleResidentShifts(state, registry, payroll);
      }
      if (t !== start + steepTicks) continue;
      const queue = [...state.economy!.households].sort((a, b) => (a.drinks ?? 0) - (b.drinks ?? 0));
      for (const [i, buyer] of queue.entries()) {
        if (!canBuyProvision(state, registry, buyer.id, 'drink')) continue;
        state = purchaseHouseholdDrink(registry, state, {
          town,
          tick: tick + i + 1,
          revision: state.revision,
          household: buyer.id,
        }).state;
        buyers.add(buyer.id);
        lastDaySold = d;
      }
    }
    const e = state.economy!;
    const employers = e.payroll!.employers;
    for (const post of employers) {
      if (d >= 7 && post.credits.some((c) => c.paid > 0)) repeatPay.add(post.role);
    }
    const accounts = [
      ...state.fish.accounts,
      ...state.farm.ledger.accounts,
      ...e.merchant.accounts,
      ...e.households,
      ...employers,
    ];
    expect(accounts.every((a) => Number.isSafeInteger(a.bronze) && a.bronze >= 0)).toBe(true);
    expect(accounts.reduce((total, a) => total + a.bronze, 0)).toBe(550);
  }
  return { state, buyers, repeatPay, lastDaySold };
}

it('turns attended harvests into household purchases and recurring wages from empty fruit stores', () => {
  const run = trade(false);
  expect(trade(true)).toEqual(run);
  expect(run.buyers.size).toBe(13);
  expect(run.repeatPay.size).toBe(13);
  expect(run.lastDaySold).toBe(35);
});
