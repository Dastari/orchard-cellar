import type { FarmersUnionFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { GuildMembershipRecord } from './guilds.js';

/** The union of the farmers (wiki Roadmap/Guilds/Farmers' Union). Joining is open to all and costs dues in real time. While they
 * are paid, those who belong to the union sell seeds and produce for less, pay more for what grew on a farm, and show the
 * shelf that others do not see. Unpaid dues are no debt: the membership rests until somebody pays again. Everybody else
 * pays and gets what the content says, never less. Shop, world and window go by these functions. */
export const DUES_DAY_MICROS = 86_400_000_000n;

/** `paid`, `soon` when the dues run out within days, `late` in the days of grace, `rests` after them. */
export type UnionState = 'none' | 'paid' | 'soon' | 'late' | 'rests';
export type UnionMember = Pick<GuildMembershipRecord, 'guildId' | 'state' | 'rank' | 'paidUntilMicros'>;

export function farmersUnion(registry: Pick<ContentRegistry, 'balances'>): FarmersUnionFields | null {
  for (const row of registry.balances.values()) if (row.retired !== true && 'profile' in row && row.profile === 'farmers_union') return row.fields;
  return null;
}
export const unionRecord = <Row extends UnionMember>(rules: FarmersUnionFields, records: Iterable<Row>): Row | undefined =>
  [...records].find(({ guildId }) => guildId === rules.guild);
const belongs = (record: UnionMember | undefined): record is UnionMember => record?.state === 'member' || record?.state === 'finished';

export function unionState(rules: FarmersUnionFields, record: UnionMember | undefined, nowMicros: bigint): UnionState {
  if (!belongs(record)) return 'none';
  const left = (record.paidUntilMicros ?? 0n) - nowMicros;
  if (left > BigInt(rules.remindDays) * DUES_DAY_MICROS) return 'paid';
  if (left > 0n) return 'soon';
  return left > -BigInt(rules.graceDays) * DUES_DAY_MICROS ? 'late' : 'rests';
}
/** Whether somebody has what members have. The days of grace count. */
export const unionPays = (state: UnionState): boolean => state !== 'none' && state !== 'rests';
/** The rank by which shops of the union treat somebody: 0 for whoever is no member, or has not paid. */
export const paidRank = (rules: FarmersUnionFields | null, records: Iterable<UnionMember>, nowMicros: bigint): number => {
  const record = rules === null ? undefined : unionRecord(rules, records);
  return record !== undefined && unionPays(unionState(rules!, record, nowMicros)) ? Math.max(1, record.rank) : 0;
};
const byRank = (row: readonly number[], rank: number): number => row[Math.max(0, Math.min(row.length - 1, rank - 1))]!;

/** What one period costs somebody of this rank. */
export const unionDues = (rules: FarmersUnionFields, rank: number): number => byRank(rules.duesByRank, rank);
export type DuesPlan = { readonly ok: true; readonly bronze: bigint; readonly paidUntilMicros: bigint } | { readonly ok: false; readonly code: 'guild_dues_invalid' | 'guild_dues_too_far' };
/** Paying `periods` at once. Dues follow on those before, also in the days of grace; after a rest they begin anew, and nobody owes
 * anything. What is still paid when somebody leaves is there when they come back: then no new period is needed. */
export function planDues(rules: FarmersUnionFields, record: UnionMember | undefined, periods: number, nowMicros: bigint): DuesPlan {
  const until = record?.paidUntilMicros ?? 0n, back = !belongs(record) && until > nowMicros;
  if (!Number.isSafeInteger(periods) || periods < (back ? 0 : 1)) return { ok: false, code: 'guild_dues_invalid' };
  const period = BigInt(rules.duesDays) * DUES_DAY_MICROS;
  const from = until > nowMicros || unionPays(unionState(rules, record, nowMicros)) ? until : nowMicros;
  const paidUntilMicros = from + period * BigInt(periods);
  if (periods > 0 && paidUntilMicros - nowMicros > period * BigInt(rules.mostPeriods)) return { ok: false, code: 'guild_dues_too_far' };
  return { ok: true, bronze: BigInt(unionDues(rules, record?.rank ?? 1)) * BigInt(periods), paidUntilMicros };
}
/** How many periods somebody may pay now. */
export function periodsOpen(rules: FarmersUnionFields, record: UnionMember | undefined, nowMicros: bigint): number {
  let count = 0; while (count < rules.mostPeriods && planDues(rules, record, count + 1, nowMicros).ok) count += 1;
  return count;
}

/** The guilds whose own shelf somebody may see: the ones they belong to, and for the union only while its dues are paid. */
export function openShelves(registry: Pick<ContentRegistry, 'balances'>, records: Iterable<UnionMember>, nowMicros: bigint): readonly string[] {
  const rules = farmersUnion(registry);
  return [...records].filter((record) => belongs(record) && (record.guildId !== rules?.guild || unionPays(unionState(rules, record, nowMicros)))).map(({ guildId }) => guildId);
}

/** Those who belong to the union, by the id they have in the running world. */
export const isUnionVendor = (registry: Pick<ContentRegistry, 'npcs'>, rules: FarmersUnionFields, npcId: bigint): boolean =>
  rules.vendors.some((id) => registry.npcs.get(id)?.runtimeId === String(npcId));

type Priced = Pick<ContentRegistry, 'balances' | 'npcs' | 'items'>;
const tagged = (registry: Priced, itemKind: string, tags: readonly string[]): boolean =>
  registry.items.get(`item:${itemKind}`)?.tags.some((tag) => tags.includes(tag)) === true;
/** What a member pays a vendor of the union for one. Never less than one bronze. */
export function memberBuyPrice(registry: Priced, itemKind: string, npcId: bigint, rank: number, price: number): number {
  const rules = farmersUnion(registry);
  if (rules === null || rank < 1 || price <= 0 || !isUnionVendor(registry, rules, npcId) || !tagged(registry, itemKind, rules.discountTags)) return price;
  return Math.max(1, Math.round(price * (100 - rules.discountPercent) / 100));
}
/** What a vendor of the union pays a member for goods from a farm. The bonus is right for the whole line: where it is no full bronze
 * for one, some of them pay one bronze more. */
export function memberSale<Line extends { readonly itemKind: string; readonly quantity: number; readonly unitPriceBronze: number }>(
  registry: Priced, lines: readonly Line[], npcId: bigint | undefined, rank: number,
): readonly Line[] {
  const rules = farmersUnion(registry);
  if (rules === null || rank < 1 || npcId === undefined || !isUnionVendor(registry, rules, npcId)) return lines;
  return lines.flatMap((line) => {
    if (line.unitPriceBronze <= 0 || !tagged(registry, line.itemKind, rules.bonusTags)) return [line];
    const more = Math.floor(line.unitPriceBronze * line.quantity * byRank(rules.bonusByRank, rank) / 100), each = Math.floor(more / line.quantity), dearer = more - each * line.quantity;
    return [{ ...line, quantity: dearer, unitPriceBronze: line.unitPriceBronze + each + 1 }, { ...line, quantity: line.quantity - dearer, unitPriceBronze: line.unitPriceBronze + each }].filter(({ quantity }) => quantity > 0);
  });
}
export const unionBonus = (rules: FarmersUnionFields, rank: number): number => byRank(rules.bonusByRank, rank);

/** A sale that brings the union enough goods counts as so many duties, for the standing of a member. */
export function unionDuties(registry: Priced, sold: readonly { readonly itemKind: string; readonly quantity: number }[]): number {
  const rules = farmersUnion(registry);
  if (rules === null) return 0;
  return Math.floor(sold.reduce((sum, { itemKind, quantity }) => sum + (tagged(registry, itemKind, rules.bonusTags) ? quantity : 0), 0) / rules.dutyGoods);
}
