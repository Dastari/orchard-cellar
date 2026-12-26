import { table, t } from 'spacetimedb/server';
import { insideTown, isChild, isNight, lureAnswer, townAnswer, TOPSIDE_SPACE_ID, type ContentRegistry, type LureTurn, type NoiseWhere, type TownLawDefinition } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { isPursuing } from './private-answers.js';
import type { Trespasser } from './private-areas.js';
import type { Site } from './resident-route.js';
import { apart, awakeNear, BESIDE_TILES, facingOf, gameHour, say, second, sleepersNear, type TownTick } from './town-law.js';

/**
 * What the people of a town do when they hear something: heads turn, sleepers sit up, and one guard comes and looks (wiki: Roadmap/Stealth and Thievery/Noise and Force).
 * A noise is never a crime, and nobody is blamed for one. In the street only the guards turn round, because everybody else there is on a way of their own.
 */
export const town_heard = table({ name: 'town_heard' }, {
  npcId: t.u64().primaryKey(), /** turn, come, look, quiet or woken */ stage: t.string(), /** When this stage is over. */ dueTick: t.u64(), spaceId: t.u16(), x: t.i32(), y: t.i32(),
});
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Heard = NonNullable<ReturnType<Context['db']['town_heard']['npcId']['find']>>;

/** Somebody who sleeps hears half as far. */
const ASLEEP_PERMILLE = 500;

function keep(ctx: Context, row: Heard): void {
  if (ctx.db.town_heard.npcId.find(row.npcId) === null) ctx.db.town_heard.insert(row); else ctx.db.town_heard.npcId.update(row);
}
export const isWoken = (ctx: Context, npcId: bigint): boolean => ctx.db.town_heard.npcId.find(npcId)?.stage === 'woken';

/** The new noises of this tick. `guards` are those on duty who look for nobody, the nearest to a place first; `reaches` says whether they can get there at all. */
export function hearTown(ctx: Context, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, inside: readonly Trespasser[], guardIds: ReadonlySet<bigint>, reaches: (spaceId: number) => boolean, nearest: (to: Site) => readonly Npc[]): void {
  const { tick, watch } = env, { noise: rule, senses } = law;
  for (const noise of watch.newNoises) {
    const topside = noise.spaceId === TOPSIDE_SPACE_ID;
    if (topside && !insideTown(law, noise)) continue;
    const where: NoiseWhere = inside.some(({ one }) => one.identity.isEqual(noise.maker)) || ctx.db.town_hand.identity.find(noise.maker) !== null ? 'shut' : topside && isNight(law, gameHour(env.calendarTick)) ? 'night' : 'open';
    // After the third pebble they look to where it came from.
    const thrown = noise.lure > 0, does = thrown ? lureAnswer(noise.lure as LureTurn) : townAnswer(where, noise.reach), { x, y } = noise.lure === 3 ? { x: noise.fromX, y: noise.fromY } : noise;
    const at = { spaceId: noise.spaceId, x, y }, place = { ...at, deck: false };
    const people = does.people === 'nothing' && does.guard !== 'come' ? [] : awakeNear(ctx, registry, at).filter(npc => !guardIds.has(npc.id) && watch.hears(npc, noise, senses.people.hearingPermille));
    if (!topside && does.people !== 'nothing') for (const npc of people) {
      if (isPursuing(ctx, npc.id) || ctx.db.npc_doubt.npcId.find(npc.id) !== null) continue;
      ctx.db.npc_doubt.insert({ npcId: npc.id, seen: false, dueTick: tick + second(does.people === 'wonder' ? WONDER_SECONDS : rule.turnSeconds), x, y });
      if (does.people === 'wonder' && !isChild(registry, npc)) say(ctx, law, npc, 'wonder', tick);
    }
    // Children sleep through everything.
    if (does.wakes) for (const npc of sleepersNear(ctx, registry, at)) if (!guardIds.has(npc.id) && !isChild(registry, npc) && watch.hears(npc, noise, ASLEEP_PERMILLE)) {
      keep(ctx, { npcId: npc.id, stage: 'woken', dueTick: tick + second(rule.wakeSeconds), ...at });
      if (ctx.db.npc_doubt.npcId.find(npc.id) === null) ctx.db.npc_doubt.insert({ npcId: npc.id, seen: false, dueTick: tick + second(rule.wakeSeconds), x, y });
      say(ctx, law, npc, 'wonder', tick);
      env.write({ ...npc, moving: false, facing: facingOf(npc, place), wanderDirection: 'watching', authorityTick: tick });
    }
    // While they look for somebody no noise draws a guard away.
    if (does.guard === 'nothing' || [...ctx.db.town_sought.iter()].some(({ stage }) => stage !== 'sitting')) continue;
    const guards = nearest(place), hear = guards.filter(npc => watch.hears(npc, noise, senses.guards.hearingPermille));
    // One of them comes, never both, and not again for every sound of the next minute.
    const busy = guards.some(({ id }) => { const heard = ctx.db.town_heard.npcId.find(id); return heard !== null && heard.stage !== 'turn'; });
    if (does.guard === 'come' && !busy && reaches(noise.spaceId) && (hear.length > 0 || (!thrown && people.some(npc => !isChild(registry, npc))))) {
      // A pebble is too small a thing to fetch a guard for: only one who hears it goes.
      const first = thrown ? hear[0] : guards[0];
      if (first !== undefined) keep(ctx, { npcId: first.id, stage: 'come', dueTick: tick + second(rule.walkSeconds), ...at });
    }
    for (const npc of hear) if (ctx.db.town_heard.npcId.find(npc.id) === null) keep(ctx, { npcId: npc.id, stage: 'turn', dueTick: tick + second(rule.turnSeconds), ...at });
  }
}
/** A thread in a door frame is pulled: the nearest guard on duty comes and looks there. Nobody else hears it, and it does not say who it was. */
export function ringThread(ctx: Context, law: TownLawDefinition, tick: bigint, at: { readonly spaceId: number; readonly x: number; readonly y: number }, nearest: (to: Site) => readonly Npc[]): void {
  if ([...ctx.db.town_sought.iter()].some(({ stage }) => stage !== 'sitting')) return;
  const guards = nearest({ ...at, deck: false }), first = guards[0];
  if (first === undefined || guards.some(({ id }) => { const stage = ctx.db.town_heard.npcId.find(id)?.stage; return stage === 'come' || stage === 'look'; })) return;
  keep(ctx, { npcId: first.id, stage: 'come', dueTick: tick + second(law.noise.threadSeconds), spaceId: at.spaceId, x: at.x, y: at.y });
}
/** So long somebody wonders who that was. */
export const WONDER_SECONDS = 6;

