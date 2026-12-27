import { rememberLocal } from './place-standing.js';
import { table, t } from 'spacetimedb/server';
import {
  HOUSE_VISITS, visitingHosts, answerTo, areaIsOpen, AUTHORITY_HZ, closedAreasAt, hasPrivateAreas, isChild, mayBeThere, PLAYER_HITBOX_FOOT_OFFSET, stepTrespass, TOPSIDE_SPACE_ID, welcomeTo,
  type AreaGuest, type ContentRegistry, type PrivateAreaDefinition, type TownLawDefinition, type Trespass, type TrespassStage, type Welcome,
} from '@orchard/sim';
import { calendarAt } from '@orchard/sim/calendar-pace';
import { gameHour, second, type TownServices, type TownTick } from './town-law.js';
import { isPursued } from './private-answers.js';
import { forgetThreads, stepThread } from './door-threads.js';
import type { WorldReducerContext as Context } from './index.js';

/**
 * Who stands where they should not be, and what has been said to them. The rule is `private-areas.ts` of the simulation, its numbers are the block
 * `trespass` of the town law. Nothing here holds anybody: no door is shut and no step is refused.
 */
export const trespass = table({ name: 'trespass' }, {
  identity: t.identity().primaryKey(), area: t.string(), /** closing, unseen, asked, called, thrown, struck, left or away */ stage: t.string(), sinceTick: t.u64(), dueTick: t.u64(), asked: t.u8(),
  /** Who saw them last; 0 for nobody. */ seenBy: t.u64(),
});
/** Where somebody is welcome although it is closed. Kept, so that the boards at the doors tell each player the truth. */
export const area_welcome = table({ name: 'area_welcome' }, { identity: t.identity().primaryKey(), everywhere: t.bool(), newcomer: t.bool(), areas: t.array(t.string()), /** Closed to them whatever the hour. */ blocked: t.array(t.string()), /** Where others are attacked and they are only led out. */ gentle: t.array(t.string()) });
/** All that a player learns about it, and only about themselves. */
export const ownPrivateAreasRow = t.row('PrivateAreasView', {
  everywhere: t.bool(), newcomer: t.bool(), welcome: t.array(t.string()), blocked: t.array(t.string()), gentle: t.array(t.string()), area: t.string(), stage: t.string(), sinceTick: t.u64(), dueTick: t.u64(), seenBy: t.u64(), /** The area at whose door they have found a thread. */ thread: t.string(),
});

type Identity = Context['sender'];
type Position = TownTick['players'][number];
type Row = NonNullable<ReturnType<Context['db']['trespass']['identity']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
/** What the world lends to this file. */
export interface AreaServices {
  readonly offers?: (ctx: Context, identity: Identity, quest: string) => boolean;
  /** What there is to know about somebody: whether they are new, and what their quests want. */ readonly guest: (ctx: Context, identity: Identity) => AreaGuest;
  /** Whoever let them in has gone back to bed just now, so they get time to go. */ readonly justServed?: (ctx: Context, identity: Identity, area: string) => boolean;
}
export interface Trespasser { readonly one: Position; readonly area: PrivateAreaDefinition; /** Somebody who sees them now would speak. */ readonly unseen: boolean }

/** So often somebody is looked at who has done nothing, and so often it is worked out where they are welcome. */
const LOOK_TICKS = 5n, WELCOME_TICKS = 100n;
const keep = (ctx: Context, row: Row): void => { if (ctx.db.trespass.identity.find(row.identity) === null) ctx.db.trespass.insert(row); else ctx.db.trespass.identity.update(row); };
/** The middle of the feet: that is the point that is inside or outside. */
export const feetOf = ({ spaceId, x, y }: Pick<Position, 'spaceId' | 'x' | 'y'>) => ({ spaceId, x, y: y - PLAYER_HITBOX_FOOT_OFFSET - 1 });

