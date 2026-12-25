import { itemFitsParcel, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import type { UnionMember } from '@orchard/sim/farmers-union';
import { farmersUnion, paidRank } from '@orchard/sim/farmers-union';
import { isLet, leaseDays, marketStalls, stallAt, type MarketStall } from '@orchard/sim/market-stalls';
import { starredPrice } from '@orchard/sim/stars';
import type { GameMarketGood, GameMarketModel } from '@orchard/ui/game';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import { worldPointVisible } from '@orchard/engine/camera';
import type { FailureWording } from './failure-wording.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { boardTimeLeft, coinWords } from './village-board.js';
import type { WorldInteraction } from './world-interactions.js';

/** The stalls of the market as one player sees them (`market-stalls.ts` of the sim has the rules). */
export const MARKET_FAILURES: FailureWording = [
  ['market_members_only', 'Stalls are for paid-up members of the union'], ['market_stall_taken', 'Somebody else has this stall now'], ['market_one_stall', 'You have a stall already'],
  ['market_days_too_many', 'It is paid for long enough'], ['market_not_yours', 'You do not rent this stall'], ['market_stall_full', 'No more fits on the stall'], ['market_price_invalid', 'Choose another price'],
  ['market_price_changed', 'The price has changed. Look again'], ['market_goods_gone', 'Somebody was faster. It is gone'], ['market_own_goods', 'Those are your own'], ['market_no_room', 'Your bag is full'],
  ['market_out_of_reach', 'Go back to the stall first'], ['insufficient_funds', 'You do not have that much'], ['item_not_tradeable', 'That cannot be sold here'], ['trade_item_unavailable', 'That has moved in your bag. Choose again'],
  ['container_not_empty', 'Empty it first'], ['mounted_action_forbidden', 'Get off first'], ['descent_inventory_locked', 'Finish your Delve first'],
];
interface Person { toHexString(): string }
export interface MarketStallRow { readonly id: string; readonly owner: Person; readonly ownerName: string; readonly untilMicros: bigint; readonly takenBronze: bigint }
export interface MarketGoodRow { readonly id: bigint; readonly owner: Person; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly label?: string | undefined; readonly priceBronze: bigint }
export interface MarketView {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly player: { readonly x: number; readonly y: number };
  readonly me: string | null; readonly nowMicros: bigint; readonly stalls: Iterable<MarketStallRow>;
}
export interface MarketFacts extends MarketView {
  readonly goods: Iterable<MarketGoodRow>; readonly guilds: Iterable<UnionMember>; readonly purseBronze: bigint;
  readonly cells: Iterable<{ readonly container: string; readonly index: number; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly contents?: bigint | undefined; readonly label?: string | undefined }>;
}

/** The stall somebody stands at, and who rents it now. */
export function stallHere({ registry, spaceId, player, nowMicros, stalls }: MarketView): { readonly stall: MarketStall; readonly lease: MarketStallRow | null } | null {
  const rules = marketStalls(registry);
  if (rules === null || registry.spaces.get(rules.space)?.spaceId !== spaceId) return null;
  const stall = stallAt(rules, { tileX: Math.floor(player.x / TILE_SIZE_FIXED), tileY: Math.floor(player.y / TILE_SIZE_FIXED) });
  const row = stall === null ? undefined : [...stalls].find(({ id }) => id === stall.id);
  return stall === null ? null : { stall, lease: row !== undefined && isLet(row, nowMicros) ? row : null };
}
const stallName = (name: string): string => name === '' ? 'A stall' : `${name}’s stall`;

export function marketInteractions(view: MarketView, open: (stallId: string) => void): readonly WorldInteraction<never>[] {
  const here = stallHere(view);
  if (here === null) return [];
  const { stall, lease } = here;
  return [{ kind: 'market-stall', stableId: `market-stall:${stall.id}`, x: stall.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: (stall.tileY + 1) * TILE_SIZE_FIXED,
    prompt: lease === null ? '[E] Look at the free stall' : lease.owner.toHexString() === view.me ? '[E] Your stall' : `[E] Look at ${stallName(lease.ownerName)}`, activate: () => open(stall.id) }];
}

export function marketModel(facts: MarketFacts): GameMarketModel | null {
  const { registry, me, nowMicros, purseBronze } = facts, rules = marketStalls(registry), here = stallHere(facts);
  if (rules === null || here === null) return null;
  const { stall, lease } = here, own = lease !== null && lease.owner.toHexString() === me, member = paidRank(farmersUnion(registry), facts.guilds, nowMicros) > 0;
  const itemName = (kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? kind, all = [...facts.goods].sort((left, right) => left.id < right.id ? -1 : 1);
  const good = ({ id, itemKind, quantity, durability, label, priceBronze }: MarketGoodRow): GameMarketGood => ({ id: String(id), itemKind, itemName: itemName(itemKind), quantity, durability, priceBronze, ...(label === undefined ? {} : { label }) });
  const goodsOf = (hex: string | null) => all.filter(({ owner }) => owner.toHexString() === hex).map(good), mine = goodsOf(me);
  const elsewhere = [...facts.stalls].find((row) => row.id !== stall.id && row.owner.toHexString() === me && isLet(row, nowMicros)), union = registry.guilds.get(rules.guild)?.displayName ?? '';
  const rents = member && (own || (lease === null && elsewhere === undefined));
  return {
    key: `${stall.id}:${lease?.owner.toHexString() ?? ''}`, title: own ? 'Your stall' : lease === null ? stall.name : stallName(lease.ownerName), own, purseBronze, mostPriceBronze: BigInt(rules.mostPriceBronze),
    lines: own ? [`Yours: ${boardTimeLeft(lease.untilMicros, nowMicros)}. Sold so far: ${coinWords(lease.takenBronze)}. It sells while you are away too.`]
      : lease !== null ? (all.some(({ owner }) => owner.toHexString() === lease.owner.toHexString()) ? [] : ['Nothing lies here now.'])
        : [!member ? `This stall is free. Paid-up members of the ${union} may rent it and sell at their own prices.` : elsewhere !== undefined ? 'This stall is free. You have one already.' : 'This stall is free. Rent it and sell to everybody at your own prices, also while you are away.'],
    goods: lease === null ? [] : goodsOf(lease.owner.toHexString()),
    // Goods outlive the rent. As long as somebody rents another stall they lie there and not here.
    waiting: own || elsewhere !== undefined ? [] : mine,
    rent: !rents ? [] : leaseDays(rules, own ? lease : undefined, nowMicros).map((days) => ({ days, bronze: BigInt(rules.rentBronze * days) })),
    bag: !own ? null : [...facts.cells].filter((cell) => (cell.container === 'hotbar' || cell.container === 'backpack') && cell.quantity > 0 && cell.contents === undefined && itemFitsParcel(registry, cell.itemKind))
      .sort((left, right) => left.container === right.container ? left.index - right.index : left.container === 'hotbar' ? -1 : 1)
      .map(({ container, index, itemKind, quantity, durability, label }) => ({ id: `${container}:${index}`, itemKind, itemName: itemName(itemKind), quantity, durability, ...(label === undefined ? {} : { label }),
        priceBronze: BigInt(Math.max(1, starredPrice(registry, itemKind, label, registry.items.get(`item:${itemKind}`)?.economy.sell ?? 1))) })),
    full: mine.length >= rules.mostGoods,
  };
}

/** Tells a seller who plays when somebody bought at their stall. What was sold while they were away shows on the stall itself. */
export class MarketNews {
  private known: { readonly key: string; readonly bronze: bigint } | null = null;
  read(me: string | null, stalls: Iterable<MarketStallRow>): string | null {
    const row = me === null ? undefined : [...stalls].find(({ owner }) => owner.toHexString() === me), key = `${me}:${row?.id ?? ''}`, before = this.known;
    this.known = { key, bronze: row?.takenBronze ?? 0n };
    return row === undefined || before?.key !== key || row.takenBronze <= before.bronze ? null : `Sold at your stall: ${coinWords(row.takenBronze - before.bronze)}`;
  }
}

type Inputs = Pick<GameplayPainterInputs, 'debugEntitiesHidden' | 'snapshot' | 'visible' | 'enqueueWorldDepth' | 'context' | 'cameraX' | 'cameraY' | 'scale' | 'drawSouthFacingReceiver' | 'objectPresentations'>;
/** What hangs on the front of each stall: a drawing of an empty one while it is free, fruit and a coin while somebody sells there. */
export function marketSlates({ registry, spaceId, nowMicros, stalls, goods }: Pick<MarketFacts, 'registry' | 'spaceId' | 'nowMicros' | 'stalls' | 'goods'>): readonly { readonly stall: MarketStall; readonly open: boolean }[] {
  const rules = marketStalls(registry);
  if (rules === null || registry.spaces.get(rules.space)?.spaceId !== spaceId) return [];
  const leases = [...stalls].filter((row) => isLet(row, nowMicros)), sellers = new Set([...goods].map(({ owner }) => owner.toHexString()));
  // Rented and still bare: no slate at all, for there is nothing to buy and nothing to rent.
  return rules.stalls.flatMap((stall) => { const lease = leases.find(({ id }) => id === stall.id), open = lease !== undefined && sellers.has(lease.owner.toHexString()); return lease === undefined || open ? [{ stall, open }] : []; });
}
/** The slate hangs four pixels above the ground, on the planks: within the foot of the stall, so it blocks nothing of its own. */
export function enqueueMarketSlates(input: Inputs, slates: ReturnType<typeof marketSlates>): void {
  const { debugEntitiesHidden, snapshot, visible, enqueueWorldDepth, context, cameraX, cameraY, scale, drawSouthFacingReceiver, objectPresentations } = input;
  if (debugEntitiesHidden) return;
  for (const [index, { stall, open }] of slates.entries()) {
    const x = stall.tileX * 16 + 8, y = (stall.tileY + 1) * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    const { sprite } = objectPresentations.resolve(snapshot.content, { id: BigInt(index), kind: 'market_slate', definitionId: 'object:market_slate', open, lit: false, stateJson: JSON.stringify({ open }) }), asset = sprite?.asset;
    if (asset !== null && asset !== undefined) enqueueWorldDepth(x, y, { footY: y + 0.5, tie: `market-slate:${stall.id}`,
      draw: () => drawSouthFacingReceiver(x, y, () => { drawAuthoredOverworldObject(context, asset, sprite!.animation, 0, x, y - 4, cameraX, cameraY, scale, sprite!.scale); }) });
  }
}
