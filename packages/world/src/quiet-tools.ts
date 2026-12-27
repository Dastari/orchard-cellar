import { SenderError, table, t } from 'spacetimedb/server';
import {
  DART_TICKS, DARTS, DRAG_LOST_TILES, dragReach, FALL_TICKS, insideTown, isLearnedMove, isUndead, knowsLearnedMoves, LEARNED_REST_TICKS, positionCollides, QUIET_TOOLS, quietTicks, quietBalance, quietOutcome, quietReach, rankOf, runtimeHearthEncounterDefinition,
  runtimeHearthEnemyDefinition, statusBalance, TILE_SIZE_FIXED, townLawOf, trails, venomCenti,
  type CollisionMap, type ContentRegistry, type HearthEnemyProfile, type ToolTarget, type QuietTool, type Standing, type WatcherFacing,
} from '@orchard/sim';
import { clearDarts, creditDart } from './quiet-darts.js';
import { bladeFilling, finishCoating } from './blade-flasks.js';
import { giveEnemyStatus } from './combat-status.js';
import { alarmEnemy } from './enemy-watch.js';
import { ASLEEP, isWary, putToSleep, stepSleepers } from './sleep.js';
import { isAsleep, playerSubject, setSpellState } from './spell-state.js';
import { noteDeed } from './known-crimes.js';
import { guardIds } from './town-law.js';
import type { Watch } from './watching.js';
import { chunkAt } from './world-rules.js';
import type { WorldReducerContext as Context } from './index.js';

/** What the hands of a player do with one of the quiet tools, or with somebody who sleeps. Private: the pose is all that others see. */
export const quiet_work = table({ name: 'quiet_work' }, {
  identity: t.identity().primaryKey(), /** The tool, `drag`, or `dart` for one in the air. */ way: t.string(), /** The dart that goes in. */ item: t.string(), npcId: t.u64(), dueTick: t.u64(), x: t.i32(), y: t.i32(),
});
/** After a learned move: until when the next one has to wait. */
export const quiet_rest = table({ name: 'quiet_rest' }, { identity: t.identity().primaryKey(), untilTick: t.u64() });
type Identity = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
export interface QuietServices {
  readonly blade?: (ctx: Context, identity: Identity) => string | undefined;
  readonly registry: (ctx: Context) => ContentRegistry;
  /** Refuses whoever may not do anything now, or has both hands full. */ readonly requireReady: (ctx: Context, position: Position) => void;
  /** What the hand holds. */ readonly inHand: (ctx: Context) => string;
  readonly has: (ctx: Context, identity: Identity, itemKind: string) => boolean;
  readonly spend: (ctx: Context, identity: Identity, itemKind: string) => void;
  /** Whether this enemy may be fought from there, with nothing in the way. */ readonly mayFight: (ctx: Context, npc: Npc, identity: Identity, from: Standing) => boolean;
  /** Whether nothing stands between two places. */ readonly clear: (ctx: Context, spaceId: number, from: Standing, to: Standing) => boolean;
  readonly hurt: (ctx: Context, npc: Npc, identity: Identity, damageCenti: number, tick: bigint, from: Standing) => void;
  /** They fall for good, and only those right beside them hear it. */ readonly fell: (ctx: Context, npc: Npc, identity: Identity, tick: bigint) => void;
  readonly intelligence: (ctx: Context, identity: Identity, tick: bigint) => number;
  /** Whether an enemy may lie there: within the ground of its camp. */ readonly mayLie: (ctx: Context, npc: Npc, to: Standing, collision: CollisionMap) => boolean;
  /** A dart that those nearby can see fly. It does nothing by itself. */ readonly launch: (ctx: Context, from: Position, to: Standing, itemKind: string, tick: bigint, flightTicks: number) => void;
  readonly write: (ctx: Context, npc: Npc) => void;
}
export interface QuietTick { readonly tick: bigint; readonly players: readonly Position[]; readonly watch: Watch; readonly collision: (spaceId: number) => CollisionMap | undefined }

