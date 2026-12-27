import { Identity } from 'spacetimedb';
import { checkSpaceLandAction, FIXED_UNITS_PER_PIXEL as U, isProtectedPlace, runtimeHearthEnemyDefinition, shotObstructed, TILE_SIZE_FIXED as T, TOPSIDE_SPACE_ID, type SpellTargetKind } from '@orchard/sim';
import { distance, practiceMarkAt, type Point } from '@orchard/sim/pixel-magic';
import type { WorldReducerContext as Context } from './index.js';
import type { SpellMoment } from './spell-kinds.js';
import { npcSubject, RESISTED_AS, spellState } from './spell-state.js';
import { chunkAt } from './world-rules.js';

/** What the caster asked for: the point chosen, the id of a creature or placed object, and a name for anything else
 * (the identity of a player, the name of a lodestone). */
export interface SpellRequest extends Point { readonly target: bigint; readonly subject: string }
/** Where a cast is aimed. */
export interface SpellAim extends Point { readonly target?: bigint; readonly subject?: string }
/** Why it cannot be cast. Shown to the player. */
export type Refusal = string;

export type Struck = Npc;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
/** Ticks for which a fallen enemy can still be called upon. */
export const FALLEN_TICKS = 200n;
/** How far the chosen point may lie from a creature, and how far the creature may dodge before the release. */
const POINTED = 24 * U, DODGED = 12 * U;

/** Whether a spell from `origin` may hurt this enemy: outdoors where a sword may, in a delve the enemies of the caster's
 * own run in the line of sight, and nowhere in a protected place. */
export function enemyAllowed({ ctx, s, cast }: SpellMoment, npc: Npc, origin: Point): boolean {
  const registry = s.contentRegistry(ctx);
  const profile = ctx.db.rogue_enemy_profile.npcId.find(npc.id);
  const space = s.activeSpaceDefinition(ctx, npc.spaceId, s.instanceForSpace(ctx, npc.spaceId));
  const protectedHere = isProtectedPlace(registry, npc.spaceId, Math.floor(npc.x / T), Math.floor(npc.y / T));
  const fight = checkSpaceLandAction(registry, {
    spaceId: npc.spaceId,
    generator: profile ? 'roguelike' : space?.generator ?? (space?.environment === 'underground' ? 'cellar' : undefined),
    home: s.homesteadForSpace?.(ctx, npc.spaceId) ?? null,
    isProtected: protectedHere,
    role: 'visitor',
    action: 'fight',
  });
  if (protectedHere || !fight.allowed) return false;
  if (!profile) return s.outdoorEnemyDamageAllowed(ctx, npc, cast.owner, origin);
  return npc.health > 0 && npc.spaceId === cast.spaceId && s.rogueRunForIdentity(ctx, cast.owner)?.id === profile.runId
    && !shotObstructed(origin, npc, s.collisionForSpace(ctx, npc.spaceId));
}
/** Hurts an enemy as `enemyAllowed` permits, and says how much of it counted. */
export function strikeEnemy(moment: SpellMoment, npc: Npc, damageCenti: number, origin: Point): number {
  const { ctx, s, cast, tick } = moment;
  if (!enemyAllowed(moment, npc, origin)) return 0;
  const profile = ctx.db.rogue_enemy_profile.npcId.find(npc.id);
  return profile ? s.damageRogueEnemy(ctx, npc, profile, cast.owner, damageCenti, false, tick)
    : s.damageOutdoorEnemy(ctx, npc, cast.owner, damageCenti, false, tick, origin, 'magic');
}

/** The one hit with the caster's Intelligence at the release. */
export const hitCenti = ({ ctx, s, tick, cast, numbers }: SpellMoment) => numbers.damageCenti + numbers.damagePerIntCenti
  * (numbers.damagePerIntCenti ? s.resolvedStatsForRow(ctx, s.advancePlayerStats(ctx, cast.owner, tick), cast.owner, tick).attributes.int : 0);

/** Water on an enemy: it burns no more, cold slows it further and a spark jumps twice as far to it. */
export const WET = { ticks: 200n, slowPercent: 30, reach: 2 } as const;
export const isWet = ({ ctx, s, cast, tick }: SpellMoment, npcId: bigint): boolean =>
  spellState(ctx.db, npcSubject(npcId), 'wet', tick) !== null || s.rainFallsIn(ctx, cast.spaceId);

/** For how long it works on this enemy: a row that resists it shortens it, down to nothing. */
export function resistedTicks({ ctx, s }: SpellMoment, npcId: bigint, kind: keyof typeof RESISTED_AS, ticks: number): number {
  const profile = ctx.db.outdoor_enemy_profile.npcId.find(npcId), registry = s.contentRegistry(ctx);
  const known = profile && runtimeHearthEnemyDefinition(registry, profile.enemyKind), row = known && registry.enemies.get(known.definitionId as `enemy:${string}`);
  const resist = (row as { readonly resist?: Readonly<Partial<Record<string, number>>> } | null | undefined)?.resist?.[RESISTED_AS[kind]] ?? 0;
  return Math.floor(ticks * (1000 - Math.min(1000, resist)) / 1000);
}

/** Living enemies round a point, the nearest first. Wildlife and villagers are none. */
export function enemiesNear({ ctx, cast }: SpellMoment, at: Point, reach: number): Npc[] {
  const found: Npc[] = [];
  for (let x = chunkAt(at.x - reach); x <= chunkAt(at.x + reach); x += 1) for (let y = chunkAt(at.y - reach); y <= chunkAt(at.y + reach); y += 1) {
    for (const npc of ctx.db.world_npc.by_chunk.filter([cast.spaceId, x, y])) if (npc.health > 0 && distance(npc, at) <= reach
      && (ctx.db.outdoor_enemy_profile.npcId.find(npc.id) || ctx.db.rogue_enemy_profile.npcId.find(npc.id))) found.push(npc);
  }
  return found.sort((a, b) => distance(a, at) - distance(b, at));
}

