import { chance } from './chance.js';
import { table, t } from 'spacetimedb/server';
import {
  abilityAreas, abilityAreasAt, abilityBodyAt, abilityPlaces, blowSource, chooseAbility, commitAbility, fleeTarget, FLEE_TICKS, isHelper, MAX_COMMITTED_ATTACKERS, nextPhase, shapeHolds, shelteredBy, statelessRoll, travelPace, warningTicks,
  TILE_SIZE_FIXED as T, type AbilityCast, type AbilityStatus, type CombatAbilityContentDefinition, type CombatPoint, type ContentRegistry, type EnemyPhase, type HearthEnemyProfile,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { shotStopped } from './spell-guards.js';
import { npcSubject, spellState } from './spell-state.js';

/**
 * Plays the abilities of enemies (`combat_ability` rows, wiki: Systems/Enemy Abilities). An enemy that names none never
 * comes here. The shapes are those of `combat-ability.ts`, which the client draws as well.
 */

/** How an enemy stands in its fight. No row: it has not begun one. */
export const enemy_fight = table(
  { name: 'enemy_fight', public: true, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }, { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] }] },
  {
    npcId: t.u64().primaryKey(),
    phase: t.u8(), phaseSince: t.u64(),
    /** Until then a phase begins: it stands and cannot be hit. */
    cueUntil: t.u64(),
    /** Abilities that rest, and until when, at the same place in both lists. */
    resting: t.array(t.string()), restUntil: t.array(t.u64()),
    openUntil: t.u64(), openPermille: t.u16(),
    shieldCenti: t.u32(), shieldUntil: t.u64(),
    hiddenUntil: t.u64(), reflectUntil: t.u64(),
    hasteUntil: t.u64(), hastePermille: t.u16(), powerUntil: t.u64(), powerPermille: t.u16(),
    /** It has called helpers since this phase began. */
    called: t.bool(),
    /** Hurt and running to its friends. 0: it has not yet. */
    fleeUntil: t.u64(),
    /** The home of the enemy, so that the row does not change with every step. */
    spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
  },
);
/** Ground that stays dangerous for a while. */
export const enemy_patch = table(
  {
    name: 'enemy_patch', public: true, indexes: [
      { accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] },
      { accessor: 'by_encounter', algorithm: 'btree', columns: ['encounterId'] },
      { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] },
    ],
  },
  {
    /** `npc:tick:place` */
    id: t.string().primaryKey(), encounterId: t.string(), ability: t.string(),
    x: t.i32(), y: t.i32(), radius: t.u32(), elevation: t.i16(), damageCenti: t.u32(), since: t.u64(), until: t.u64(),
    spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
  },
);

type Db = Context['db'];
type Npc = NonNullable<ReturnType<Db['world_npc']['id']['find']>>;
type Player = NonNullable<ReturnType<Db['player_position']['identity']['find']>>;
type Profile = NonNullable<ReturnType<Db['outdoor_enemy_profile']['npcId']['find']>>;
type Attack = NonNullable<ReturnType<Db['enemy_attack']['npcId']['find']>>;
type Patch = NonNullable<ReturnType<Db['enemy_patch']['id']['find']>>;
export type EnemyFight = NonNullable<ReturnType<Db['enemy_fight']['npcId']['find']>>;
type Ability = CombatAbilityContentDefinition;

/** What the world lends to a fight: its ground, its players and its way to hurt them. */
export interface FightGround {
  readonly ctx: Context;
  readonly registry: ContentRegistry;
  readonly tick: bigint;
  readonly encounterId: string;
  readonly elevation: number;
  /** Those who may be hit now. */
  readonly players: readonly Player[];
  /** Whether a body may go from here to there: walls, cliffs, water, the edge of the camp, safe ground. */
  readonly mayWalk: (from: CombatPoint, to: CombatPoint) => boolean;
  /** Whether feet may stand there; a leap goes over what lies between. */
  readonly mayStand: (at: CombatPoint) => boolean;
  /** Whether a blow reaches from here to there. */
  readonly reaches: (from: CombatPoint, to: CombatPoint) => boolean;
  readonly moveNpc: (npc: Npc) => void;
  /** Hurts a player as every enemy does: dodge, shield, armour, ward, knockout. Answers whether it touched them.
   * `flies`: it came through the air; domes and mirrors have been asked before (`shotStopped`). */
  readonly strike: (victim: Player, blow: { readonly from: CombatPoint; readonly damageCenti: number; readonly blockable: boolean; readonly flies: boolean }) => boolean;
  /** Moves a player towards (`tiles` below 0) or away from a point, as far as the ground allows. */
  readonly shove: (victim: Player, from: CombatPoint, tiles: number) => void;
  /** Leaves a status on somebody a blow has touched; `blowCenti` is the whole blow, which burning and poison are a part of. */
  readonly afflict: (victim: Player, status: AbilityStatus, from: CombatPoint, blowCenti: number, npcId: bigint | null) => void;
  /** Sets a helper on the ground beside its master. False when there is no room. */
  readonly callHelper: (master: Npc, enemy: string, at: CombatPoint, target: Player) => boolean;
}