/** How fast a dart flies: seven tiles take less than half a second. */
const DART_TILES_PER_TICK = 1;
const tickOf = (ctx: Context): bigint => ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
export const dragsSomebody = (db: Context['db'], identity: Identity): boolean => db.quiet_work?.identity.find(identity)?.way === 'drag';

/** What somebody is to the quiet tools. Null: they have nothing to do with them, as every player and every ordinary person of a town. */
function quietTarget(ctx: Context, registry: ContentRegistry, npc: Npc, tick: bigint): { readonly what: ToolTarget; readonly authored?: HearthEnemyProfile } | null {
  if (npc.health === 0) return null;
  const asleep = isAsleep(ctx.db, npc.id, tick);
  if (guardIds(registry).has(npc.id)) {
    const called = ctx.db.town_guard.npcId.find(npc.id)?.target !== undefined;
    return { what: { nature: 'guard', might: 'common', calm: !called && npc.wanderDirection !== 'sleep' && npc.rider === undefined, asleep, wary: isWary(ctx, npc.id, tick) } };
  }
  const profile = ctx.db.outdoor_enemy_profile.npcId.find(npc.id), authored = profile === null ? null : runtimeHearthEnemyDefinition(registry, profile.enemyKind);
  if (profile === null || authored === null) return null;
  const rank = rankOf(authored), watchful = runtimeHearthEncounterDefinition(registry, profile.encounterId)?.activation === 'proximity';
  return { authored, what: {
    nature: isUndead(npc.kind) || (authored.resist?.poisoned ?? 0) >= 1_000 ? 'lifeless' : authored.outfit === undefined ? 'beast' : 'person',
    might: rank === 'boss' ? 'boss' : rank === 'elite' || profile.elite !== '' || authored.strong ? 'strong' : 'common',
    calm: watchful && ctx.db.enemy_alarm.npcId.find(npc.id) === null, asleep, wary: false,
  } };
}
const facingTo = (from: Standing, to: Standing): 'up' | 'down' | 'left' | 'right' =>
  Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? to.x < from.x ? 'left' : 'right' : to.y < from.y ? 'up' : 'down';
const pose = (ctx: Context, position: Position, kind: string, tick: bigint, facing = position.facing): void => {
  ctx.db.player_position.identity.update({ ...position, facing, actionKind: kind, actionStartedTick: tick, authorityTick: tick });
};

/** The tool in the hand is used on somebody. `item`: the dart that goes in, for the blowpipe. `knows`: only tests give their own answer. */
export function beginQuiet(ctx: Context, services: QuietServices, npcId: bigint, item: string, knows = knowsLearnedMoves): void {
  const registry = services.registry(ctx), tick = tickOf(ctx), position = ctx.db.player_position.identity.find(ctx.sender), npc = ctx.db.world_npc.id.find(npcId);
  if (position === null || npc === null || npc.spaceId !== position.spaceId) throw new SenderError('quiet_out_of_reach');
  services.requireReady(ctx, position);
  if (ctx.db.quiet_work.identity.find(ctx.sender) !== null) throw new SenderError('action_in_progress');
  const tool = QUIET_TOOLS[services.inHand(ctx)], dart = DARTS[item] ?? null, target = quietTarget(ctx, registry, npc, tick);
  if (tool === undefined) throw new SenderError('quiet_no_tool');
  const learned = isLearnedMove(tool, dart), rest = learned ? ctx.db.quiet_rest.identity.find(ctx.sender) : null;
  if (learned && !knows()) throw new SenderError('quiet_no_tool');
  if (rest !== null && tick < rest.untilTick) throw new SenderError('quiet_not_again_yet');
  if (tool === 'pipe' && (dart === null || !services.has(ctx, ctx.sender, item))) throw new SenderError('quiet_no_dart');
  if (target === null || quietOutcome(tool, dart, target.what) === null) throw new SenderError('quiet_no_use');
  if (!quietReach(tool, position, { x: npc.x, y: npc.y, facing: npc.facing as WatcherFacing }, quietBalance(registry).dartTiles, dart) || !reaches(ctx, services, npc, ctx.sender, position, target.authored)) throw new SenderError('quiet_out_of_reach');
  const takes = BigInt(quietTicks(tool, dart));
  // The move of the pipe is a second long. Who looks longer begins it later.
  pose(ctx, position, `quiet_${tool}`, tool === 'pipe' ? tick + takes - 20n : tick, facingTo(position, npc));
  if (takes === 0n) land(ctx, services, registry, tool, '', ctx.sender, position, npc, tick);
  else ctx.db.quiet_work.insert({ identity: ctx.sender, way: tool, item: tool === 'pipe' ? item : services.inHand(ctx), npcId, dueTick: tick + takes, x: position.x, y: position.y });
}
const reaches = (ctx: Context, services: QuietServices, npc: Npc, identity: Identity, from: Position, authored: HearthEnemyProfile | undefined): boolean =>
  authored === undefined ? services.clear(ctx, npc.spaceId, from, npc) : services.mayFight(ctx, npc, identity, from);

