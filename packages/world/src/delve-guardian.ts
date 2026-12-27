import {
  combatSegmentObstructed, delveTrick, dodgeInvulnerable, positionCollides, runtimeHearthEnemyDefinition, shotObstructed, TILE_SIZE_FIXED as T,
  type CollisionMap, type CombatPoint, type ContentRegistry, type HearthEnemyProfile,
} from '@orchard/sim';
import { givePlayerStatus } from './combat-status.js';
import { clearPatches, fightTakes, forgetFight, hasPatches, phaseOf, stepAbility, stepPatches, takeTurn, type FightGround } from './enemy-abilities.js';
import { delveAway, delveFall, delveState } from './delve-run.js';
import type { DelveServices, WorldReducerContext as Context } from './index.js';
import { inMist } from './spell-guards.js';
import { challengedBy, enemyHeld } from './spell-state.js';

/**
 * The guardians of the Delve, its elites and the keepers of its hoards play abilities (`enemy-abilities.ts`), so the ground
 * shows a blow before it lands. Those rules speak of a camp on the island; here a run lends them its enemies in that shape.
 * What a guardian can do stands in `enemy:delve_guardian_<ground>`, its Health and its damage come from the depth.
 */
type Run = NonNullable<ReturnType<Context['db']['rogue_run']['id']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Rogue = NonNullable<ReturnType<Context['db']['rogue_enemy_profile']['npcId']['find']>>;
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Camper = NonNullable<ReturnType<Context['db']['outdoor_enemy_profile']['npcId']['find']>>;

const fightId = (runId: bigint): string => `delve:${runId}`;
/** A creature of the run as a member of a camp. */
const camper = (rogue: Rogue): Camper => ({
  npcId: rogue.npcId, encounterId: fightId(rogue.runId), maximumHealth: rogue.maxHealth, damageCenti: rogue.damage * 100, nextAttackTick: rogue.nextAttackTick, role: 'base',
}) as unknown as Camper;
/** The tables the abilities ask for. Of a member only the moment of its next blow is ever written. What the rules of others
 * ask for besides (domes and mirrors of `spell-guards.ts`) comes from the world itself. */
export function lentTables(db: Context['db']): Context['db'] {
  const find = (npcId: bigint): Camper | null => { const row = db.rogue_enemy_profile.npcId.find(npcId); return row === null || row === undefined ? null : camper(row); };
  const lent = {
    enemy_fight: db.enemy_fight, enemy_patch: db.enemy_patch, enemy_attack: db.enemy_attack, world_npc: db.world_npc, player_position: db.player_position, spell_state: db.spell_state,
    outdoor_encounter: { id: { find: () => null } },
    outdoor_enemy_profile: {
      npcId: { find, update: (row: Camper) => { const own = db.rogue_enemy_profile.npcId.find(row.npcId); if (own) db.rogue_enemy_profile.npcId.update({ ...own, nextAttackTick: row.nextAttackTick }); return row; } },
      by_encounter: { filter: (id: string) => [...db.rogue_enemy_profile.by_run.filter(BigInt(id.slice('delve:'.length)))].map(camper) },
    },
  };
  return new Proxy(lent, { get: (own, name) => Reflect.get(name in own ? own : db, name) as unknown }) as unknown as Context['db'];
}

/** What an enemy of this run can do beyond its old way, or null. `only`: it no longer fights the old way. */
export interface DelveMoves { readonly authored: HearthEnemyProfile; readonly only: boolean }
export function delveMoves(registry: ContentRegistry, run: Run, rogue: Rogue, leader: boolean): DelveMoves | null {
  if (!leader) return null;
  if (run.roomKind === 'boss') {
    const authored = runtimeHearthEnemyDefinition(registry, `delve_guardian_${run.theme}`);
    return authored === null || authored.abilities === undefined && authored.phases === undefined ? null : { authored, only: true };
  }
  const trick = delveTrick(registry, run, rogue.wave);
  return trick === null ? null : { authored: { abilities: [trick.id], behavior: { engine: 'pursue', minimumAttackRangeTiles: 0, repositionTicks: 0 } } as unknown as HearthEnemyProfile, only: false };
}