const slugOf = (ability: Ability): string => ability.id.slice('combat_ability:'.length);
export const abilityOf = (registry: ContentRegistry, slug: string): Ability | null => {
  const found = registry.combatAbilities.get(`combat_ability:${slug}`);
  return found === undefined || found.retired === true ? null : found;
};
const chunkOf = (value: number): number => Math.floor(value / (16 * T));

export function fightOf(ctx: Context, npc: Npc, tick: bigint): EnemyFight {
  return ctx.db.enemy_fight.npcId.find(npc.id) ?? ctx.db.enemy_fight.insert({
    npcId: npc.id, phase: 0, phaseSince: tick, cueUntil: 0n, resting: [], restUntil: [], openUntil: 0n, openPermille: 1000, shieldCenti: 0, shieldUntil: 0n,
    hiddenUntil: 0n, reflectUntil: 0n, hasteUntil: 0n, hastePermille: 1000, powerUntil: 0n, powerPermille: 1000, called: false, fleeUntil: 0n,
    spaceId: npc.spaceId, chunkX: chunkOf(npc.homeX), chunkY: chunkOf(npc.homeY),
  });
}
/** Dead, sent home or born again: nothing of its fight is left. */
export function forgetFight(ctx: Context, npcId: bigint): void { ctx.db.enemy_fight.npcId.delete(npcId); }
export function clearPatches(ctx: Context, encounterId: string): void {
  for (const patch of [...ctx.db.enemy_patch.by_encounter.filter(encounterId)]) ctx.db.enemy_patch.id.delete(patch.id);
}

/** What of a blow comes through to an enemy: nothing while it is hidden or changes, less behind a shield, more while it
 * stands open. Whole points of Health. */
export function fightTakes(ctx: Context, npcId: bigint, damage: number, tick: bigint, arrow: boolean, phasePermille = 1000): number {
  const fight = ctx.db.enemy_fight.npcId.find(npcId);
  if (fight === null || damage <= 0) return damage;
  if (tick < fight.cueUntil || tick < fight.hiddenUntil || arrow && tick < fight.reflectUntil) return 0;
  const whole = Math.ceil(damage * (tick < fight.openUntil ? fight.openPermille : phasePermille) / 1000);
  if (tick >= fight.shieldUntil || fight.shieldCenti === 0) return whole;
  const held = Math.min(fight.shieldCenti, whole * 100);
  ctx.db.enemy_fight.npcId.update({ ...fight, shieldCenti: fight.shieldCenti - held });
  return whole - Math.floor(held / 100);
}
/** An elite plays one ability more. One of the old kind keeps its own way to fight beside it. */
export const withElite = (authored: HearthEnemyProfile, elite: string): HearthEnemyProfile =>
  elite === '' ? authored : { ...authored, abilities: [...authored.abilities ?? [], `combat_ability:${elite}` as const] };
/** How fast it walks now, in permille of its speed. */
export const fightPace = (ctx: Context, npcId: bigint, tick: bigint): number => {
  const fight = ctx.db.enemy_fight.npcId.find(npcId);
  return fight !== null && tick < fight.hasteUntil ? fight.hastePermille : 1000;
};
export const phaseOf = (ctx: Context, npcId: bigint, authored: HearthEnemyProfile): EnemyPhase | undefined =>
  authored.phases?.[ctx.db.enemy_fight.npcId.find(npcId)?.phase ?? 0];
