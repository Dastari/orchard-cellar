import type { ContentRegistry } from '@orchard/sim';
import type { InnState } from './inn-orders.js';
import type { ResidentHooks } from './resident-autonomy.js';
import { present, type Site } from './resident-route.js';
import { residentRoster } from './residents.js';

type Patient = Site & { health: number; moving: boolean; rider?: unknown };
export const ingredients = ['garlic', 'parsley'];
const price = 4;
const opening = 16;

// A household buys a small restorative preparation for bedside self-care.
// Older saves have neither ingredient bin. Materialize the opening lot once,
// on the first sale, and retain empty bins across restarts.
function quote(state: InnState, registry: ContentRegistry, household: string | undefined) {
  const economy = state.economy;
  const payer = economy?.households.find((h) => h.id === household);
  const seller = economy?.merchant.accounts.find((a) => a.id === 'merchant');
  if (
    !economy ||
    !payer ||
    !seller ||
    payer.bronze < price ||
    !Number.isSafeInteger(payer.bronze) ||
    !Number.isSafeInteger(payer.spent + price) ||
    !Number.isSafeInteger(seller.bronze + price)
  )
    return;
  const bins = economy.merchant.bins;
  const stock = ingredients.map((item) => bins.find((b) => b.id === item));
  if (ingredients.some((item) => !registry.items.get('item:' + item)?.food)) return;
  if (
    stock.some(Boolean) &&
    stock.some(
      (b, i) => !b || b.item !== ingredients[i] || b.blocked || !Number.isSafeInteger(b.units) || b.units < 1,
    )
  )
    return;
  return { payer, seller, bins, stock };
}

export function residentCare(
  registry: ContentRegistry,
  read: () => InnState,
  commit: (next: InnState) => void,
  household: (id: bigint) => string | undefined,
  patient: (id: bigint) => Patient | null | undefined,
): Pick<ResidentHooks, 'care' | 'canCare'> {
  return {
    canCare: (id) => !!quote(read(), registry, household(id)),
    care(id, tick, destination) {
      const actor = patient(id);
      const bed = residentRoster(registry).find((plan) => plan.id === id)?.home?.position;
      if (
        !actor?.health ||
        actor.moving ||
        actor.rider !== undefined ||
        !bed ||
        !present(actor, bed) ||
        !present(destination, bed) ||
        !Number.isSafeInteger(tick)
      )
        return false;
      const current = read();
      if (!Number.isSafeInteger(current.revision + 1)) return false;
      const next: InnState = JSON.parse(JSON.stringify(current));
      const sale = quote(next, registry, household(id));
      if (!sale || (sale.payer.lastConsumption ?? -1) >= tick) return false;
      ingredients.forEach((item, i) => {
        const bin = sale.stock[i];
        if (bin) bin.units--;
        else sale.bins.push({ id: item, item, units: opening - 1, capacity: opening, blocked: false });
      });
      sale.payer.bronze -= price;
      sale.payer.spent += price;
      sale.payer.lastConsumption = tick;
      sale.seller.bronze += price;
      next.revision++;
      commit(next);
      return true;
    },
  };
}