interface Turn { readonly run: Run; readonly npc: Npc; readonly tick: bigint; readonly collision: CollisionMap }
const heightAt = (collision: CollisionMap, at: CombatPoint): number => collision.elevations?.[Math.floor(at.y / T) * collision.width + Math.floor(at.x / T)] ?? 0;

/** What a room of the Delve lends to a fight. Who falls is written down and goes home when the blow is over: with the last of
 * them the room and its enemies are gone, and nobody may still be striking then. */
function roomGround(ctx: Context, s: DelveServices, { run, npc, tick, collision }: Turn): { readonly ground: FightGround; readonly fallen: Player[] } {
  const elevation = heightAt(collision, npc), level = (at: CombatPoint) => !positionCollides(at, collision) && heightAt(collision, at) === elevation, fallen: Player[] = [];
  const down = (who: Player): boolean => fallen.some(({ identity }) => identity.isEqual(who.identity));
  const lent = { db: lentTables(ctx.db) } as Context, registry = s.contentRegistry(ctx);
  const players = [...ctx.db.rogue_run_member.by_run.filter(run.id)].filter(({ identity }) => !delveAway(ctx, identity)).flatMap(({ identity }) => {
    const at = ctx.db.player_position.identity.find(identity);
    return at === null || at === undefined || at.spaceId !== run.spaceId ? [] : [at];
  });
  const ground: FightGround = {
    ctx: lent, registry, tick, encounterId: fightId(run.id), elevation, players,
    mayWalk: (from, to) => level(to) && !combatSegmentObstructed(from, to, collision),
    mayStand: level,
    reaches: (from, to) => heightAt(collision, to) === elevation && !shotObstructed(from, to, collision),
    moveNpc: next => { s.updateWorldNpc(ctx, next); },
    strike: (victim, { from, damageCenti, blockable }) => {
      if (down(victim) || s.protectedInScene(ctx, victim.identity, tick)) return false;
      const defense = ctx.db.player_combat_state.identity.find(victim.identity);
      if (defense?.kind === 'dodge' && dodgeInvulnerable(defense.startedTick, tick)) return false;
      const stats = s.advancePlayerStats(ctx, victim.identity, tick);
      s.noteFight(ctx, victim.identity, tick);
      if (damageCenti === 0) return true;
      const hit = s.resolveDefendedPlayerHit(ctx, victim.identity, tick, from, damageCenti, blockable), healthCenti = Math.max(0, stats.healthCenti - hit.damageCenti);
      ctx.db.player_stats.identity.update({ ...stats, healthCenti, vigourCenti: hit.vigourCenti, healthRemainder: 0, regenTick: tick });
      if (healthCenti > 0) return hit.damageCenti > 0;
      fallen.push(victim);
      return false;
    },
    shove: (victim, from, tiles) => {
      const dx = victim.x - from.x, dy = victim.y - from.y, away = Math.hypot(dx, dy);
      if (away === 0) return;
      // A pull ends before the enemy, never behind it.
      const reach = tiles < 0 ? -Math.min(-tiles * T, Math.max(0, away - T)) : tiles * T;
      for (let part = 4; part > 0; part--) {
        const to = { x: Math.round(victim.x + dx / away * reach * part / 4), y: Math.round(victim.y + dy / away * reach * part / 4) };
        if (!level(to) || combatSegmentObstructed(victim, to, collision)) continue;
        s.teleportPlayer(ctx, victim, victim.spaceId, to.x, to.y);
        return;
      }
    },
    afflict: (victim, status, from, blowCenti) => { givePlayerStatus(ctx, registry, victim, status, { from, owner: victim.identity, tick, blowCenti }); },
    // Its hall fills up in waves; it calls nobody besides.
    callHelper: () => false,
  };
  return { ground, fallen };
}