/** The way it walks in its phase: a boss may come at you first and keep away later. */
export function movementProfile(authored: HearthEnemyProfile, phase: EnemyPhase | undefined): HearthEnemyProfile {
  if (phase?.movement === undefined) return authored;
  const { retreatBelowTiles, holdWithinTiles, orbitWithinTiles, ...behavior } = authored.behavior;
  switch (phase.movement) {
    case 'pursue': case 'hold': return { ...authored, behavior: { ...behavior, engine: 'pursue' } };
    case 'circle': return { ...authored, behavior: { ...behavior, engine: 'orbit', retreatBelowTiles: retreatBelowTiles ?? 2.4, orbitWithinTiles: orbitWithinTiles ?? 3.5 } };
    case 'keep_away': return { ...authored, behavior: { ...behavior, engine: 'kite', retreatBelowTiles: retreatBelowTiles ?? 3, holdWithinTiles: holdWithinTiles ?? 6 } };
  }
}

const helpersOf = (ctx: Context, encounterId: string): number => [...ctx.db.outdoor_enemy_profile.by_encounter.filter(encounterId)]
  .filter(profile => isHelper(profile) && (ctx.db.world_npc.id.find(profile.npcId)?.health ?? 0) > 0).length;
const tilesBetween = (a: CombatPoint, b: CombatPoint): number => Math.hypot(a.x - b.x, a.y - b.y) / T;
/** Friends of the same camp that still stand, itself among them. */
function friendsWithin(ground: FightGround, npc: Npc, tiles: number): readonly { readonly npc: Npc; readonly profile: Profile }[] {
  return [...ground.ctx.db.outdoor_enemy_profile.by_encounter.filter(ground.encounterId)].flatMap(profile => {
    const friend = ground.ctx.db.world_npc.id.find(profile.npcId);
    return friend === null || friend.health === 0 || tilesBetween(friend, npc) > tiles ? [] : [{ npc: friend, profile }];
  });
}

/**
 * The turn of an enemy that names abilities. `acts`: it began something, or a phase, and does no more this tick; `waits`:
 * it may walk.
 */
