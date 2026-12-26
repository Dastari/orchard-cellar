import { Identity } from 'spacetimedb';
import {
  afterResistance, flightNumber, holdsFeet, rankOf, statusBalance, STATUS_LEAST_HEALTH_CENTI,
  type CombatPoint, type CombatStatusKind, type ContentRegistry, type HearthEnemyProfile, type Resistance, type StatusRow,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { npcSubject, playerSubject, setSpellState, spellState } from './spell-state.js';

/** Statuses of a fight. They stand in `spell_state` beside what spells leave, so there is one table and one word for each. */
type Who = Context['sender'];
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
const KINDS = ['burning', 'poisoned', 'chilled', 'slowed', 'rooted', 'afraid'] as const satisfies readonly CombatStatusKind[];

interface Status { readonly kind: CombatStatusKind; readonly ticks: number; readonly amount?: number }
interface Bringer { readonly from: CombatPoint; /** The whole blow it came with. */ readonly blowCenti: number; readonly owner: Who; readonly tick: bigint;
  /** What the player's clothes take off, in basis points. Absent: nothing. */ readonly resistBp?: (against: Resistance) => number }
const AGAINST: Partial<Readonly<Record<CombatStatusKind, Resistance>>> = { burning: 'heatResist', chilled: 'coldResist', poisoned: 'poisonResist' };
function amountOf(registry: ContentRegistry, kind: CombatStatusKind, at: CombatPoint, { from, blowCenti }: Bringer): number {
  const balance = statusBalance(registry);
  switch (kind) {
    case 'burning': case 'poisoned': return Math.round(blowCenti * balance[kind] / 1000);
    case 'chilled': case 'slowed': return balance[kind];
    case 'rooted': return 0;
    case 'afraid': return flightNumber(from, at);
  }
}
/** A second one of the same kind only lasts as long as the longer of the two. */
function put(ctx: Context, subject: string, spaceId: number, kind: CombatStatusKind, amount: number, ticks: number, { owner, tick }: Bringer): void {
  const before = spellState(ctx.db, subject, kind, tick), until = tick + BigInt(ticks);
  setSpellState(ctx.db, { subject, kind, spaceId, owner, since: before?.since ?? tick, amount: Math.max(amount, kind === 'afraid' ? 0 : before?.amount ?? 0), until: before !== null && before.until > until ? before.until : until });
}

/** THE place where a player gets a status. What gear, food and potions take off belongs into `eased`. */
export function givePlayerStatus(ctx: Context, registry: ContentRegistry, player: CombatPoint & { readonly identity: Who; readonly spaceId: number }, status: Status, by: Bringer): boolean {
  const subject = playerSubject(player.identity), { kind } = status;
  if (kind === 'poisoned' && spellState(ctx.db, subject, 'antidote', by.tick)) return false;
  const { ticks, amount } = eased(status, amountOf(registry, kind, player, by), by);
  if (ticks <= 0) return false;
  if (holdsFeet(kind)) {
    if (spellState(ctx.db, subject, 'steady', by.tick) !== null) return false;
    setSpellState(ctx.db, { subject, kind: 'steady', spaceId: player.spaceId, owner: by.owner, since: by.tick, amount: 0, until: by.tick + BigInt(ticks + statusBalance(registry).steady) });
  }
  put(ctx, subject, player.spaceId, kind, amount, ticks, by);
  return true;
}
/** Clothes against cold, heat and poison make such a status shorter and weaker by their share. They cannot take it away: 75 % is the most. */
function eased({ kind, ticks }: Status, amount: number, { resistBp }: Bringer): { readonly ticks: number; readonly amount: number } {
  const against = AGAINST[kind], share = against === undefined || resistBp === undefined ? 0 : resistBp(against);
  return share <= 0 ? { ticks, amount } : { ticks: afterResistance(ticks, share), amount: afterResistance(amount, share) };
}

/** THE place where an enemy gets one. Its row says how much it shrugs off; the great ones are never held. */
export function giveEnemyStatus(ctx: Context, registry: ContentRegistry, npc: Npc, authored: Pick<HearthEnemyProfile, 'resist' | 'rank' | 'strong' | 'behavior'>, status: Status, by: Bringer): boolean {
  const { kind } = status, ticks = Math.round(status.ticks * (1000 - (authored.resist?.[kind] ?? 0)) / 1000);
  if (ticks <= 0 || holdsFeet(kind) && rankOf(authored) === 'boss') return false;
  put(ctx, npcSubject(npc.id), npc.spaceId, kind, status.amount ?? amountOf(registry, kind, npc, by), ticks, by);
  return true;
}

/** The remedy belongs to the person helped. A second one cannot extend the guard while it is active. */
export function giveAntidote(ctx: Context, identity: Who, spaceId: number, tick: bigint): boolean {
  const subject = playerSubject(identity);
  const kinds = ['poisoned', 'slowed', 'asleep', 'burning'] as const;
  const guarded = spellState(ctx.db, subject, 'antidote', tick) !== null;
  let helped = false;
  for (const kind of kinds) {
    const id = `${subject}|${kind}`, row = ctx.db.spell_state.id.find(id);
    if (!row || row.until <= tick) continue;
    ctx.db.spell_state.id.delete(id);
    helped = true;
  }
  if (!guarded) setSpellState(ctx.db, { subject, kind: 'antidote', spaceId, owner: identity, since: tick, until: tick + 200n, amount: 0 });
  return helped || !guarded;
}

/** What somebody has now, in the place where it was given: whoever has gone elsewhere left it behind. */
export function statusesOf(db: Context['db'], player: { readonly identity: Who; readonly spaceId: number }, tick: bigint): readonly StatusRow[] {
  const subject = playerSubject(player.identity);
  return [...KINDS, 'dragging' as const].flatMap(kind => { const row = spellState(db, subject, kind, tick); return row === null || row.spaceId !== player.spaceId ? [] : [row]; });
}
export const isRooted = (db: Context['db'], player: { readonly identity: Who; readonly spaceId: number }, tick: bigint): boolean => {
  const row = spellState(db, playerSubject(player.identity), 'rooted', tick);
  return row !== null && row.spaceId === player.spaceId;
};
/** Knocked out and awake elsewhere: nothing of the fight clings to them. */
export function clearStatuses(db: Context['db'], identity: Who): void {
  for (const kind of [...KINDS, 'steady', 'dragging']) db.spell_state.id.delete(`${playerSubject(identity)}|${kind}`);
}

/** Awake again after a knockout: time to walk away, wherever that is. */
export function wakeUnseen(ctx: Context, registry: ContentRegistry, player: { readonly identity: Who; readonly spaceId: number }, tick: bigint): void {
  setSpellState(ctx.db, { subject: playerSubject(player.identity), kind: 'unseen', spaceId: player.spaceId, owner: player.identity, since: tick, amount: 0, until: tick + BigInt(statusBalance(registry).unseen) });
}
export const isUnseen = (db: Context['db'], identity: Who, tick: bigint): boolean => spellState(db, playerSubject(identity), 'unseen', tick) !== null;
/** Whoever strikes is seen. */
export const showThemself = (db: Context['db'], identity: Who): void => { db.spell_state.id.delete(`${playerSubject(identity)}|unseen`); };

export interface StatusServices {
  /** Takes Health from a player who may be hurt now, never below what is left to them at least; `still`: none came back by itself. */
  readonly hurtPlayer: (identity: Who, spaceId: number, damageCenti: number, leastCenti: number, still: boolean) => void;
  readonly hurtEnemy: (npcId: bigint, by: Who, damageCenti: number) => void;
}
/** Once a second: what burns or is poisoned. */
export function stepStatuses(ctx: Context, tick: bigint, services: StatusServices): void {
  if (tick % 20n !== 0n) return;
  for (const row of [...ctx.db.spell_state.iter()]) {
    if (row.kind !== 'burning' && row.kind !== 'poisoned' || row.until <= tick) continue;
    // Water puts a fire out.
    if (row.kind === 'burning' && ctx.db.spell_state.id.find(`${row.subject}|wet`) !== null) { ctx.db.spell_state.id.delete(row.id); continue; }
    if (row.subject.startsWith('npc:')) {
      const owner = row.kind === 'poisoned' && ctx.databaseIdentity?.isEqual(row.owner)
        ? ctx.db.quiet_source.id.find(row.id)?.owner : row.owner;
      if (owner !== undefined) services.hurtEnemy(BigInt(row.subject.slice(4)), owner, row.amount);
    }
    else if (row.subject.startsWith('player:')) services.hurtPlayer(Identity.fromString(row.subject.slice(7)), row.spaceId, row.amount, STATUS_LEAST_HEALTH_CENTI, row.kind === 'poisoned');
  }
}