/** The dart hits, the blow falls, the cloth is over the mouth. */
function land(ctx: Context, services: QuietServices, registry: ContentRegistry, tool: QuietTool, item: string, identity: Identity, position: Position, npc: Npc, tick: bigint): void {
  const target = quietTarget(ctx, registry, npc, tick), outcome = target === null ? null : quietOutcome(tool, DARTS[item] ?? null, target.what), { authored } = target ?? {};
  if (target === null || outcome === null) return;
  const balance = quietBalance(registry), by = { from: position, owner: ctx.databaseIdentity, tick };
  if (outcome === 'sleeps') {
    const guard = target.what.nature === 'guard';
    putToSleep(ctx, registry, npc, tick, guard, changed => services.write(ctx, changed));
    // Only the impact can be witnessed. The guard and anyone who only finds them later cannot report it.
    if (guard) noteDeed(ctx, identity, 'struck_guard', tick, { except: npc.id });
    return;
  }
  if (authored === undefined) return;
  if (outcome === 'falls') {
    // The line does it at once. After the dart they stand for three seconds and cannot call out.
    if (tool === 'line') services.fell(ctx, npc, identity, tick);
    else {
      setSpellState(ctx.db, { subject: `npc:${npc.id}`, kind: 'stung', spaceId: npc.spaceId, amount: 0, since: tick, until: tick + BigInt(FALL_TICKS), owner: ctx.databaseIdentity });
      creditDart(ctx, `npc:${npc.id}|stung`, identity);
    }
    return;
  }
  if (outcome === 'hurt') { services.hurt(ctx, npc, identity, balance.dartCenti, tick, position); return; }
  if (outcome === 'poisoned' && giveEnemyStatus(ctx, registry, npc, authored, { kind: 'poisoned', ticks: DART_TICKS }, { ...by, blowCenti: venomCenti(balance, services.intelligence(ctx, identity, tick)) * 1_000 / Math.max(1, statusBalance(registry).poisoned) })) {
    creditDart(ctx, `npc:${npc.id}|poisoned`, identity);
  }
  if (outcome === 'slowed') giveEnemyStatus(ctx, registry, npc, authored, { kind: 'slowed', ticks: DART_TICKS,
    ...(item === 'dart_numbing' ? { amount: target.what.might === 'boss' ? 20 : 40 } : {}) }, { ...by, blowCenti: 0 });
  alarmEnemy(ctx, npc.id, position, tick);
}