export function takeTurn(ground: FightGround, npc: Npc, profile: Profile, authored: HearthEnemyProfile, target: Player): 'acts' | 'waits' {
  const { ctx, registry, tick } = ground;
  const begins = authored.phases?.[0]?.enterClip !== undefined && ctx.db.enemy_fight.npcId.find(npc.id) === null;
  let fight = fightOf(ctx, npc, tick);
  // One that lay still until now gets up first, and cannot be hit while it does.
  if (begins) {
    ctx.db.enemy_fight.npcId.update(fight = { ...fight, cueUntil: tick + BigInt(authored.phases![0]!.cueTicks ?? 20) });
    ground.moveNpc({ ...npc, moving: false, wanderDirection: 'phase_1', authorityTick: tick });
  }
  if (tick < fight.cueUntil || tick < fight.openUntil) return 'acts';
  if (tick < profile.nextAttackTick) return 'waits';
  const healthPermille = Math.ceil(npc.health * 1000 / profile.maximumHealth), adds = helpersOf(ctx, ground.encounterId);
  const phases = authored.phases, next = phases === undefined ? 0 : nextPhase(phases, fight.phase, { healthPermille, ticksInPhase: Number(tick - fight.phaseSince), adds, calledAdds: fight.called });
  if (phases !== undefined && next !== fight.phase) {
    const phase = phases[next]!, cueUntil = tick + BigInt(phase.cueTicks ?? 20);
    ctx.db.enemy_fight.npcId.update({ ...fight, phase: next, phaseSince: tick, cueUntil, called: false, resting: [], restUntil: [] });
    ctx.db.outdoor_enemy_profile.npcId.update({ ...profile, nextAttackTick: cueUntil });
    ground.moveNpc({ ...npc, moving: false, wanderDirection: `phase_${next + 1}`, authorityTick: tick });
    return 'acts';
  }
  const phase = phases?.[fight.phase], known = (id: string): Ability[] => { const found = abilityOf(registry, id.slice('combat_ability:'.length)); return found === null ? [] : [found]; };
  const rested = (ability: Ability): boolean => (fight.restUntil[fight.resting.indexOf(slugOf(ability))] ?? 0n) <= tick;
  const crowded = [...ctx.db.enemy_attack.by_target.filter(target.identity)].length >= MAX_COMMITTED_ATTACKERS;
  const possible = (ability: Ability): boolean => rested(ability) && !(crowded && ability.form !== 'self') && mayBegin(ground, npc, target, ability);
  const opening = phase?.opens === undefined || fight.resting.length > 0 ? [] : known(phase.opens);
  const situation = {
    awayTiles: tilesBetween(npc, target), healthPermille, adds,
    playersWithin: (tiles: number) => ground.players.filter(player => tilesBetween(npc, player) <= tiles).length,
    friendHealthWithin: (tiles: number) => Math.min(1000, ...friendsWithin(ground, npc, tiles).filter(friend => friend.npc.id !== npc.id)
      .map(friend => Math.ceil(friend.npc.health * 1000 / friend.profile.maximumHealth))),
  };
  const picked = opening.find(ability => mayBegin(ground, npc, target, ability))
    ?? chooseAbility((phase?.abilities ?? authored.abilities ?? []).flatMap(known).filter(possible), situation, below => statelessRoll(chance(ctx.db, ['enemy_ability', npc.id, tick]), below));
  if (picked === null) return 'waits';
  // The rows are timed for a pace of a thousand. Whoever walks more slowly is warned for longer, so that the way out of it stays as easy.
  const chosen: Ability = { ...picked, windUpTicks: warningTicks(travelPace(registry), picked.windUpTicks) };
  const cast = commitAbility(chosen, tick, tick, npc, target), slug = slugOf(chosen);
  const keep = fight.resting.map((id, index) => [id, fight.restUntil[index]!] as const).filter(([id, until]) => id !== slug && until > tick);
  fight = { ...fight, resting: [...keep.map(([id]) => id), slug], restUntil: [...keep.map(([, until]) => until), tick + BigInt(chosen.cooldownTicks)] };
  if (chosen.hidden === true) fight = { ...fight, hiddenUntil: tick + BigInt(chosen.windUpTicks + chosen.activeTicks) };
  ctx.db.enemy_fight.npcId.update(fight);
  const power = tick < fight.powerUntil ? fight.powerPermille : 1000;
  ctx.db.enemy_attack.insert({
    ...cast, npcId: npc.id, targetIdentity: target.identity, pattern: 'ability', ability: slug, lastProcessedTick: tick, elevation: ground.elevation,
    damageCenti: Math.round(profile.damageCenti * power / 1000), hitIdentities: [], spaceId: npc.spaceId, chunkX: npc.chunkX, chunkY: npc.chunkY,
  });
  ctx.db.outdoor_enemy_profile.npcId.update({ ...profile, nextAttackTick: tick + BigInt(chosen.windUpTicks + chosen.activeTicks + chosen.recoveryTicks + authored.behavior.repositionTicks) });
  ground.moveNpc({ ...npc, facing: Math.abs(target.x - npc.x) > Math.abs(target.y - npc.y) ? target.x < npc.x ? 'left' : 'right' : target.y < npc.y ? 'up' : 'down',
    moving: false, wanderDirection: 'tell', authorityTick: tick });
  // Without a wind-up it is done at once: the cast is first stepped a tick later.
  if (chosen.windUpTicks === 0) forItself(ground, ctx.db.world_npc.id.find(npc.id)!, chosen, ctx.db.enemy_attack.npcId.find(npc.id)!);
  return 'acts';
}
/** Whether the ground lets it: a leap needs a place to land, a blow a clear way, what is thrown flies over all. */
function mayBegin(ground: FightGround, npc: Npc, target: Player, ability: Ability): boolean {
  if (ability.form === 'self' || ability.aim === 'self') return true;
  if (ability.form === 'lob' || ability.form === 'patch') return true;
  const cast = commitAbility(ability, ground.tick, ground.tick, npc, target);
  return ability.form === 'leap' ? ground.mayStand({ x: cast.targetX, y: cast.targetY }) : ground.reaches(npc, target);
}

/** Where an enemy walks that wants only away, or null: hurt and running to its friends once in a fight, or afraid of whoever
 * frightened it. */