const middle = (value: number) => Math.floor(value / T) * T + T / 2;
const inReach = ({ cast, numbers }: SpellMoment, aim: Point) => distance(cast, aim) <= numbers.range * U;

interface TargetRule {
  /** Reads the request at the start. */
  readonly choose: (moment: SpellMoment, request: SpellRequest) => SpellAim | Refusal;
  /** Checks the aim at the start and again at the release; the answer is where it is aimed then. */
  readonly check: (moment: SpellMoment) => Point | Refusal;
}
const aimOf = ({ cast }: SpellMoment): Point => ({ x: cast.aimX, y: cast.aimY });
const TOO_FAR = 'Too far away', NO_ENEMY = 'Blocked, too far or no eligible target';
const PLAYER = /^[0-9a-f]{64}$/u;

/** A player in the same place, by the identity in the cast's `subject`; the caster when it is empty. */
export function friendOf({ ctx, cast, player }: SpellMoment) {
  if (cast.subject === '' || cast.subject === cast.owner.toHexString()) return player;
  if (!PLAYER.test(cast.subject)) return null;
  const other = ctx.db.player_position.identity.find(Identity.fromString(cast.subject));
  return other && other.spaceId === cast.spaceId && ctx.db.player_public.identity.find(other.identity)?.online ? other : null;
}

const TARGETS: Readonly<Record<SpellTargetKind, TargetRule>> = {
  self: { choose: ({ player }) => ({ x: player.x, y: player.y }), check: aimOf },
  direction: {
    choose({ player, numbers }, { x, y }) {
      const away = distance(player, { x, y });
      if (away === 0) return 'Choose a direction';
      const reach = numbers.range * U / away;
      return { x: Math.round(player.x + (x - player.x) * reach), y: Math.round(player.y + (y - player.y) * reach) };
    },
    check: aimOf,
  },
  enemy: {
    choose({ ctx, cast }, { x, y, target }) {
      if (cast.spell === 'fire' && cast.spaceId === TOPSIDE_SPACE_ID && target === 0n) {
        const mark = practiceMarkAt({ x, y });
        if (mark) return mark;
      }
      const npc = ctx.db.world_npc.id.find(target);
      return npc && distance(npc, { x, y }) <= POINTED ? { x: npc.x, y: npc.y, target: npc.id } : 'Aim at an enemy';
    },
    check(moment) {
      const npc = moment.ctx.db.world_npc.id.find(moment.cast.target), aim = aimOf(moment);
      const { cast } = moment;
      if (cast.subject && cast.spell === 'fire' && cast.spaceId === TOPSIDE_SPACE_ID && cast.target === 0n) {
        return inReach(moment, aim) && practiceMarkAt(aim)?.subject === cast.subject ? aim : NO_ENEMY;
      }
      return npc && inReach(moment, aim) && distance(npc, aim) <= DODGED && enemyAllowed(moment, npc, moment.cast) ? aim : NO_ENEMY;
    },
  },
  friend: {
    choose: ({ player }, { subject }) => ({ x: player.x, y: player.y, subject }),
    check(moment) {
      const friend = friendOf(moment);
      if (!friend) return 'Nobody there to help';
      return inReach(moment, friend) ? { x: friend.x, y: friend.y } : TOO_FAR;
    },
  },
  tile: {
    choose: (_, { x, y }) => ({ x: middle(x), y: middle(y) }),
    check: moment => inReach(moment, aimOf(moment)) ? aimOf(moment) : TOO_FAR,
  },
  fallen: {
    choose({ ctx }, { x, y, target }) {
      const npc = ctx.db.world_npc.id.find(target);
      return npc && distance(npc, { x, y }) <= POINTED ? { x: npc.x, y: npc.y, target: npc.id } : 'Aim at a fallen enemy';
    },
    check(moment) {
      const { ctx, cast, tick } = moment, npc = ctx.db.world_npc.id.find(cast.target);
      if (!npc || npc.health > 0 || npc.spaceId !== cast.spaceId || tick - npc.authorityTick > FALLEN_TICKS) return 'Aim at an enemy that fell just now';
      return inReach(moment, npc) ? { x: npc.x, y: npc.y } : TOO_FAR;
    },
  },
  object: {
    choose({ ctx }, { target }) {
      const placed = ctx.db.world_placeable.id.find(target);
      return placed ? { x: placed.tileX * T + T / 2, y: placed.tileY * T + T / 2, target } : 'Nothing there';
    },
    check(moment) {
      const { ctx, cast, row } = moment, placed = ctx.db.world_placeable.id.find(cast.target);
      if (!placed || placed.carriedBy || placed.spaceId !== cast.spaceId || !row.target.objects?.includes(placed.kind)) return `Aim at ${row.target.prompt}`;
      return inReach(moment, aimOf(moment)) ? aimOf(moment) : TOO_FAR;
    },
  },
  chosen: { choose: ({ player }, { subject }) => ({ x: player.x, y: player.y, subject }), check: aimOf },
};
export const chooseTarget = (moment: SpellMoment, request: SpellRequest) => TARGETS[moment.row.target.kind].choose(moment, request);
export const checkTarget = (moment: SpellMoment) => TARGETS[moment.row.target.kind].check(moment);