/** Takes hold of somebody who sleeps. */
export function beginDrag(ctx: Context, services: QuietServices, npcId: bigint): void {
  const tick = tickOf(ctx), position = ctx.db.player_position.identity.find(ctx.sender), npc = ctx.db.world_npc.id.find(npcId);
  if (position === null || npc === null || npc.spaceId !== position.spaceId || !dragReach(position, npc)) throw new SenderError('quiet_out_of_reach');
  services.requireReady(ctx, position);
  if (!isAsleep(ctx.db, npcId, tick)) throw new SenderError('quiet_no_use');
  for (const work of ctx.db.quiet_work.iter()) if (work.identity.isEqual(ctx.sender) || work.way === 'drag' && work.npcId === npcId) throw new SenderError('action_in_progress');
  const sleep = ctx.db.spell_state.id.find(`npc:${npcId}|asleep`)!;
  ctx.db.quiet_work.insert({ identity: ctx.sender, way: 'drag', item: '', npcId, dueTick: sleep.until, x: position.x, y: position.y });
  setSpellState(ctx.db, { subject: playerSubject(ctx.sender), kind: 'dragging', spaceId: position.spaceId, amount: quietBalance(services.registry(ctx)).dragSlow, since: tick, until: sleep.until, owner: ctx.sender });
  pose(ctx, position, 'quiet_drag', tick);
}
/** Lets go of whatever it was. */
export function endQuiet(ctx: Context, identity: Identity): void {
  const work = ctx.db.quiet_work.identity.find(identity), position = ctx.db.player_position.identity.find(identity);
  // What has left the pipe cannot be taken back.
  if (work === null || work.way === 'dart') return;
  ctx.db.quiet_work.identity.delete(identity);
  ctx.db.spell_state.id.delete(`${playerSubject(identity)}|dragging`);
  if (position?.actionKind.startsWith('quiet_') === true) pose(ctx, position, 'none', tickOf(ctx));
}

/** One tick of everybody with a quiet tool in use, and of everybody who sleeps. */
export function stepQuietTools(ctx: Context, services: QuietServices, env: QuietTick): void {
  const registry = services.registry(ctx), { tick } = env, write = (npc: Npc): void => services.write(ctx, npc);
  clearDarts(ctx, tick);
  for (const work of [...ctx.db.quiet_work.iter()]) {
    const position = env.players.find(({ identity }) => identity.isEqual(work.identity)), npc = ctx.db.world_npc.id.find(work.npcId);
    if (work.way === 'coat') {
      if (!position || position.moving || position.actionKind !== 'quiet_coat' || position.x !== work.x || position.y !== work.y) {
        endQuiet(ctx, work.identity);
      } else if (tick >= work.dueTick) {
        ctx.db.quiet_work.identity.delete(work.identity);
        finishCoating(ctx, services, work.identity, work.item, tick);
      }
      continue;
    }
    if (work.way === 'dart') {
      if (tick < work.dueTick) continue;
      ctx.db.quiet_work.identity.delete(work.identity);
      if (position !== undefined && npc !== null && npc.spaceId === position.spaceId) land(ctx, services, registry, 'pipe', work.item, work.identity, position, npc, tick);
      continue;
    }
    if (position === undefined || npc === null || npc.health === 0 || npc.spaceId !== position.spaceId || position.actionKind !== `quiet_${work.way}`) { endQuiet(ctx, work.identity); continue; }
    if (work.way === 'drag') { drag(ctx, services, registry, env, position, npc); continue; }
    // Whoever takes a step gives it up, and keeps the dart or the cloth.
    if (position.moving || position.x !== work.x || position.y !== work.y) { endQuiet(ctx, work.identity); continue; }
    if (tick < work.dueTick) continue;
    ctx.db.quiet_work.identity.delete(work.identity);
    if (!services.has(ctx, work.identity, work.item)) continue;
    const tool = work.way as QuietTool, dart = DARTS[work.item] ?? null;
    if (isLearnedMove(tool, dart)) {
      const rest = { identity: work.identity, untilTick: tick + BigInt(LEARNED_REST_TICKS) };
      if (ctx.db.quiet_rest.identity.find(work.identity) === null) ctx.db.quiet_rest.insert(rest); else ctx.db.quiet_rest.identity.update(rest);
    }
    const authored = quietTarget(ctx, registry, npc, tick)?.authored;
    // They were close enough a moment ago; they may have walked on. A cloth that caught nobody is kept.
    const near = quietReach('pipe', position, { x: npc.x, y: npc.y, facing: 'down' }, tool === 'pipe' ? quietBalance(registry).dartTiles + 1 : 1.8) && reaches(ctx, services, npc, work.identity, position, authored);
    if (tool === 'pipe' || near) services.spend(ctx, work.identity, work.item);
    if (near && tool === 'pipe') {
      const flight = Math.max(1, Math.ceil(Math.hypot(npc.x - position.x, npc.y - position.y) / TILE_SIZE_FIXED / DART_TILES_PER_TICK));
      services.launch(ctx, position, npc, work.item, tick, flight);
      ctx.db.quiet_work.insert({ ...work, way: 'dart', dueTick: tick + BigInt(flight) });
    } else if (near) land(ctx, services, registry, tool, work.item, work.identity, position, npc, tick);
  }
  for (const row of [...ctx.db.spell_state.iter()]) if (row.kind === 'stung' && row.until <= tick) {
    const npc = ctx.db.world_npc.id.find(BigInt(row.subject.slice('npc:'.length)));
    ctx.db.spell_state.id.delete(row.id);
    const source = ctx.db.quiet_source.id.find(row.id);
    if (source !== null && npc !== null && npc.health > 0) services.fell(ctx, npc, source.owner, tick);
  }
  stepSleepers(ctx, registry, tick, env.watch, write);
}
function drag(ctx: Context, services: QuietServices, registry: ContentRegistry, env: QuietTick, position: Position, npc: Npc): void {
  if (npc.wanderDirection !== ASLEEP || !isAsleep(ctx.db, npc.id, env.tick)) { endQuiet(ctx, position.identity); return; }
  const to = trails(position, npc), ground = env.collision(npc.spaceId);
  if (to === null || ground === undefined) return;
  const law = townLawOf(registry), lies: Standing = { ...to, deck: position.deck };
  const free = guardIds(registry).has(npc.id) ? !positionCollides(lies, ground) && (npc.spaceId !== 0 || law !== null && insideTown(law, lies)) : services.mayLie(ctx, npc, lies, ground);
  if (free) services.write(ctx, { ...npc, x: to.x, y: to.y, deck: position.deck, chunkX: chunkAt(to.x), chunkY: chunkAt(to.y), facing: facingTo(npc, position), authorityTick: env.tick });
  else if (Math.hypot(position.x - npc.x, position.y - npc.y) > DRAG_LOST_TILES * TILE_SIZE_FIXED) endQuiet(ctx, position.identity);
}