/** Those a noise has woken sit up until nothing is there any more. It returns them, for nobody else may move them now. */
export function stepWoken(ctx: Context, law: TownLawDefinition, env: TownTick): ReadonlySet<bigint> {
  const up = new Set<bigint>();
  for (const row of [...ctx.db.town_heard.iter()]) {
    if (row.stage !== 'woken') continue;
    const npc = ctx.db.world_npc.id.find(row.npcId);
    if (npc === null || npc.health <= 0) { ctx.db.town_heard.npcId.delete(row.npcId); continue; }
    // Whoever is after somebody belongs to that until it is over.
    if (isPursuing(ctx, npc.id)) continue;
    up.add(npc.id);
    if (env.tick < row.dueTick) continue;
    // Nobody lies down again while they have somebody before them.
    if ((ctx.db.npc_doubt.npcId.find(npc.id)?.dueTick ?? 0n) > env.tick || [...ctx.db.trespass.iter()].some(({ stage, seenBy }) => seenBy === npc.id && stage === 'asked')) { ctx.db.town_heard.npcId.update({ ...row, dueTick: env.tick + second(1) }); continue; }
    ctx.db.town_heard.npcId.delete(npc.id);
    env.write({ ...npc, moving: false, wanderDirection: 'sleep', authorityTick: env.tick });
  }
  return up;
}

const TURNS = ['down', 'left', 'up', 'right'] as const;
/** What a guard does about a noise in this tick. Null: nothing, so the round goes on. `walk` is one step there, or null if there is no way. */
export function attends(ctx: Context, law: TownLawDefinition, tick: bigint, npc: Npc, walk: (to: Site) => Npc | null, stuck: () => boolean, newWay: () => void): Npc | null {
  const row = ctx.db.town_heard.npcId.find(npc.id);
  if (row === null) return null;
  const over = tick >= row.dueTick, to: Site = { spaceId: row.spaceId, x: row.x, y: row.y }, standing = (facing = npc.facing): Npc => ({ ...npc, moving: false, facing, wanderDirection: 'watching' });
  if (row.stage === 'quiet' || row.stage === 'turn') {
    if (over) ctx.db.town_heard.npcId.delete(npc.id);
    return row.stage === 'quiet' || over ? null : standing(facingOf(npc, to));
  }
  if (row.stage === 'come') {
    const next = !over && !(npc.spaceId === to.spaceId && apart(npc, to) <= BESIDE_TILES) && !stuck() ? walk(to) : undefined;
    if (next !== undefined) return next ?? standing();
    newWay(); ctx.db.town_heard.npcId.update({ ...row, stage: 'look', dueTick: tick + second(law.noise.lookSeconds) });
    return standing();
  }
  if (!over) return standing(TURNS[Number((row.dueTick - tick) / second(1.5)) % 4]!);
  newWay(); ctx.db.town_heard.npcId.update({ ...row, stage: 'quiet', dueTick: tick + second(law.noise.againSeconds) });
  return null;
}
/** Somebody has to be found now: the noise is forgotten. */
export function forgetsNoise(ctx: Context, npcId: bigint): void {
  const stage = ctx.db.town_heard.npcId.find(npcId)?.stage;
  if (stage !== undefined && stage !== 'quiet') ctx.db.town_heard.npcId.delete(npcId);
}