const welcomeOf = (row: ReturnType<Context['db']['area_welcome']['identity']['find']>): Welcome => ({ everywhere: row?.everywhere ?? false, newcomer: row?.newcomer ?? false, areas: new Set(row?.areas), blocked: new Set(row?.blocked), gentle: new Set(row?.gentle) });
function welcomeNow(ctx: Context, services: AreaServices, registry: ContentRegistry, { identity, spaceId }: Position): Welcome {
  const guest = services.guest(ctx, identity);
  // A quest offer comes before the running quest that normally gives leave.
  const hosts = visitingHosts(registry, spaceId);
  let business = guest.business;
  if (hosts) {
    const talking = ctx.db.active_dialogue.identity.find(identity)?.npcId;
    for (const id of hosts) {
      const host = registry.npcs.get(id);
      if (host?.runtimeId === undefined) continue;
      const npc = BigInt(host.runtimeId);
      if (talking === npc || host.questGiver.some(quest => services.offers?.(ctx, identity, quest.slice('quest:'.length)))) business = new Set([...business, npc]);
    }
  }
  const welcome = welcomeTo(registry, ctx.db.town_sought.identity.find(identity)?.stage === 'sitting' ? { ...guest, everywhere: true }
    : business === guest.business ? guest : { ...guest, business });
  const before = ctx.db.area_welcome.identity.find(identity), sorted = (ids: ReadonlySet<string> | undefined): string[] => [...ids ?? []].sort(),
    row = { identity, everywhere: welcome.everywhere, newcomer: welcome.newcomer === true, areas: sorted(welcome.areas), blocked: sorted(welcome.blocked), gentle: sorted(welcome.gentle) };
  if (before === null) ctx.db.area_welcome.insert(row);
  else if (before.everywhere !== row.everywhere || before.newcomer !== row.newcomer || (['areas', 'blocked', 'gentle'] as const).some(list => before[list].join() !== row[list].join())) ctx.db.area_welcome.identity.update(row);
  return welcome;
}
const rowOf = (identity: Identity, now: Trespass, seenBy: bigint): Row => ({ identity, area: now.area, stage: now.stage, sinceTick: now.sinceTick, dueTick: now.dueTick, asked: now.asked, seenBy });
const factOf = (row: Row | null): Trespass | null => row === null ? null : { ...row, stage: row.stage as TrespassStage };
const looksFor = (ctx: Context, identity: Identity): boolean => { const stage = ctx.db.town_sought.identity.find(identity)?.stage; return stage !== undefined && stage !== 'sitting'; };
/** By the watch, or by the people of the place. */
const isSought = (ctx: Context, identity: Identity): boolean => looksFor(ctx, identity) || isPursued(ctx, identity);

/** One tick: who is inside, who has gone, whose time is over. It returns everybody who is where they should not be. */
export function tickPrivateAreas(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, closing: (one: Position, area: PrivateAreaDefinition) => void, callOff: (identity: Identity) => void, pulls: (one: Position, area: PrivateAreaDefinition) => void = () => undefined): readonly Trespasser[] {
  const registry = services.registry(ctx), { tick } = env, found: Trespasser[] = [];
  if (registry.privateAreas.size === 0) return found;
  // So many real seconds ago: the hour of that moment, however long a day is.
  const rule = law.trespass, grace = second(rule.closingSeconds), before = calendarAt(env.lead, tick > grace ? tick - grace : 0n), hour = gameHour(env.calendarTick), hourBefore = gameHour(before > 0n ? before : 0n), regions = hasPrivateAreas(registry, TOPSIDE_SPACE_ID) ? env.regions() : [], here = new Set<string>();
  for (const [index, one] of env.players.entries()) {
    here.add(one.identity.toHexString());
    let row = ctx.db.trespass.identity.find(one.identity);
    const turn = tick + BigInt(index), private_ = hasPrivateAreas(registry, one.spaceId);
    const kept = ctx.db.area_welcome.identity.find(one.identity);
    if (kept === null || turn % BigInt(AUTHORITY_HZ * 30) === 0n) rememberLocal(ctx, registry, one.identity);
    if ((turn % WELCOME_TICKS === 0n || kept === null) && (private_ || one.spaceId === TOPSIDE_SPACE_ID || visitingHosts(registry, one.spaceId) !== undefined)) welcomeNow(ctx, services.areas, registry, one);
    if (row === null ? !private_ || turn % LOOK_TICKS !== 0n : row.stage === 'left' && tick < row.dueTick && (!private_ || turn % LOOK_TICKS !== 0n)) continue;
    const before = welcomeOf(kept);
    const spot = { ...feetOf(one), deck: private_ && env.up(one) };
    const closedFor = (welcome: Welcome) => private_ ? closedAreasAt(registry, regions, spot, hour, welcome) : [];
    let closed = closedFor(welcomeOf(ctx.db.area_welcome.identity.find(one.identity)));
    // What was kept may be some seconds old. Before anybody becomes a trespasser it is worked out again.
    if (closed.length > 0 && (row === null || row.stage === 'left' || row.stage === 'away' || turn % LOOK_TICKS === 0n)) closed = closedFor(welcomeNow(ctx, services.areas, registry, one));
    const area = closed.find(({ id }) => id === row?.area) ?? closed[0] ?? null, welcome = welcomeOf(ctx.db.area_welcome.identity.find(one.identity));
    // A yellow line that turns red under somebody gives them time to go as well.
    if (row !== null && area !== null && row.stage !== 'closing' && row.stage !== 'struck' && row.stage !== 'left' && answerTo(area, welcome) === 'strike' && answerTo(area, before) !== 'strike') row = null;
    // A warning belongs to this household. Moving through adjoining rooms
    // of the same watch still counts as a single visit.
    if (area && row && row.area !== area.id && row.stage !== 'away'
      && (area.answer === 'throw_out' || registry.privateAreas.get(row.area as PrivateAreaDefinition['id'])?.answer === 'throw_out')) row = null;
    const spared = area !== null && (areaIsOpen(area, hourBefore) || services.areas.justServed?.(ctx, one.identity, area.id) === true || (kept !== null && (mayBeThere(area, hour, before) || (row === null && answerTo(area, welcome) !== answerTo(area, before)))));
    const next = stepTrespass(rule, factOf(row), { tick, rate: AUTHORITY_HZ, area: area?.id ?? null, spared, seen: false, sought: isSought(ctx, one.identity), answer: 'guard' });
    const pulled = private_ ? stepThread(ctx, registry, tick, one, spot, hour, welcome, spared || row?.stage === 'away') : null;
    if (pulled !== null) pulls(one, pulled);
    if (row?.stage === 'called' && next.row?.stage !== 'called' && area === null) callOff(one.identity);
    if (next.row === null) { if (row !== null) ctx.db.trespass.identity.delete(one.identity); continue; }
    if (row === null || row.stage !== next.row.stage || row.area !== next.row.area || row.dueTick !== next.row.dueTick) keep(ctx, rowOf(one.identity, next.row, next.row.stage === 'closing' ? 0n : row?.seenBy ?? 0n));
    if (area === null) continue;
    // Guests finishing a visit get quiet time to leave.
    if (next.says === 'closing' && !HOUSE_VISITS.has(area.id)) closing(one, area);
    // One word at a time: whoever has just been told to put something back, or is looked for already, is not asked to leave as well.
    const busy = looksFor(ctx, one.identity) || ctx.db.town_hand.identity.find(one.identity)?.stage === 'warned';
    found.push({ one, area, unseen: (next.row.stage === 'unseen' || (next.row.stage === 'asked' && tick >= next.row.dueTick)) && !busy });
  }
  forgetThreads(ctx, registry, env.players);
  // Whoever is gone, or in a scene, did not choose to stay.
  for (const row of [...ctx.db.trespass.iter()]) if (!here.has(row.identity.toHexString()) && row.stage !== 'left' && row.stage !== 'away') keep(ctx, { ...row, stage: 'away', dueTick: 0n, seenBy: 0n });
  return found;
}
/** Coming back into the game inside: time to go, whatever the hour. */
export function comesBackInside(ctx: Context, registry: ContentRegistry, identity: Identity): void {
  const position = ctx.db.player_position.identity.find(identity), row = ctx.db.trespass.identity.find(identity);
  if (position === null || (row !== null && row.stage !== 'left') || !hasPrivateAreas(registry, position.spaceId)) return;
  keep(ctx, { identity, area: row?.area ?? '', stage: 'away', sinceTick: 0n, dueTick: 0n, asked: row?.asked ?? 0, seenBy: 0n });
}
/** Whether this person cares. Guards always do. A child is no witness, not even at home. */
export const minds = (registry: ContentRegistry, area: PrivateAreaDefinition, npcId: bigint, guard: boolean): boolean => !isChild(registry, { id: npcId }) && (
  guard || area.minds === 'anybody' || (area.minds === 'own' && belongs(registry, area, npcId)));