/** Judge calm before contact. Only a valid hit on a living wild enemy can spend a use. */
export function coatedBlow(ctx: Context, services: QuietServices, registry: ContentRegistry, position: Position, weapon: string, npcId: bigint, tick: bigint): (() => void) | null {
  const coating = ctx.db.blade_coating.identity.find(ctx.sender);
  if (!coating || coating.weapon !== weapon) return null;
  const kind = bladeFilling(coating.item), npc = ctx.db.world_npc.id.find(npcId);
  if (!kind || !npc || npc.spaceId !== position.spaceId) return null;
  const law = townLawOf(registry);
  if (npc.spaceId === 0 && law && (insideTown(law, npc) || insideTown(law, position))) return null;
  const target = quietTarget(ctx, registry, npc, tick), authored = target?.authored;
  if (!target || !authored || target.what.nature === 'lifeless' || target.what.nature === 'guard') return null;
  const outcome = quietOutcome('pipe', kind, target.what);
  if (outcome === null) return null;
  return () => {
    if (coating.left <= 1) ctx.db.blade_coating.identity.delete(ctx.sender);
    else ctx.db.blade_coating.identity.update({ ...coating, left: coating.left - 1 });
    const current = ctx.db.world_npc.id.find(npcId);
    if (!current || current.health === 0) return;
    const by = { from: position, tick, owner: ctx.databaseIdentity, blowCenti: 0 };
    if (outcome === 'sleeps') putToSleep(ctx, registry, current, tick, false, (row) => services.write(ctx, row));
    else if (outcome === 'poisoned') {
      const amount = venomCenti(quietBalance(registry), services.intelligence(ctx, ctx.sender, tick));
      if (giveEnemyStatus(ctx, registry, current, authored, { kind: 'poisoned', ticks: DART_TICKS, amount }, by)) creditDart(ctx, `npc:${npcId}|poisoned`, ctx.sender);
    } else if (outcome === 'slowed') {
      giveEnemyStatus(ctx, registry, current, authored, { kind: 'slowed', ticks: DART_TICKS, amount: target.what.might === 'boss' ? 20 : 40 }, by);
    }
  };
}
