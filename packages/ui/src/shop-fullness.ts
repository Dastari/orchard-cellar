import type { ContentRegistry } from '@orchard/sim';
import { shopAppetiteFor, shopAppetiteStep, shopHungerGroup, shopHungryAgainMicros, shopWishes,
  type ShopSalePlan, type ShopSaleState } from '@orchard/sim/shop-appetite';
import { uiCountOf } from './kit/components/machine/stations.js';

const HOUR_MICROS = 3_600_000_000n;

export interface ShopFullness {
  /** How many of each picked item sell below the full price. */
  readonly reduced: Readonly<Record<string, number>>;
  /** One short note for the Sell window, or nothing when the shops are still hungry enough. */
  readonly text: string;
}

/** What the Sell window says about full shops (Farm-D5): the lower prices of this sale and when the shops are hungry
 * again, or, before that point, how many more still sell at the full price. */
export function shopFullness(registry: ContentRegistry, plan: ShopSalePlan, state: ShopSaleState,
  goods: readonly { readonly itemKind: string; readonly name: string; readonly unitPrice: number; readonly maximumQuantity: number }[],
): ShopFullness {
  const reduced: Record<string, number> = {}, byPercent = new Map<number, number>();
  let hungryAt = 0n, room: { name: string; left: number } | null = null;
  for (const line of plan.lines) {
    let less = 0;
    for (const part of line.parts) {
      byPercent.set(part.percent, (byPercent.get(part.percent) ?? 0) + part.quantity);
      if (part.percent < 100) less += part.quantity;
    }
    if (less > 0) reduced[line.itemKind] = less;
    const appetite = shopAppetiteFor(registry, line.itemKind), good = goods.find(({ itemKind }) => itemKind === line.itemKind);
    if (appetite === null || good === undefined || good.unitPrice <= 0) continue;
    const meter = plan.meters.find(({ group }) => group === shopHungerGroup(appetite, line.itemKind));
    if (less > 0) { const at = shopHungryAgainMicros(appetite, meter, state.nowMicros) ?? 0n; if (at > hungryAt) hungryAt = at; }
    const weight = appetite.fields.countBy === 'items' ? 1n : BigInt(good.unitPrice);
    const open = BigInt(shopAppetiteStep(appetite, state.vintageRank)) - (meter?.sold ?? 0n);
    const left = (open <= 0n ? 0 : Number((open + weight - 1n) / weight))
      + Math.max(0, (state.spared[line.itemKind] ?? 0) - (plan.sparedUsed[line.itemKind] ?? 0));
    const picked = line.parts.reduce((sum, part) => sum + part.quantity, 0);
    if (left < good.maximumQuantity - picked && (room === null || left < room.left)) room = { name: good.name, left };
  }
  if (hungryAt > 0n) {
    const hours = Number((hungryAt - state.nowMicros + HOUR_MICROS - 1n) / HOUR_MICROS);
    const wanted = [...byPercent].reduce((sum, [percent, quantity]) => sum + (percent > 100 ? quantity : 0), 0);
    const parts = [...byPercent].filter(([percent]) => percent <= 100).sort(([left], [right]) => right - left)
      .map(([percent, quantity]) => percent === 100 ? `${quantity} at full price` : `${quantity} at ${percent}%`);
    return { reduced, text: `${wanted > 0 ? `${wanted} wanted here, ` : 'Shops get full: '}${parts.join(', ')}. Hungry again in ${hours} ${hours === 1 ? 'hour' : 'hours'}.` };
  }
  const extra = [...byPercent].filter(([percent]) => percent > 100).map(([percent, quantity]) => `${quantity} at ${percent}%`);
  if (extra.length > 0) return { reduced, text: `Wanted here: ${extra.join(', ')} of the price.` };
  return { reduced, text: room === null ? '' : room.left === 0 ? `More ${room.name} would sell for less today.`
    : `${room.left} more ${room.name} would still sell at the full price.` };
}

/** What this villager pays extra for, for the empty Sell window: the goods to draw, how many, and for how much longer. */
export function shopWishRows(registry: ContentRegistry, state: ShopSaleState): readonly { readonly itemKind: string; readonly title: string; readonly detail: string }[] {
  return shopWishes(registry, state).filter(({ left }) => left > 0).map((wish) => {
    const hours = Math.max(1, Math.ceil(Number((wish.untilMicros - state.nowMicros) / 1_000_000n) / 3_600)), days = Math.ceil(hours / 24);
    const wanted = wish.name ? `${wish.left} ${wish.name}` : uiCountOf(wish.left, registry.items.get(`item:${wish.itemKinds[0]!}`)?.displayName ?? '');
    return { itemKind: wish.itemKinds[0]!, title: `Wants ${wanted}`,
      detail: `Pays ${wish.percent - 100}% more for ${hours < 24 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : `${days} ${days === 1 ? 'day' : 'days'}`}` };
  });
}
