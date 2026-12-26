import { table, t } from 'spacetimedb/server';
import {
  alarmedSenses, calmLook, DOUBT_TICKS, GIVE_UP_TICKS, hearsNoise, looksAtTick, noiseReach, quietBlowPermille, standsBehind, TILE_SIZE_FIXED,
  type CreatureSenses, type QuietBlow, type WatcherFacing,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import type { NoticeOf, Watch } from './watching.js';

/** An enemy that knows of somebody. No row means that it does not, so a camp nobody woke holds none. */
export const enemy_alarm = table({ name: 'enemy_alarm' }, {
  npcId: t.u64().primaryKey(),
  /** When it last saw or heard them, and where. */
  seenTick: t.u64(),
  x: t.i32(),
  y: t.i32(),
});

type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Place = { readonly x: number; readonly y: number };
/** `noticeOf`: one far above somebody spots them from further away, one far below looks the other way. */
export interface Watcher { readonly npc: Npc; readonly senses: CreatureSenses; readonly noticeOf?: NoticeOf;
  /** It calls its friends this far, whatever they hear. */
  readonly callTiles?: number }

export function alarmEnemy(ctx: Context, npcId: bigint, { x, y }: Place, tick: bigint): void {
  const row = { npcId, seenTick: tick, x: Math.round(x), y: Math.round(y) };
  ctx.db.npc_doubt.npcId.delete(npcId);
  if (ctx.db.enemy_alarm.npcId.find(npcId) === null) ctx.db.enemy_alarm.insert(row); else ctx.db.enemy_alarm.npcId.update(row);
}
/** Dead, sent home or born again: it knows nothing of anybody. */
export function forgetEverybody(ctx: Context, npcId: bigint): void {
  ctx.db.enemy_alarm.npcId.delete(npcId); ctx.db.npc_doubt.npcId.delete(npcId);
}
/** Those of a camp who hear a call from one of theirs, or a body fall. */
const within = (watchers: readonly Watcher[], from: Npc, noise: 'call' | 'quiet_blow'): readonly Watcher[] =>
  watchers.filter(({ npc, senses }) => npc.id !== from.id && npc.health > 0
    && hearsNoise(npc, senses, { x: from.x, y: from.y, reach: noiseReach(noise) }, () => false));

export type EnemyMood =
  | { readonly mood: 'calm' }
  | { readonly mood: 'doubt'; readonly place: Place; readonly stares: boolean }
  | { readonly mood: 'awake'; readonly place: Place; readonly target: Player | null };
export type CampMoods = ReadonlyMap<bigint, EnemyMood>;

/** One look of a whole camp. Whoever is sure of somebody calls out, and those who hear it are awake as well. */
export function watchCamp(ctx: Context, watch: Watch, watchers: readonly Watcher[], among: readonly Player[], tick: bigint,
  /** Somebody was found out who was not known before. */ noticed?: (player: Player) => void): CampMoods {
  for (const watcher of watchers) {
    const { npc, senses } = watcher;
    if (ctx.db.enemy_alarm.npcId.find(npc.id) !== null) continue;
    const found = watch.look(npc, senses, false, among, watcher.noticeOf);
    if (found.mood !== 'sure') continue;
    alarmEnemy(ctx, npc.id, found.towards, tick);
    noticed?.(found.towards);
    const called = watcher.callTiles === undefined ? [] : watchers.filter(other => other.npc.id !== npc.id && other.npc.health > 0 && !far(other.npc, npc, watcher.callTiles!));
    for (const other of new Set([...within(watchers, npc, 'call'), ...called])) if (ctx.db.enemy_alarm.npcId.find(other.npc.id) === null) alarmEnemy(ctx, other.npc.id, found.towards, tick);
  }
  return new Map(watchers.map(({ npc, senses, noticeOf }): readonly [bigint, EnemyMood] => {
    const alarm = ctx.db.enemy_alarm.npcId.find(npc.id);
    if (alarm === null) {
      const doubt = ctx.db.npc_doubt.npcId.find(npc.id);
      return [npc.id, doubt === null ? { mood: 'calm' } : { mood: 'doubt', place: doubt, stares: doubt.seen }];
    }
    // Once awake it overlooks nobody any more.
    const { seen, heard } = watch.notices(npc, alarmedSenses(senses), among, noticeOf === undefined ? undefined : player => Math.max(1000, noticeOf(player))), last = seen ?? heard;
    if (last === undefined && tick >= alarm.seenTick + BigInt(GIVE_UP_TICKS)) {
      forgetEverybody(ctx, npc.id);
      return [npc.id, { mood: 'calm' }];
    }
    if (last !== undefined && (last.x !== alarm.x || last.y !== alarm.y || looksAtTick(npc.id, tick))) alarmEnemy(ctx, npc.id, last, tick);
    return [npc.id, { mood: 'awake', place: last ?? alarm, target: seen ?? null }];
  }));
}

/** What an enemy does while it fights nobody. */
export type QuietStep =
  | { readonly walk: Place | 'home'; readonly activity: string; readonly pacePermille: number }
  | { readonly look: WatcherFacing; readonly activity: string };
const far = (a: Place, b: Place, tiles: number): boolean => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 > (tiles * TILE_SIZE_FIXED) ** 2;
const towards = (from: Place, to: Place): WatcherFacing => Math.abs(to.x - from.x) > Math.abs(to.y - from.y)
  ? to.x < from.x ? 'left' : 'right' : to.y < from.y ? 'up' : 'down';
/** The side of the camp it keeps: outwards, seen from the middle. Whoever stands in the middle looks south, at the viewer. */
export const campAhead = (home: Place, middle: Place): WatcherFacing => far(home, middle, .75) ? towards(middle, home) : 'down';
export function quietStep(npc: Pick<Npc, 'id' | 'x' | 'y' | 'homeX' | 'homeY'>, mood: EnemyMood, ahead: WatcherFacing, tick: bigint): QuietStep {
  if (mood.mood === 'awake') {
    if (far(npc, mood.place, .5)) return { walk: mood.place, activity: 'searching', pacePermille: 700 };
    return { look: (['up', 'right', 'down', 'left'] as const)[Number((tick / 30n + npc.id) % 4n)]!, activity: 'searching' };
  }
  if (mood.mood === 'doubt') {
    if (mood.stares || !far(npc, mood.place, 1.5)) return { look: towards(npc, mood.place), activity: 'suspicious' };
    return { walk: mood.place, activity: 'suspicious', pacePermille: 500 };
  }
  if (far(npc, { x: npc.homeX, y: npc.homeY }, .15)) return { walk: 'home', activity: 'strolling', pacePermille: 600 };
  const { facing, turning } = calmLook(npc.id, tick, ahead);
  return { look: facing, activity: turning ? 'turning' : 'watching' };
}

/** Whether an enemy stands at home and has nothing on its mind. */
export const atRest = (ctx: Context, npc: Npc): boolean => !npc.moving && !far(npc, { x: npc.homeX, y: npc.homeY }, .15)
  && ctx.db.npc_doubt.npcId.find(npc.id) === null && ctx.db.enemy_alarm.npcId.find(npc.id) === null;

/** What the first blow of this attacker is worth. The attacker is always a player and the target never one. */
export function firstBlow(ctx: Context, npc: Npc, attacker: Context['sender'], blow: Pick<QuietBlow, 'target' | 'by' | 'alarmed' | 'first'>): number {
  const player = ctx.db.player_position.identity.find(attacker);
  if (player === null || player.spaceId !== npc.spaceId) return 1_000;
  return quietBlowPermille({ ...blow, behind: standsBehind({ x: npc.x, y: npc.y, facing: npc.facing as WatcherFacing }, player), low: player.low, shroud: player.shroud });
}
/** What a camp makes of a blow. Only a quiet one that kills leaves the others where they are: they hear something fall. */
export function hearBlow(ctx: Context, struck: Npc, others: readonly Watcher[], from: Place, quiet: boolean, tick: bigint): void {
  if (struck.health > 0) alarmEnemy(ctx, struck.id, from, tick); else forgetEverybody(ctx, struck.id);
  if (quiet && struck.health === 0) {
    for (const { npc } of within(others, struck, 'quiet_blow')) if (ctx.db.enemy_alarm.npcId.find(npc.id) === null) {
      const row = { npcId: npc.id, seen: false, dueTick: tick + BigInt(DOUBT_TICKS), x: struck.x, y: struck.y };
      if (ctx.db.npc_doubt.npcId.find(npc.id) === null) ctx.db.npc_doubt.insert(row); else ctx.db.npc_doubt.npcId.update(row);
    }
    return;
  }
  for (const { npc } of within(others, struck, 'call')) alarmEnemy(ctx, npc.id, from, tick);
}