export function flight(ctx: Context, npc: Npc, profile: Profile, authored: HearthEnemyProfile, friends: readonly Npc[], tick: bigint): CombatPoint | null {
  const fear = spellState(ctx.db, npcSubject(npc.id), 'afraid', tick);
  if (fear !== null) {
    const [dx, dy] = DIRECTION_VECTORS_OF[fear.amount % 8]!;
    return { x: npc.x + dx * T, y: npc.y + dy * T };
  }
  const below = authored.group?.fleeBelowPermille;
  if (below === undefined || npc.health * 1000 >= below * profile.maximumHealth) return null;
  let fight = fightOf(ctx, npc, tick);
  if (fight.fleeUntil === 0n) ctx.db.enemy_fight.npcId.update(fight = { ...fight, fleeUntil: tick + BigInt(FLEE_TICKS) });
  return tick >= fight.fleeUntil ? null : fleeTarget(npc, friends.filter(friend => friend.id !== npc.id && friend.health > 0));
}
/** Clockwise from the north, as `flightNumber` counts. */
const DIRECTION_VECTORS_OF = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;

/** One tick of what it began. False when it is over and the enemy may do something else. */
export function stepAbility(ground: FightGround, npc: Npc, attack: Attack): boolean {
  const { ctx, tick } = ground, ability = abilityOf(ground.registry, attack.ability), cast: AbilityCast = attack;
  const elapsed = Number(tick - attack.startedTick), blow = attack.tellTicks, rest = blow + attack.activeTicks;
  // What stands open afterwards does so even without a rest of its own.
  const over = rest + Math.max(attack.recoveryTicks, ability?.opening?.when === 'always' ? 1 : 0);
  if (ability === null || npc.health === 0 || attack.spaceId !== npc.spaceId || tick > attack.lastProcessedTick + 1n || elapsed >= over) {
    ctx.db.enemy_attack.npcId.delete(npc.id);
    return false;
  }
  let row: Attack = { ...attack, lastProcessedTick: tick }, at: CombatPoint = npc;
  if (elapsed >= blow && elapsed < rest) {
    const body = abilityBodyAt(ability, cast, tick);
    if (body !== null) {
      const free = ability.form === 'leap' ? elapsed < rest - 1 || ground.mayStand(body)
        : ground.mayWalk(npc, body) && !sheltersOf(ground).some(thing => inside(thing, body) && !inside(thing, npc));
      if (free) at = body;
      // It ran into something: it stops there, and may be open for it.
      else { rests(ground, npc, ability, row, true); return true; }
    }
    if (elapsed === blow) { forItself(ground, npc, ability, row); npc = ctx.db.world_npc.id.find(npc.id) ?? npc; }
    row = blowLands(ground, npc, ability, row, cast);
  }
  if (elapsed === rest && ability.opening?.when === 'always') { rests(ground, npc, ability, row, false); return true; }
  ctx.db.enemy_attack.npcId.update(row);
  const open = tick < (ctx.db.enemy_fight.npcId.find(npc.id)?.openUntil ?? 0n);
  const activity = open ? 'stagger' : elapsed < blow ? 'tell' : elapsed < rest ? 'attack' : 'recovery', moving = at.x !== npc.x || at.y !== npc.y;
  if (moving || npc.moving || npc.wanderDirection !== activity) ground.moveNpc({ ...npc, x: at.x, y: at.y, chunkX: chunkOf(at.x), chunkY: chunkOf(at.y), moving, wanderDirection: activity, authorityTick: tick });
  return true;
}
/** The blow is over before its time, or it stands open after it. */
function rests(ground: FightGround, npc: Npc, ability: Ability, row: Attack, blocked: boolean): void {
  const { ctx, tick } = ground, open = ability.opening !== undefined && (blocked || ability.opening.when === 'always') ? ability.opening : null;
  const recoveryTicks = Math.max(row.recoveryTicks, open?.ticks ?? 0), until = tick + BigInt(recoveryTicks);
  ctx.db.enemy_attack.npcId.update({ ...row, startedTick: tick, tellTicks: 0, activeTicks: 0, recoveryTicks });
  if (open !== null) ctx.db.enemy_fight.npcId.update({ ...fightOf(ctx, npc, tick), openUntil: tick + BigInt(open.ticks), openPermille: open.damageTakenPermille });
  const profile = ctx.db.outdoor_enemy_profile.npcId.find(npc.id);
  if (profile !== null && profile.nextAttackTick < until) ctx.db.outdoor_enemy_profile.npcId.update({ ...profile, nextAttackTick: until });
  ground.moveNpc({ ...npc, moving: false, wanderDirection: open === null ? 'recovery' : 'stagger', authorityTick: tick });
}
/** The things that lie in the arena and keep blows off. */
const sheltersOf = (ground: FightGround): readonly Patch[] => [...ground.ctx.db.enemy_patch.by_encounter.filter(ground.encounterId)]
  .filter(patch => ground.tick < patch.until && abilityOf(ground.registry, patch.ability)?.patch?.shelter === true);