/** One tick of an enemy with moves. `acts`: nothing more this tick; `waits`: it may walk; null: it fights the old way as well. */
export function stepDelveMoves(ctx: Context, s: DelveServices, rogue: Rogue, turn: Turn): 'acts' | 'waits' | null {
  const { run, npc, tick } = turn;
  if (run.phase !== 'combat' || delveState(ctx, run.id) === null) return null;
  const moves = delveMoves(s.contentRegistry(ctx), run, rogue, npc.id === s.rogueNpcId(run, rogue.wave, 0));
  if (moves === null) return null;
  const { ground, fallen } = roomGround(ctx, s, turn), begun = ctx.db.enemy_attack.npcId.find(npc.id);
  if (hasPatches(ctx, ground.encounterId)) stepPatches(ground);
  let does: 'acts' | 'waits' | null = moves.only ? 'waits' : null;
  if (begun !== null && begun !== undefined) {
    // An old attack of an elite goes on as it always did.
    if (begun.ability === '') does = null;
    else if (stepAbility(ground, npc, begun)) does = 'acts';
  }
  if (does !== 'acts' && (begun === null || begun === undefined || begun.ability !== '') && !enemyHeld(ctx.db, npc.id, tick)) {
    // Mist hides somebody from it, as from every enemy.
    const visible = ground.players.filter(player => !inMist(ctx.db, player, tick));
    const target = challengedBy(ctx.db, npc.id, visible, tick) ?? visible.sort((a, b) => (a.x - npc.x) ** 2 + (a.y - npc.y) ** 2 - ((b.x - npc.x) ** 2 + (b.y - npc.y) ** 2))[0], own = ctx.db.rogue_enemy_profile.npcId.find(rogue.npcId);
    if (target !== undefined && own && takeTurn(ground, ctx.db.world_npc.id.find(npc.id) ?? npc, camper(own), moves.authored, target) === 'acts') does = 'acts';
  }
  for (const { identity } of fallen) if (!delveFall(ctx, s, run, identity, npc.displayName)) { s.finishRogueRun(ctx, run, { by: npc.displayName }); return 'acts'; }
  return does;
}
/** How fast it walks in its phase, in permille. */
export function delvePace(ctx: Context, s: DelveServices, run: Run, rogue: Rogue): number {
  const moves = delveState(ctx, run.id) === null ? null : delveMoves(s.contentRegistry(ctx), run, rogue, rogue.npcId === s.rogueNpcId(run, rogue.wave, 0));
  return moves === null || !moves.only ? rogue.speedPermille : phaseOf(ctx, rogue.npcId, moves.authored)?.speedPermille ?? rogue.speedPermille;
}
/** What of a blow comes through to it: nothing while it rises to a new phase, more while it stands open. */
export function delveTakes(ctx: Context, s: DelveServices, run: Run, rogue: Rogue, damage: number, tick: bigint): number {
  if (delveState(ctx, run.id) === null) return damage;
  const moves = delveMoves(s.contentRegistry(ctx), run, rogue, rogue.npcId === s.rogueNpcId(run, rogue.wave, 0));
  return moves === null ? damage : fightTakes(ctx, rogue.npcId, damage, tick, false, phaseOf(ctx, rogue.npcId, moves.authored)?.takenPermille);
}
/** Whether it is in the middle of a move, and does not let itself be pushed. */
export const delveStands = (ctx: Context, npcId: bigint): boolean => (ctx.db.enemy_attack.npcId.find(npcId)?.ability ?? '') !== '';
/** It has fallen, or its room is left: its fight and the ground it burned are over. */
export function endDelveFight(ctx: Context, runId: bigint, npcId: bigint): void {
  if (!ctx.db.enemy_fight.npcId.find(npcId)) return;
  forgetFight(ctx, npcId);
  clearPatches(ctx, fightId(runId));
}
