import type { MarketStallsFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { itemFitsParcel } from './parcels.js';

/** The market (wiki Roadmap/Guilds/Farmers' Union): a paid-up member of the union rents a stall by the real day and lays goods on
 * it, each at a price of their own. Anybody buys there, also while the seller is away, and the coins go straight into the
 * seller's purse. When the rent ends the stall is free for the next one; goods that nobody bought wait for their owner,
 * who takes them back at any stall, or sells on from the next one they rent. Nothing is lost. */
export type MarketStall = MarketStallsFields['stalls'][number];
export interface StallLease { readonly id: string; readonly untilMicros: bigint }
interface Place { readonly tileX: number; readonly tileY: number }
type Plan<Good> = ({ readonly ok: true } & Good) | { readonly ok: false; readonly code: string };
const DAY_MICROS = 86_400_000_000n, no = (code: string) => ({ ok: false, code }) as const;

export function marketStalls(registry: Pick<ContentRegistry, 'balances'>): MarketStallsFields | null {
  for (const row of registry.balances.values()) if (row.retired !== true && 'profile' in row && row.profile === 'market_stalls') return row.fields;
  return null;
}
const steps = (stall: Place, place: Place): number => Math.max(Math.abs(stall.tileX - place.tileX), Math.abs(stall.tileY - place.tileY));
/** The stall somebody stands at: the nearest one in reach. */
export const stallAt = (rules: MarketStallsFields, place: Place): MarketStall | null =>
  [...rules.stalls].filter((stall) => steps(stall, place) <= rules.reachTiles).sort((left, right) => steps(left, place) - steps(right, place))[0] ?? null;
export const isLet = (lease: StallLease | undefined | null, nowMicros: bigint): lease is StallLease => lease != null && lease.untilMicros > nowMicros;

/** Renting a free stall, or staying longer on one's own. One stall for each person, so that five stalls serve more than one. */
export function planLease(input: {
  readonly rules: MarketStallsFields; readonly member: boolean; readonly days: number; readonly nowMicros: bigint; readonly balanceBronze: bigint;
  /** Who has the stall now, whether that is the one who asks, and whether they rent another one. */
  readonly lease: StallLease | undefined; readonly own: boolean; readonly elsewhere: boolean;
}): Plan<{ readonly bronze: bigint; readonly untilMicros: bigint }> {
  const { rules, lease, nowMicros, days } = input, taken = isLet(lease, nowMicros);
  if (!input.member) return no('market_members_only');
  if (taken && !input.own) return no('market_stall_taken');
  if (input.elsewhere) return no('market_one_stall');
  if (!Number.isSafeInteger(days) || days < 1) return no('market_days_invalid');
  const untilMicros = (taken ? lease.untilMicros : nowMicros) + BigInt(days) * DAY_MICROS;
  if (untilMicros - nowMicros > BigInt(rules.mostDays) * DAY_MICROS) return no('market_days_too_many');
  const bronze = BigInt(rules.rentBronze) * BigInt(days);
  return input.balanceBronze < bronze ? no('insufficient_funds') : { ok: true, bronze, untilMicros };
}
/** How many of these numbers of days can be paid for now. */
export const leaseDays = (rules: MarketStallsFields, own: StallLease | undefined, nowMicros: bigint): readonly number[] =>
  [...new Set([1, 7, rules.mostDays])].filter((days) => (isLet(own, nowMicros) ? own.untilMicros - nowMicros : 0n) + BigInt(days) * DAY_MICROS <= BigInt(rules.mostDays) * DAY_MICROS);

/** Why these goods cannot lie on the stall at this price, or null. */
export function goodRefusal(registry: ContentRegistry, rules: MarketStallsFields, good: { readonly itemKind: string; readonly quantity: number; readonly priceBronze: bigint }, lying: number): string | null {
  if (good.quantity < 1 || !itemFitsParcel(registry, good.itemKind)) return 'item_not_tradeable';
  if (good.priceBronze < 1n || good.priceBronze > BigInt(rules.mostPriceBronze)) return 'market_price_invalid';
  return lying >= rules.mostGoods ? 'market_stall_full' : null;
}
/** Buying some of a stack. The price is the one the buyer saw: if it is another one by now, nothing is bought. */
export function planPurchase(good: { readonly quantity: number; readonly priceBronze: bigint }, wanted: { readonly quantity: number; readonly priceBronze: bigint }, balanceBronze: bigint): Plan<{ readonly bronze: bigint; readonly left: number }> {
  if (wanted.priceBronze !== good.priceBronze) return no('market_price_changed');
  if (!Number.isSafeInteger(wanted.quantity) || wanted.quantity < 1 || wanted.quantity > good.quantity) return no('market_goods_gone');
  const bronze = good.priceBronze * BigInt(wanted.quantity);
  return balanceBronze < bronze ? no('insufficient_funds') : { ok: true, bronze, left: good.quantity - wanted.quantity };
}
