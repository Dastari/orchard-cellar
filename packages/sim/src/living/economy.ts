import type { DeliveryLedger } from './ledger.js';

export type SupplyItem = 'raw_fish' | 'carrot_seeds' | 'potato_seeds';
export interface Shortage {
  town: string;
  business: string;
  item: SupplyItem;
  quantity: number;
  budgetBronze: number;
  deadline: number;
  id: string;
}

export interface Demand {
  business: string;
  item: SupplyItem;
  quantity: number;
  unitBronze: number;
}

/** Delivery holds remain senior to payroll and procurement. */
export function spendable(ledger: DeliveryLedger, id: string) {
  const account = ledger.accounts.find((a) => a.id === id);
  if (!account) throw Error('Unknown account');
  return ledger.jobs.reduce(
    (free, j) =>
      free - (j.payer === id && ['offered', 'assigned', 'carrying'].includes(j.phase) ? j.wage : 0),
    account.bronze,
  );
}

export function marketPrice(base: number, units: number, capacity: number) {
  if (
    ![base, units, capacity].every(Number.isSafeInteger) ||
    base < 1 ||
    base > Number.MAX_SAFE_INTEGER / 2 ||
    capacity < 1 ||
    units < 0 ||
    units > capacity
  )
    throw Error('Invalid price inputs');
  return Math.max(1, Math.round(base * (1.25 - (0.5 * units) / capacity)));
}

// Reconcile the complete local book. Earlier lines have priority. Quotes survive
// polls, but changing terms, losing funding or expiring invalidates their IDs.
export function replenishOrders(
  town: string,
  tick: number,
  lifetime: number,
  revision: number,
  previous: readonly Shortage[],
  demand: Demand[],
  balances: ReadonlyMap<string, number>,
) {
  const remaining = new Map(balances);
  const orders: Shortage[] = [];
  if (
    ![tick, lifetime, revision, tick + lifetime].every(Number.isSafeInteger) ||
    tick < 0 ||
    lifetime < 1 ||
    revision < 0
  )
    throw Error('Invalid market clock');
  for (const { business, item, quantity, unitBronze } of demand) {
    const available = remaining.get(business);
    if (
      available === undefined ||
      ![available, quantity, unitBronze].every(Number.isSafeInteger) ||
      quantity < 0 ||
      unitBronze < 1 ||
      available < 0
    )
      throw Error('Invalid demand');
    if (orders.some((o) => o.business === business && o.item === item)) throw Error('Duplicate demand');
    const count = Math.min(quantity, Math.floor(available / unitBronze));
    if (!count) continue;
    const budgetBronze = count * unitBronze;
    const old = previous.find(
      (o) =>
        o.town === town &&
        o.business === business &&
        o.item === item &&
        o.quantity === count &&
        o.budgetBronze === budgetBronze &&
        o.deadline > tick,
    );
    orders.push(
      old
        ? { ...old }
        : {
            town,
            business,
            item,
            quantity: count,
            budgetBronze,
            deadline: tick + lifetime,
            id: JSON.stringify([town, business, item, revision]),
          },
    );
    remaining.set(business, available - budgetBronze);
  }
  return orders;
}
