import { COMBAT_STATUS_KINDS, type CombatStatusKind } from '@orchard/sim';

/** The statuses of the player who looks, as the world keeps them. World and client reckon steps from the same rows. */
export interface OwnStatus { readonly kind: CombatStatusKind; readonly amount: number; readonly since: bigint; readonly until: bigint }
interface Row { readonly subject: string; readonly kind: string; readonly spaceId: number; readonly amount: number; readonly since: bigint; readonly until: bigint }

const isStatus = (kind: string): kind is CombatStatusKind => (COMBAT_STATUS_KINDS as readonly string[]).includes(kind);
export function ownStatuses(rows: Iterable<Row>, identityHex: string | null, spaceId: number, tick: bigint): readonly OwnStatus[] {
  if (identityHex === null) return [];
  const subject = `player:${identityHex}`, own: OwnStatus[] = [];
  for (const row of rows) if (row.subject === subject && row.spaceId === spaceId && row.until > tick && isStatus(row.kind)) own.push({ kind: row.kind, amount: row.amount, since: row.since, until: row.until });
  return own;
}
const NAMES: Readonly<Record<CombatStatusKind, string>> = { burning: 'Burning', poisoned: 'Poisoned', chilled: 'Chilled', slowed: 'Slowed', rooted: 'Rooted', afraid: 'Afraid' };
/** For the row of effects beside the vitals, before food and drink. */
export const statusEffects = (statuses: readonly OwnStatus[], tick: bigint): readonly { readonly effectKind: string; readonly name: string; readonly stacks: number; readonly harmful: true; readonly remainingTicks: number; readonly durationTicks: number }[] =>
  statuses.map(({ kind, since, until }) => ({ effectKind: `status_${kind}`, name: NAMES[kind], stacks: 1, harmful: true, remainingTicks: Number(until - tick), durationTicks: Math.max(1, Number(until - since)) }));
