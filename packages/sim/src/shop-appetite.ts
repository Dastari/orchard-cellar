import type { ShopAppetiteContentDefinition } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';

/** Shops get full (wiki Decisions/Farm-D5). One content row (`balance`, profile `shop_appetite`) says for a group of
 * goods how much a player sells at the full price, and how the price falls after that. Every shop shares one hunger
 * per player and group; it is back some hours after the first sale. The world and the client both call `planShopSale`,
 * so the window always shows what is paid. */
export interface ShopSaleLine {
  readonly itemKind: string;
  readonly quantity: number;
  /** The full price of one, with the premium of the player's cellar. */
  readonly unitPriceBronze: number;
}

/** What a player has sold of one group since its hunger was last full. */
export interface ShopHungerMeter {
  readonly group: string;
  /** Items, or bronze at the full price: whatever the group counts. */
  readonly sold: bigint;
  readonly sinceMicros: bigint;
}

export interface ShopSalePart { readonly percent: number; readonly quantity: number; readonly unitBronze: number }

export interface ShopSaleLinePlan {
  readonly itemKind: string;
  readonly totalBronze: bigint;
  /** The best price first. */
  readonly parts: readonly ShopSalePart[];
}

export interface ShopSalePlan {
  readonly totalBronze: bigint;
  readonly lines: readonly ShopSaleLinePlan[];
  /** The meters this sale changes, to be stored. */
  readonly meters: readonly ShopHungerMeter[];
  /** How many spared goods this sale used up, by item. */
  readonly sparedUsed: Readonly<Record<string, number>>;
}

export interface ShopSaleState {
  readonly meters: readonly ShopHungerMeter[];
  /** Goods from before shops got full: always the full price, and they never fill a shop. */
  readonly spared: Readonly<Record<string, number>>;
  readonly vintageRank: number;
  readonly nowMicros: bigint;
}

const HOUR_MICROS = 3_600_000_000n;

export function shopAppetites(registry: ContentRegistry): readonly ShopAppetiteContentDefinition[] {
  return [...registry.balances.values()].filter((row): row is ShopAppetiteContentDefinition => (
    row.retired !== true && 'profile' in row && row.profile === 'shop_appetite'));
}

/** The row that names one of the item's tags, or else the row for all other goods. No row: shops never get full of it. */
export function shopAppetiteFor(registry: ContentRegistry, itemKind: string): ShopAppetiteContentDefinition | null {
  const tags = registry.items.get(`item:${itemKind}`)?.tags;
  if (tags === undefined) return null;
  const rows = shopAppetites(registry);
  return rows.find(({ fields }) => fields.tags.some((tag) => tags.includes(tag)))
    ?? rows.find(({ fields }) => fields.tags.length === 0) ?? null;
}

export function shopHungerGroup(appetite: ShopAppetiteContentDefinition, itemKind: string): string {
  const row = appetite.id.slice('balance:'.length);
  return appetite.fields.together ? row : `${row}/${itemKind}`;
}

export function shopAppetiteStep(appetite: ShopAppetiteContentDefinition, vintageRank: number): number {
  const steps = appetite.fields.step;
  return steps[Math.max(0, Math.min(steps.length - 1, Math.floor(vintageRank)))]!;
}

/** When the shops are hungry again, or null when they are now. */
export function shopHungryAgainMicros(
  appetite: ShopAppetiteContentDefinition, meter: ShopHungerMeter | undefined, nowMicros: bigint,
): bigint | null {
  if (meter === undefined || meter.sold <= 0n) return null;
  const at = meter.sinceMicros + BigInt(appetite.fields.hours) * HOUR_MICROS;
  return at > nowMicros ? at : null;
}

/** One item never pays less than one bronze, unless it is worth nothing at all. */
function priceAt(unitPriceBronze: number, percent: number): number {
  return unitPriceBronze <= 0 ? 0 : Math.max(1, Math.floor(unitPriceBronze * percent / 100));
}

/** What a sale pays. Selling in many small parts pays the same as selling all at once: each item is paid by what was
 * sold before it, and the dearest goods of a cart go first, while the shop is hungriest. */
export function planShopSale(
  registry: ContentRegistry, lines: readonly ShopSaleLine[], state: ShopSaleState,
): ShopSalePlan {
  const meters = new Map<string, ShopHungerMeter>(), sparedUsed: Record<string, number> = {};
  const planned = [...lines].sort((left, right) => right.unitPriceBronze - left.unitPriceBronze
    || (left.itemKind < right.itemKind ? -1 : left.itemKind > right.itemKind ? 1 : 0)).map((line): ShopSaleLinePlan => {
    const parts: ShopSalePart[] = [];
    const pay = (percent: number, quantity: number) => {
      if (quantity <= 0) return;
      const last = parts.at(-1);
      if (last?.percent === percent) parts[parts.length - 1] = { ...last, quantity: last.quantity + quantity };
      else parts.push({ percent, quantity, unitBronze: priceAt(line.unitPriceBronze, percent) });
    };
    const spared = Math.min(line.quantity, Math.max(0, state.spared[line.itemKind] ?? 0));
    if (spared > 0) sparedUsed[line.itemKind] = spared;
    pay(100, spared);
    let left = line.quantity - spared;
    const appetite = left > 0 ? shopAppetiteFor(registry, line.itemKind) : null;
    if (appetite === null || line.unitPriceBronze <= 0) pay(100, left);
    else {
      const { percents, restPercent, countBy } = appetite.fields, group = shopHungerGroup(appetite, line.itemKind);
      const step = BigInt(shopAppetiteStep(appetite, state.vintageRank)), weight = countBy === 'items' ? 1n : BigInt(line.unitPriceBronze);
      const stored = meters.get(group) ?? state.meters.find((meter) => meter.group === group);
      const live = meters.has(group) || shopHungryAgainMicros(appetite, stored, state.nowMicros) !== null ? stored! : null;
      let sold = live?.sold ?? 0n;
      for (let index = 0; index < percents.length && left > 0; index += 1) {
        const room = step * BigInt(index + 1) - sold;
        // The item that begins inside a step is paid by that step, even if it runs over the edge.
        const fits = room <= 0n ? 0 : Math.min(left, Number((room + weight - 1n) / weight));
        pay(percents[index]!, fits); left -= fits; sold += weight * BigInt(fits);
      }
      pay(restPercent, left); sold += weight * BigInt(left);
      meters.set(group, { group, sold, sinceMicros: live?.sinceMicros ?? state.nowMicros });
    }
    return { itemKind: line.itemKind, parts,
      totalBronze: parts.reduce((sum, part) => sum + BigInt(part.unitBronze) * BigInt(part.quantity), 0n) };
  });
  return { totalBronze: planned.reduce((sum, line) => sum + line.totalBronze, 0n), lines: planned,
    meters: [...meters.values()], sparedUsed };
}