const inside = (thing: Patch, at: CombatPoint): boolean => Math.hypot(at.x - thing.x, at.y - thing.y) <= thing.radius;
function blowLands(ground: FightGround, npc: Npc, ability: Ability, row: Attack, cast: AbilityCast): Attack {
  const { ctx, tick } = ground, hit = ability.hit, origin = { x: cast.originX, y: cast.originY }, shapes = abilityAreasAt(ability, cast, tick);
  const flies = ability.form === 'shot' || ability.form === 'volley' || ability.form === 'lob';
  const thrown = ability.form === 'lob' || ability.form === 'patch' || ability.form === 'leap';
  if (hit !== undefined) for (const shape of shapes) for (const player of ground.players) {
    const falls = thrown && shape.kind === 'slice', from = falls ? shape.at : origin, comes = falls ? from : blowSource(ability, cast, player);
    if (row.hitIdentities.some(who => who.isEqual(player.identity)) || !shapeHolds(shape, player) || !ground.reaches(comes, player)) continue;
    if (!thrown && sheltersOf(ground).some(thing => shelteredBy(thing, comes, player))) continue;
    row = { ...row, hitIdentities: [...row.hitIdentities, player.identity] };
    const damageCenti = Math.round(row.damageCenti * (hit.damagePermille ?? 0) / 1000);
    // A dome keeps it out, a mirror sends it back: then it leaves nothing behind either.
    if (shotStopped(ctx.db, { npc, flies, from, damageCenti }, player, tick)) continue;
    if (!ground.strike(player, { from, damageCenti, blockable: hit.blockable !== false, flies })) continue;
    // A knockout carried them away.
    const now = ctx.db.player_position.identity.find(player.identity);
    if (now === null || now.x !== player.x || now.y !== player.y) continue;
    if (hit.status !== undefined) ground.afflict(now, hit.status, npc, row.damageCenti, npc.id);
    if (hit.pushTiles !== undefined) ground.shove(now, from, hit.pushTiles);
    if (hit.pullTiles !== undefined) ground.shove(now, npc, -hit.pullTiles);
  }
  const patch = ability.patch;
  if (patch !== undefined) {
    const now = abilityAreas(ability, cast).flatMap((area, index) => Number(tick - cast.startedTick) === area.from ? [index] : []);
    const places = ability.form === 'patch' || ability.form === 'lob' ? abilityPlaces(ability, cast) : [{ x: cast.targetX, y: cast.targetY }];
    for (const index of now) {
      const at = places[index]!;
      ctx.db.enemy_patch.insert({
        id: `${npc.id}:${tick}:${index}`, encounterId: ground.encounterId, ability: slugOf(ability), x: at.x, y: at.y, radius: Math.round((ability.widthTiles ?? 1) * T), elevation: ground.elevation,
        damageCenti: Math.round(row.damageCenti * (patch.damagePermille ?? 0) / 1000), since: tick, until: tick + BigInt(patch.ticks),
        spaceId: npc.spaceId, chunkX: chunkOf(at.x), chunkY: chunkOf(at.y),
      });
    }
  }
  return row;
}
/** What it does for itself and its friends, at the first moment of the blow. */
function forItself(ground: FightGround, npc: Npc, ability: Ability, row: Attack): void {
  const { ctx, tick } = ground, self = ability.self, summon = ability.summon;
  if (self !== undefined) for (const friend of friendsWithin(ground, npc, self.friendsTiles ?? 0)) {
    if (self.friendsTiles === undefined && friend.npc.id !== npc.id) continue;
    const most = friend.profile.maximumHealth, fight = fightOf(ctx, friend.npc, tick), until = (ticks: number | undefined) => tick + BigInt(ticks ?? 0);
    ctx.db.enemy_fight.npcId.update({
      ...fight,
      ...(self.shieldPermille === undefined ? {} : { shieldCenti: Math.round(most * self.shieldPermille / 10), shieldUntil: until(self.shieldTicks) }),
      ...(self.vanishTicks === undefined || friend.npc.id !== npc.id ? {} : { hiddenUntil: until(self.vanishTicks) }),
      ...(self.hastePermille === undefined ? {} : { hastePermille: self.hastePermille, hasteUntil: until(self.hasteTicks) }),
      ...(self.powerPermille === undefined ? {} : { powerPermille: self.powerPermille, powerUntil: until(self.powerTicks) }),
      ...(self.reflectTicks === undefined ? {} : { reflectUntil: until(self.reflectTicks) }),
    });
    if (self.healPermille !== undefined && friend.npc.health < most) heal(ctx, friend, Math.max(1, Math.round(most * self.healPermille / 1000)), ground);
  }
  if (summon === undefined) return;
  const target = ground.players.find(player => player.identity.isEqual(row.targetIdentity)) ?? ground.players[0];
  if (target === undefined) return;
  let alive = helpersOf(ctx, ground.encounterId), called = false;
  for (let index = 0; index < summon.count && alive < summon.maximum; index++) for (let trial = 0; trial < 6; trial++) {
    const turn = statelessRoll(chance(ctx.db, ['enemy_helper', npc.id, tick, index, trial]), 360) * Math.PI / 180, far = summon.radiusTiles * T * (trial < 3 ? 1 : 0.6);
    if (!ground.callHelper(npc, summon.enemy, { x: Math.round(npc.x + Math.cos(turn) * far), y: Math.round(npc.y + Math.sin(turn) * far) }, target)) continue;
    alive++; called = true; break;
  }
  if (called) ctx.db.enemy_fight.npcId.update({ ...fightOf(ctx, npc, tick), called: true });
}
/** The Health of a camp is that of its members together, so both grow by the same. */
function heal(ctx: Context, { npc, profile }: { readonly npc: Npc; readonly profile: Profile }, points: number, ground: FightGround): void {
  const gained = Math.min(points, profile.maximumHealth - npc.health), camp = ctx.db.outdoor_encounter.id.find(ground.encounterId);
  if (!isHelper(profile) && camp !== null) ctx.db.outdoor_encounter.id.update({ ...camp, healthCenti: Math.min(camp.maximumHealthCenti, camp.healthCenti + gained * 100) });
  ground.moveNpc({ ...npc, health: npc.health + gained, authorityTick: ground.tick });
}

