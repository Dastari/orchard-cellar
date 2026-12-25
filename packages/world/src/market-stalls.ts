import { SenderError, table, t } from 'spacetimedb/server';
import type { ContentRegistry } from '@orchard/sim';
import { farmersUnion, paidRank } from '@orchard/sim/farmers-union';
import { goodRefusal, isLet, marketStalls, planLease, planPurchase, stallAt } from '@orchard/sim/market-stalls';
import { effectiveGuildNowMicros, playerGuildRecords } from './guilds.js';
import type { WorldReducerContext as Context } from './index.js';

/** Who rents which stall of the market, and what lies on it (`market-stalls.ts` of the sim). Everybody sees both, because
 * everybody may buy. Goods belong to their seller and not to the stall: they outlive the rent. Bags and statistics belong to the caller. */
export const market_stall = table(
  { name: 'market_stall', public: true, indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }] },
  { id: t.string().primaryKey(), owner: t.identity(), ownerName: t.string(), untilMicros: t.i64() },
);
/** What the stall somebody rents has brought in so far. Nobody else is told: they read it through `own_market_till`. */
export const market_till = table({ name: 'market_till', public: false }, { owner: t.identity().primaryKey(), takenBronze: t.u64() });
export const market_good = table(
  { name: 'market_good', public: true, indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }] },
  { id: t.u64().primaryKey().autoInc(), owner: t.identity(), itemKind: t.string(), quantity: t.u16(), durability: t.u16(), lit: t.bool(), label: t.option(t.string()), /** For one piece. */ priceBronze: t.u64() },
);
type Identity = Context['sender'];
type Place = { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
export type MarketGoodRow = NonNullable<ReturnType<Context['db']['market_good']['id']['find']>>;
type Stack = Pick<MarketGoodRow, 'itemKind' | 'quantity' | 'durability' | 'lit' | 'label'>;
const refuse = (code: string): never => { throw new SenderError(code); };

/** The stall somebody stands at, and the rules of its market. */
function standing(registry: ContentRegistry, place: Place) {
  const rules = marketStalls(registry), stall = rules === null || registry.spaces.get(rules.space)?.spaceId !== place.spaceId ? null : stallAt(rules, place);
  return rules === null || stall === null ? refuse('market_out_of_reach') : { rules, stall };
}
const purseOf = (ctx: Context, identity: Identity) => ctx.db.player_wallet.identity.find(identity) ?? refuse('wallet_not_ready');

function setTill(ctx: Context, owner: Identity, takenBronze: bigint): void {
  if (ctx.db.market_till.owner.find(owner) === null) ctx.db.market_till.insert({ owner, takenBronze }); else ctx.db.market_till.owner.update({ owner, takenBronze });
}

/** Rents the stall one stands at, or stays longer on it. Says what it cost. */
export function rentStall(ctx: Context, registry: ContentRegistry, place: Place, days: number): bigint {
  const { rules, stall } = standing(registry, place), nowMicros = effectiveGuildNowMicros(ctx), wallet = purseOf(ctx, ctx.sender);
  const row = ctx.db.market_stall.id.find(stall.id) ?? undefined, own = row?.owner.isEqual(ctx.sender) === true, union = farmersUnion(registry);
  const plan = planLease({ rules, days, nowMicros, balanceBronze: wallet.balanceBronze, lease: row, own, member: union?.guild === rules.guild && paidRank(union, playerGuildRecords(ctx, ctx.sender), nowMicros) > 0,
    elsewhere: [...ctx.db.market_stall.by_owner.filter(ctx.sender)].some((other) => other.id !== stall.id && isLet(other, nowMicros)) });
  if (!plan.ok) return refuse(plan.code);
  const stays = own && isLet(row, nowMicros), next = { id: stall.id, owner: ctx.sender, ownerName: ctx.db.player_public.identity.find(ctx.sender)?.displayName ?? '', untilMicros: plan.untilMicros };
  if (!stays) setTill(ctx, ctx.sender, 0n);
  // An old lease of the same person says nothing any more.
  for (const old of [...ctx.db.market_stall.by_owner.filter(ctx.sender)]) if (old.id !== stall.id) ctx.db.market_stall.id.delete(old.id);
  if (row === undefined) ctx.db.market_stall.insert(next); else ctx.db.market_stall.id.update(next);
  if (plan.bronze > 0n) ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze - plan.bronze });
  return plan.bronze;
}
/** Lays a stack on one's own stall. The caller takes it out of the bag, all in one go with this. */
export function layOut(ctx: Context, registry: ContentRegistry, place: Place, stack: Stack, priceBronze: bigint): void {
  const { rules, stall } = standing(registry, place), lease = ctx.db.market_stall.id.find(stall.id);
  if (!isLet(lease, effectiveGuildNowMicros(ctx)) || !lease.owner.isEqual(ctx.sender)) return refuse('market_not_yours');
  const code = goodRefusal(registry, rules, { ...stack, priceBronze }, [...ctx.db.market_good.by_owner.filter(ctx.sender)].length);
  if (code !== null) return refuse(code);
  ctx.db.market_good.insert({ id: 0n, owner: ctx.sender, itemKind: stack.itemKind, quantity: stack.quantity, durability: stack.durability, lit: stack.lit, label: stack.label, priceBronze });
}
/** Takes one's own goods back, at any stall and also long after the rent has ended. The caller puts them into the bag. */
export function takeBack(ctx: Context, registry: ContentRegistry, place: Place, id: bigint): MarketGoodRow {
  standing(registry, place);
  const good = ctx.db.market_good.id.find(id);
  if (good === null || !good.owner.isEqual(ctx.sender)) return refuse('market_goods_gone');
  ctx.db.market_good.id.delete(id);
  return good;
}
/** Buys some of a stack at the stall one stands at. The coins go from purse to purse, whether the seller is there or not. */
export function buyGood(ctx: Context, registry: ContentRegistry, place: Place, id: bigint, wanted: { readonly quantity: number; readonly priceBronze: bigint }): { readonly bought: Stack; readonly bronze: bigint; readonly seller: Identity } {
  const { stall } = standing(registry, place), lease = ctx.db.market_stall.id.find(stall.id), good = ctx.db.market_good.id.find(id);
  if (good === null || !isLet(lease, effectiveGuildNowMicros(ctx)) || !lease.owner.isEqual(good.owner)) return refuse('market_goods_gone');
  if (good.owner.isEqual(ctx.sender)) return refuse('market_own_goods');
  const wallet = purseOf(ctx, ctx.sender), plan = planPurchase(good, wanted, wallet.balanceBronze);
  if (!plan.ok) return refuse(plan.code);
  const theirs = purseOf(ctx, good.owner);
  ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze - plan.bronze });
  ctx.db.player_wallet.identity.update({ ...theirs, balanceBronze: theirs.balanceBronze + plan.bronze });
  setTill(ctx, good.owner, (ctx.db.market_till.owner.find(good.owner)?.takenBronze ?? 0n) + plan.bronze);
  if (plan.left === 0) ctx.db.market_good.id.delete(id); else ctx.db.market_good.id.update({ ...good, quantity: plan.left });
  return { bought: { itemKind: good.itemKind, quantity: wanted.quantity, durability: good.durability, lit: good.lit, label: good.label }, bronze: plan.bronze, seller: good.owner };
}