export const belongs = (registry: ContentRegistry, area: PrivateAreaDefinition, npcId: bigint): boolean => area.belongs.some(npc => registry.npcs.get(npc)?.runtimeId === String(npcId));
/** Somebody who cares is sure of them. It returns what that person says. */
export function seenInside(ctx: Context, law: TownLawDefinition, tick: bigint, { one, area }: Trespasser, npc: Npc, guard = false): 'leave' | 'intruder' | 'throwOut' | 'strike' | null {
  const row = ctx.db.trespass.identity.find(one.identity), next = stepTrespass(law.trespass, factOf(row), { tick, rate: AUTHORITY_HZ, area: area.id, spared: false, seen: true, sought: isSought(ctx, one.identity), answer: guard ? 'guard' : answerTo(area, welcomeOf(ctx.db.area_welcome.identity.find(one.identity))) });
  if (next.row !== null && next.says !== undefined) keep(ctx, rowOf(one.identity, next.row, npc.id));
  return next.says === undefined || next.says === 'closing' ? null : next.says;
}
/** Called for being there, and still there. */
export const isLedOut = (ctx: Context, identity: Identity): boolean => ctx.db.trespass.identity.find(identity)?.stage === 'called';

export function ownPrivateAreasRows(ctx: Context) {
  const welcome = ctx.db.area_welcome.identity.find(ctx.sender), row = ctx.db.trespass.identity.find(ctx.sender), found = ctx.db.door_thread.identity.find(ctx.sender);
  if (welcome === null && row === null) return [];
  // What is remembered outside is no business of the player's sign.
  const leaving = row?.stage === 'closing' && HOUSE_VISITS.has(row.area);
  const areas = welcome?.areas ?? [];
  const inside = row === null || leaving || row.stage === 'left' || row.stage === 'away' ? null : row;
  return [{ everywhere: welcome?.everywhere ?? false, newcomer: welcome?.newcomer ?? false, welcome: leaving ? [...areas, row.area] : areas, blocked: welcome?.blocked ?? [], gentle: welcome?.gentle ?? [], area: inside?.area ?? '', stage: inside?.stage ?? '', sinceTick: inside?.sinceTick ?? 0n, dueTick: inside?.dueTick ?? 0n, seenBy: inside === null || inside.stage === 'unseen' ? 0n : inside.seenBy, thread: found?.seen === true ? found.area : '' }];
}