/** Asked each tick of every camp, so it reads no more than it must. */
export function hasPatches(ctx: Context, encounterId: string): boolean {
  for (const _patch of ctx.db.enemy_patch.by_encounter.filter(encounterId)) return true;
  return false;
}
/** One tick of the dangerous ground of a camp. */
export function stepPatches(ground: FightGround): void {
  const { ctx, tick } = ground;
  for (const patch of [...ctx.db.enemy_patch.by_encounter.filter(ground.encounterId)]) {
    const authored = abilityOf(ground.registry, patch.ability)?.patch;
    if (tick >= patch.until || authored === undefined) { ctx.db.enemy_patch.id.delete(patch.id); continue; }
    if (authored.shelter === true) continue;
    const age = tick - patch.since;
    if (age === 0n || age % BigInt(authored.everyTicks) !== 0n) continue;
    for (const player of ground.players) if (Math.hypot(player.x - patch.x, player.y - patch.y) <= patch.radius && ground.reaches(patch, player))
      if (ground.strike(player, { from: patch, damageCenti: patch.damageCenti, blockable: false, flies: false }) && authored.status !== undefined) {
        const now = ctx.db.player_position.identity.find(player.identity);
        if (now !== null && now.x === player.x && now.y === player.y) ground.afflict(now, authored.status, patch, authored.damagePermille === undefined ? 0 : Math.round(patch.damageCenti * 1000 / authored.damagePermille), null);
      }
  }
}
