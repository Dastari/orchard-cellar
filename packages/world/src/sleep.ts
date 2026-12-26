import { AUTHORITY_HZ, looksAtTick, quietBalance, runtimeHearthEnemyDefinition, TILE_SIZE_FIXED, type ContentRegistry, type CreatureSenses } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { isAsleep, npcSubject, setSpellState, spellState } from './spell-state.js';
import type { Watch } from './watching.js';

/**
 * Somebody sleeps: an enemy of human shape or a guard of a town. The sleep stands in `spell_state`, and the activity of the row says it
 * to everybody who looks. It ends in time, at the first blow, when a friend finds the sleeper, or as soon as anything else moves them.
 */
export const ASLEEP = 'asleep';
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Write = (npc: Npc) => void;
const seconds = (count: number): bigint => BigInt(count * AUTHORITY_HZ);
/** So long somebody who woke by themselves looks round, and so long two of them do when one was found. */
export const LOOKS_ROUND = seconds(10), BOTH_LOOK_ROUND = seconds(60);
/** How far a friend notices somebody on the ground, at most. */
const FIND_TILES = 10;

/** THE place where somebody falls asleep. Whether they may is asked before (`quietOutcome`). A second time does not add up. */
export function putToSleep(ctx: Context, registry: ContentRegistry, npc: Npc, tick: bigint, guard: boolean, write: Write): void {
  const { sleepTicks, guardRestTicks } = quietBalance(registry), until = tick + BigInt(sleepTicks), row = { subject: npcSubject(npc.id), spaceId: npc.spaceId, owner: ctx.databaseIdentity, amount: 0, since: tick };
  setSpellState(ctx.db, { ...row, kind: 'asleep', until });
  if (guard) setSpellState(ctx.db, { ...row, kind: 'steady', until: tick + BigInt(guardRestTicks) });
  ctx.db.npc_doubt.npcId.delete(npc.id);
  write({ ...npc, moving: false, wanderDirection: ASLEEP, authorityTick: tick });
}
export const wondersAt = (ctx: Context, npcId: bigint, { x, y }: { readonly x: number; readonly y: number }, dueTick: bigint): void => {
  const row = { npcId, seen: false, dueTick, x, y };
  if (ctx.db.npc_doubt.npcId.find(npcId) === null) ctx.db.npc_doubt.insert(row); else ctx.db.npc_doubt.npcId.update(row);
};
/** They do not know who it was, but that something was. */
export function wake(ctx: Context, npc: Npc, tick: bigint, looks: bigint, write: Write): void {
  ctx.db.spell_state.id.delete(`${npcSubject(npc.id)}|asleep`);
  wondersAt(ctx, npc.id, npc, tick + looks);
  write({ ...npc, moving: false, wanderDirection: 'suspicious', authorityTick: tick });
}
export const isWary = (ctx: Context, npcId: bigint, tick: bigint): boolean => spellState(ctx.db, npcSubject(npcId), 'steady', tick) !== null;

/** One tick of everybody who sleeps. The friends of an enemy are those of its camp; guards look after each other in `town-law.ts`. */
export function stepSleepers(ctx: Context, registry: ContentRegistry, tick: bigint, watch: Watch, write: Write): void {
  for (const row of [...ctx.db.spell_state.iter()]) {
    if (row.kind !== 'asleep') continue;
    const npc = ctx.db.world_npc.id.find(BigInt(row.subject.slice('npc:'.length)));
    // Struck dead, sent home or born again.
    if (npc === null || npc.health === 0 || npc.wanderDirection !== ASLEEP) { ctx.db.spell_state.id.delete(row.id); continue; }
    if (row.until <= tick) { wake(ctx, npc, tick, LOOKS_ROUND, write); continue; }
    const profile = ctx.db.outdoor_enemy_profile.npcId.find(npc.id);
    if (profile === null) continue;
    for (const other of ctx.db.outdoor_enemy_profile.by_encounter.filter(profile.encounterId)) {
      if (other.npcId === npc.id || other.generation !== profile.generation || !looksAtTick(other.npcId, tick)) continue;
      const friend = ctx.db.world_npc.id.find(other.npcId), senses = runtimeHearthEnemyDefinition(registry, other.enemyKind)?.senses;
      if (friend === null || senses === undefined || friend.health === 0 || isAsleep(ctx.db, friend.id, tick) || ctx.db.enemy_alarm.npcId.find(friend.id) !== null) continue;
      if (Math.hypot(friend.x - npc.x, friend.y - npc.y) <= 1.6 * TILE_SIZE_FIXED && watch.finds(friend, senses, npc)) {
        wake(ctx, npc, tick, LOOKS_ROUND, write); wondersAt(ctx, friend.id, npc, tick + LOOKS_ROUND);
        break;
      }
      const doubt = ctx.db.npc_doubt.npcId.find(friend.id);
      // Whoever stares at somebody has no eyes for the ground.
      if (doubt?.seen !== true && finds(watch, friend, senses, npc)) wondersAt(ctx, friend.id, npc, tick + LOOKS_ROUND);
    }
  }
}
export const finds = (watch: Watch, friend: Npc, senses: CreatureSenses, lying: Npc, sureTiles = 0): boolean =>
  friend.spaceId === lying.spaceId && Math.hypot(friend.x - lying.x, friend.y - lying.y) <= FIND_TILES * TILE_SIZE_FIXED && watch.finds(friend, senses, lying, sureTiles);
