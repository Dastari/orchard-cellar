import { SenderError } from 'spacetimedb/server';
import type { ContentRegistry, MerchantContentResolver } from '@orchard/sim';
import { DUES_DAY_MICROS, farmersUnion, isUnionVendor, memberBuyPrice, openShelves, paidRank, planDues, unionDuties, unionRecord, unionState } from '@orchard/sim/farmers-union';
import { changePlayerGuildStanding, effectiveGuildNowMicros, joinPlayerGuild, playerGuildRecords, setPlayerGuildPaidUntil } from './guilds.js';
import type { WorldReducerContext as Context } from './index.js';

/** The union of the farmers (wiki Roadmap/Guilds/Farmers' Union): what the world does for its members. The rules themselves are in
 * `farmers-union.ts` of the simulation, and the client shows by the same ones. */
type Reads = Pick<Context, 'db' | 'timestamp' | 'sender'>;

export function buyerOf(ctx: Reads, registry: ContentRegistry): { /** The rank the shops of the union go by; 0 for everybody else. */ readonly rank: number; readonly shelves: readonly string[] } {
  const rules = farmersUnion(registry), records = playerGuildRecords(ctx, ctx.sender), now = effectiveGuildNowMicros(ctx);
  return { rank: paidRank(rules, records, now), shelves: openShelves(registry, records, now) };
}

/** What goods cost this buyer at this person. */
export const memberContent = (registry: ContentRegistry, content: MerchantContentResolver, npcId: bigint, rank: number): MerchantContentResolver => ({ ...content, economyFor: (itemKind) => {
  const economy = content.economyFor(itemKind);
  return economy === null || economy.buyPriceBronze === null ? economy : { ...economy, buyPriceBronze: memberBuyPrice(registry, itemKind, npcId, rank, economy.buyPriceBronze) };
} });

/** What a letter asks of a member whose dues run out: one period, and the key by which it is asked only once. The key names the
 * character, because each of an account pays for itself, and the day until which the dues are paid. Null when nothing is due. */
export function duesBill(ctx: Pick<Context, 'db' | 'timestamp'>, registry: ContentRegistry, identity: Context['sender']): { readonly key: string; readonly bronze: bigint } | null {
  const rules = farmersUnion(registry), record = rules === null ? undefined : unionRecord(rules, playerGuildRecords(ctx, identity)), now = effectiveGuildNowMicros(ctx);
  if (rules === null || !['soon', 'late'].includes(unionState(rules, record, now))) return null;
  const plan = planDues(rules, record, 1, now);
  return plan.ok ? { key: `union_dues:${identity.toHexString()}:${record!.paidUntilMicros! / DUES_DAY_MICROS}`, bronze: plan.bronze } : null;
}
/** One more period for a member whose money was taken elsewhere, as by a bill in the mailbox. Never earlier than what is paid already. */
export function duesPaidByLetter(ctx: Pick<Context, 'db' | 'timestamp'>, registry: ContentRegistry, identity: Context['sender']): void {
  const rules = farmersUnion(registry), record = rules === null ? undefined : unionRecord(rules, playerGuildRecords(ctx, identity));
  if (rules === null || record === undefined) return;
  const plan = planDues(rules, record, 1, effectiveGuildNowMicros(ctx));
  if (plan.ok) setPlayerGuildPaidUntil(ctx, identity, rules.guild, plan.paidUntilMicros);
}

/** Joins if need be and pays for so many periods, at somebody who belongs to the union. Everything or nothing: a refusal undoes the call. */
export function payDues(ctx: Reads, registry: ContentRegistry, npcId: bigint, periods: number): { readonly bronze: bigint; readonly joined: boolean } {
  const rules = farmersUnion(registry);
  if (rules === null) throw new SenderError('guild_not_found');
  if (!isUnionVendor(registry, rules, npcId)) throw new SenderError('guild_dues_elsewhere');
  const now = effectiveGuildNowMicros(ctx), record = unionRecord(rules, playerGuildRecords(ctx, ctx.sender)), plan = planDues(rules, record, periods, now);
  if (!plan.ok) throw new SenderError(plan.code);
  const joined = record?.state !== 'member' && record?.state !== 'finished';
  if (joined) joinPlayerGuild(ctx, registry, ctx.sender, rules.guild, true);
  const wallet = ctx.db.player_wallet.identity.find(ctx.sender);
  if (wallet === null) throw new SenderError('wallet_not_ready');
  if (wallet.balanceBronze < plan.bronze) throw new SenderError('insufficient_funds');
  if (plan.bronze > 0n) ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze - plan.bronze });
  setPlayerGuildPaidUntil(ctx, ctx.sender, rules.guild, plan.paidUntilMicros);
  return { bronze: plan.bronze, joined };
}

/** Goods brought to the union count for the standing of a member who has paid. */
export function countDelivery(ctx: Reads, registry: ContentRegistry, npcId: bigint, sold: readonly { readonly itemKind: string; readonly quantity: number }[]): void {
  const rules = farmersUnion(registry);
  if (rules === null || !isUnionVendor(registry, rules, npcId)) return;
  for (let duty = Math.min(10, unionDuties(registry, sold)); duty > 0; duty -= 1) changePlayerGuildStanding(ctx, registry, ctx.sender, rules.guild, rules.dutyStanding, { duty: true, throwOnRefusal: false });
}
