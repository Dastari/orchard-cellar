import { rememberLocal } from './place-standing.js';
import { table, t } from 'spacetimedb/server';
import { openDeeds, remembered, townLawOf, type CrimeKind, type TownGood } from '@orchard/sim';
import type { TownServices } from './town-law.js';
import type { WorldReducerContext as Context } from './index.js';

/** What each place with guards knows that somebody did. What nobody saw is never written down here. */
export const known_crime = table({ name: 'known_crime', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] }, {
  id: t.u64().primaryKey().autoInc(), identity: t.identity(), /** The law of the place that knows it. */ place: t.string(), kind: t.string(), /** The thing, lock or private area, or nothing. */ what: t.string(),
  /** What was taken and is gone since. */ owedBronze: t.u32(), seenBy: t.u64(), /** Real time in microseconds. */ untilMicros: t.u64(), /** Shown the door for it, without a price. */ waived: t.bool(),
  /** Calendar tick plus one. Zero means that the old book has no date. */ when: t.u64().default(0n),
  /** Held aside until release, restored only on a breakout. */ serving: t.bool().default(false),
});
/** Something was done outside a tick, and nobody has been asked yet who saw it. */
export const town_deed = table({ name: 'town_deed' }, {
  id: t.u64().primaryKey().autoInc(), identity: t.identity(), kind: t.string(), what: t.string(), /** Who cannot tell: whoever was put to sleep by it. */ except: t.u64(), sinceTick: t.u64(),
});
type Identity = Context['sender'];
export type Deed = NonNullable<ReturnType<Context['db']['known_crime']['id']['find']>>;
const nowOf = (ctx: Context): bigint => ctx.timestamp.microsSinceUnixEpoch;

/** Everything that is remembered of somebody. What is too long ago goes on the way. */
export function deedsOf(ctx: Context, identity: Identity): readonly Deed[] {
  const all = [...ctx.db.known_crime.by_identity.filter(identity)], kept = remembered(all, nowOf(ctx));
  for (const old of all) if (!kept.includes(old)) ctx.db.known_crime.id.delete(old.id);
  return kept;
}
export const owedDeeds = (ctx: Context, identity: Identity): readonly Deed[] => openDeeds([...ctx.db.known_crime.by_identity.filter(identity)].filter(deed => !deed.serving), nowOf(ctx));

/**
 * Somebody saw it, so from now on it is known. `seenBy` is who saw it: 0 is nobody, and then nothing has happened.
 * It only writes it down. Guards who see somebody with an open list come over by themselves.
 */
export function knowCrime(ctx: Context, services: Pick<TownServices, 'registry' | 'calendarTick'>, identity: Identity, kind: CrimeKind, seenBy: bigint, what = ''): void {
  const law = townLawOf(services.registry(ctx));
  if (seenBy === 0n || law === null) return;
  const untilMicros = nowOf(ctx) + BigInt(law.crimes[kind].remembersMinutes) * 60_000_000n, known = deedsOf(ctx, identity);
  // To stay somewhere is one deed, however often they are told meanwhile.
  const stays = kind === 'would_not_leave' ? known.find(deed => deed.kind === kind && deed.what === what && !deed.waived) : undefined;
  if (stays !== undefined) ctx.db.known_crime.id.update({ ...stays, untilMicros });
  else {
    rememberLocal(ctx, services.registry(ctx), identity, { kind: 'crime', crime: kind, what });
    ctx.db.known_crime.insert({ id: 0n, identity, place: law.id, kind, what, owedBronze: 0, seenBy, untilMicros, waived: false, serving: false, when: services.calendarTick(ctx) + 1n });
  }
}
/**
 * They have done it, and the next steps of the town ask whether anybody saw it. It is for a blow or a dart, which comes from a call and not from a tick.
 * Whoever sees them in that half second calls the guard. If nobody does, nothing has happened.
 */
export function noteDeed(ctx: Context, identity: Identity, kind: CrimeKind, tick: bigint, { what = '', except = 0n }: { readonly what?: string; readonly except?: bigint } = {}): void {
  ctx.db.town_deed.insert({ id: 0n, identity, kind, what, except, sinceTick: tick });
}
/** A thing they are known to have is gone: its worth has to be made good. */
export function isGone(ctx: Context, identity: Identity, good: TownGood, worth: number): void {
  const deed = deedsOf(ctx, identity).filter(({ kind, what }) => what === good.id || (what === good.inside && !kind.startsWith('would'))).at(-1);
  if (deed !== undefined) ctx.db.known_crime.id.update({ ...deed, owedBronze: deed.owedBronze + worth });
}
export function waive(ctx: Context, deeds: readonly Deed[]): void { for (const deed of deeds) ctx.db.known_crime.id.update({ ...deed, waived: true }); }
export function forgetDeeds(ctx: Context, identity: Identity): void { for (const { id } of [...ctx.db.known_crime.by_identity.filter(identity)]) ctx.db.known_crime.id.delete(id); }

/** Set restitution against the money paid first. It is never charged a second time. */
export function beginSentence(ctx: Context, identity: Identity, paid: number): void {
  for (const deed of deedsOf(ctx, identity)) {
    if (deed.waived) { ctx.db.known_crime.id.delete(deed.id); continue; }
    const madeGood = Math.min(paid, deed.owedBronze);
    paid -= madeGood;
    ctx.db.known_crime.id.update({ ...deed, serving: true, owedBronze: deed.owedBronze - madeGood });
  }
}
export function endSentence(ctx: Context, identity: Identity, escaped: boolean): void {
  for (const deed of deedsOf(ctx, identity)) if (deed.serving) {
    if (escaped) ctx.db.known_crime.id.update({ ...deed, serving: false });
    else ctx.db.known_crime.id.delete(deed.id);
  }
}
