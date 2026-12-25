import type { ContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS, farmersUnion, isUnionVendor, periodsOpen, planDues, unionBonus, unionRecord, unionState, type UnionMember } from '@orchard/sim/farmers-union';
import type { UiMerchantPanelModel } from './kit/components/merchant-panels.js';
import { uiPurseLabel } from './kit/components/purse.js';

/** What a player has with the guilds, as their own rows say it. */
export interface GuildStanding extends UnionMember { readonly standing: number }
export type UnionStep = { readonly kind: 'pay'; readonly periods: number } | { readonly kind: 'leave' };
/** Pressed at a person of the union: what one has there, what it costs, and paying it. */
export interface UnionPanelInput {
  readonly registry: ContentRegistry; readonly guilds: readonly GuildStanding[]; readonly npcId: bigint; readonly nowMicros: bigint; readonly balanceBronze: bigint;
  readonly step: UnionStep | null; readonly pending: boolean; readonly notice: string;
}
const days = (micros: bigint): string => { const count = Number((micros + DUES_DAY_MICROS - 1n) / DUES_DAY_MICROS); return count === 1 ? '1 day' : `${count} days`; };
const list = (words: readonly string[]): string => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

export function unionChoice(registry: ContentRegistry | undefined, npcId: bigint | undefined): string | null {
  const rules = registry === undefined ? null : farmersUnion(registry);
  return rules === null || npcId === undefined || !isUnionVendor(registry!, rules, npcId) ? null : registry!.guilds.get(rules.guild)?.displayName ?? null;
}

export function unionPanel({ registry, guilds, npcId, nowMicros, balanceBronze, step, pending, notice }: UnionPanelInput): UiMerchantPanelModel | null {
  const rules = farmersUnion(registry), guild = rules === null ? undefined : registry.guilds.get(rules.guild);
  if (rules === null || guild === undefined || !isUnionVendor(registry, rules, npcId)) return null;
  const record = unionRecord(rules, guilds), state = unionState(rules, record, nowMicros), left = (record?.paidUntilMicros ?? 0n) - nowMicros, base = { title: guild.displayName, notice, pending };
  if (step?.kind === 'leave') return { ...base, id: 'union:leave', lines: ['Leave the union?', 'Your rank and your standing are kept for you, and so are the days you have paid.', 'You can come back after one real day.'], rows: [], confirmLabel: 'Leave', canConfirm: !pending, backLabel: 'Back' };
  if (step?.kind === 'pay') {
    const plan = planDues(rules, record, step.periods, nowMicros);
    if (plan.ok) return { ...base, id: `union:pay:${step.periods}`, lines: [state === 'none' ? 'Join the union' : 'Pay your dues', `You pay: ${plan.bronze === 0n ? 'nothing now' : uiPurseLabel(plan.bronze)}`, `Good for: ${days(plan.paidUntilMicros - nowMicros)} from now`,
      ...(plan.bronze > balanceBronze ? ['Your purse does not hold that much.'] : [])], rows: [], confirmLabel: state === 'none' ? 'Join' : 'Pay', canConfirm: !pending && plan.bronze <= balanceBronze, backLabel: 'Back' };
  }
  const shelf = [...new Set([...registry.shops.values()].flatMap(({ offers }) => offers.flatMap(({ item, membersOf }) => membersOf === rules.guild ? [registry.items.get(item)?.displayName ?? ''] : [])))].filter(Boolean);
  const next = record === undefined || state === 'none' ? undefined : guild.ranks[record.rank];
  const lines = [
    { none: 'Farmers and shopkeepers who stand by each other. Everybody may join.', paid: `Your dues are paid for ${days(left)}.`, soon: `Your dues run out in ${days(left)}.`, late: 'Your dues are late. Nothing changes for a few days yet.', rests: 'Your membership rests. You owe nothing: pay again and go on.' }[state],
    ...(record === undefined || state === 'none' ? [] : [`Rank: ${guild.ranks[record.rank - 1]?.name ?? ''}. Standing: ${record.standing}`]),
    `Members pay ${rules.discountPercent}% less for seeds and produce at union shops, and get ${unionBonus(rules, record?.rank ?? 1)}% more there for what their farm gives${unionBonus(rules, 5) > unionBonus(rules, record?.rank ?? 1) ? `, up to ${unionBonus(rules, 5)}% by rank` : ''}.`,
    ...(shelf.length === 0 ? [] : [`Only for members: ${list(shelf)}.`]),
    ...(next === undefined ? [] : [`Next rank: ${next.name}, with farming level ${next.requiredLevel} and a standing of ${next.requiredStanding}. ${rules.dutyGoods} goods sold here at once give ${rules.dutyStanding} standing.`]),
  ];
  const most = periodsOpen(rules, record, nowMicros), back = state === 'none' && planDues(rules, record, 0, nowMicros).ok, counts = [...new Set([1, 2, rules.mostPeriods])].filter((periods) => periods <= most);
  const cost = (periods: number): string => { const plan = planDues(rules, record, periods, nowMicros); return plan.ok ? uiPurseLabel(plan.bronze) : ''; };
  return { ...base, id: `union:${state}`, lines, rows: [
    ...(back ? [{ id: 'pay:0', label: 'Join again', detail: `Paid for ${days(left)}` }] : []),
    ...counts.map((periods) => ({ id: `pay:${periods}`, label: `${state === 'none' ? 'Join' : 'Pay'} for ${rules.duesDays * periods} days`, detail: cost(periods) })),
    ...(state === 'none' ? [] : [{ id: 'leave', label: 'Leave the union', detail: 'Your rank is kept' }]),
  ], backLabel: 'Close' };
}
/** The step a row of the panel leads to. */
export const unionStep = (id: string): UnionStep | null => id === 'leave' ? { kind: 'leave' } : /^pay:\d+$/u.test(id) ? { kind: 'pay', periods: Number(id.slice(4)) } : null;
