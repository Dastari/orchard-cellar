import { AUTHORITY_TICKS_PER_DAY as day, type ContentRegistry } from '@orchard/sim';
import { household, transfer, type Economy } from './economy.js';
import type { InnState } from './inn-orders.js';

export type Provisions = { meal: number; drink: number; harvest: number; draw: number; sold: number };
type Kind = 'meal' | 'drink';

// The market garden keeps two days of staples. Retain one turnip per plot
// for seed. A staffed visit can collect one mature lot and draw one cistern,
// never accumulated output for days when the garden was unattended.
export function tendProvisions(e: Economy, registry: ContentRegistry, tick: number) {
  const crop = registry.crops.get('crop:turnip');
  if (
    !crop ||
    crop.retired ||
    crop.harvestItem !== 'item:turnip' ||
    !registry.items.get(crop.harvestItem)?.food
  )
    return;
  const duration = Number(crop.growthTicks);
  const yieldCount = (crop.harvestQuantity - 1) * 64;
  if (![duration, yieldCount].every((n) => Number.isSafeInteger(n) && n > 0)) return;
  const stock = (e.provisions ??= {
    meal: 128,
    drink: 160,
    harvest: tick + duration,
    draw: tick + day / 2,
    sold: 0,
  });
  if (tick >= stock.harvest && stock.meal < 128) {
    stock.meal = Math.min(128, stock.meal + yieldCount);
    stock.harvest = tick + duration;
  }
  if (tick >= stock.draw && stock.drink < 160) {
    stock.drink = Math.min(160, stock.drink + 80);
    stock.draw = tick + day / 2;
  }
}

// One bronze per staple. A neighbour can cover a shortfall out of
// savings above the next meal and drink. No overdrafts or promises of future wages.
function payer(e: Economy, id: string) {
  const own = e.households.find((h) => h.id === id);
  if (own?.bronze) return own;
  return e.households.reduce<typeof own | undefined>(
    (best, h) => (h.bronze > (best?.bronze ?? 2) ? h : best),
    undefined,
  );
}
export function canBuyStaple(e: Economy | undefined, id: string, kind: Kind) {
  return !!e?.provisions && e.provisions[kind] > 0 && !!payer(e, id);
}

export function buyStaple(s: InnState, id: string, kind: Kind, tick: number) {
  const e = s.economy;
  const stock = e?.provisions;
  if (
    !e ||
    !stock ||
    !(stock[kind] > 0) ||
    !Number.isSafeInteger(tick) ||
    !Number.isSafeInteger(s.revision + 1)
  )
    return;
  const from = payer(e, id);
  if (!from) return;
  const h = household(e, id);
  if ((h.lastConsumption ?? -1) >= tick) return;
  transfer(from, s.fish.accounts[0]!, 1);
  from.spent++;
  if (from !== h) h.sponsored = (h.sponsored ?? 0) + 1;
  stock[kind]--;
  stock.sold++;
  if (kind === 'meal') h.meals++;
  else h.drinks = (h.drinks ?? 0) + 1;
  h.lastConsumption = tick;
  s.revision++;
  return {
    consumed: true as const,
    receipt: JSON.stringify({
      household: id,
      payer: from.id,
      item: kind === 'meal' ? 'turnip' : 'water',
      bronze: 1,
      tick,
      revision: s.revision,
    }),
  };
}
