import {
  campMemberLevel, eliteAbility, eliteBalance, fighterLevel, levelBalance, levelDifference, levelGrowth, rankOf, rewardLevel, runtimeProgression, skillLevelForExperience, wornItemLevels, zoneAt,
  type CombatAbilityContentDefinition, type ContentRegistry, type HearthEncounterDefinition, type HearthEnemyProfile, type LevelDifference,
} from '@orchard/sim';
import { carriedPlayerCellRows } from './container-cells.js';
import type { WorldReducerContext as Context } from './index.js';

/** What the levels of `combat-level.ts` mean to the world: who has which, and what it does to a fight. */
type Who = Context['sender'];
type Leveled = Pick<HearthEnemyProfile, 'level' | 'rank' | 'strong' | 'behavior'>;

/** The level of one who stands in a camp: its own, that of the camp, or that of the zone it lives in; 0 where there is none. */
export function levelInCamp(registry: ContentRegistry, camp: HearthEncounterDefinition, enemy: Leveled, slot: number, spaceId: number): number {
  if (enemy.level !== undefined) return enemy.level;
  const levels = camp.levels ?? zoneAt(registry, spaceId, camp.tileX, camp.tileY)?.levels;
  return levels === undefined ? 0 : campMemberLevel(levels, rankOf(enemy), camp.id, slot);
}
/** How far away everybody must be before a camp fills up again. Without levels: as far as the camp says. */
const RETURNS = new WeakMap<HearthEncounterDefinition, number | null>();
export function campReturnTiles(registry: ContentRegistry, camp: HearthEncounterDefinition, spaceId: number, usual: number): number {
  let tiles = RETURNS.get(camp);
  if (tiles === undefined) RETURNS.set(camp, tiles = camp.levels === undefined && zoneAt(registry, spaceId, camp.tileX, camp.tileY) === null ? null : levelBalance(registry).returnTiles);
  return tiles ?? usual;
}
/** What makes a member of a camp an elite: what its place in the camp says, or chance where the camp stands in a zone. Only
 * ordinary ones; who is strong already stays as it is. */
export function eliteInCamp(registry: ContentRegistry, camp: HearthEncounterDefinition, enemy: Leveled, slot: number, life: { readonly spaceId: number; readonly generation: bigint; readonly seed: number }): CombatAbilityContentDefinition | null {
  const certain = camp.members[slot]?.elite;
  if (certain !== undefined) return registry.combatAbilities.get(certain) ?? null;
  if (rankOf(enemy) !== 'common' || camp.activation !== 'proximity') return null;
  return eliteAbility(registry, { campId: camp.id, slot, generation: life.generation, seed: life.seed, biome: zoneAt(registry, life.spaceId, camp.tileX, camp.tileY)?.biome });
}
/** The Health and the damage of a row at a level, and of an elite. */
export function strengthAt(registry: ContentRegistry, level: number, row: { readonly health: number; readonly damageCenti: number }, elite = false): { readonly health: number; readonly damageCenti: number } {
  const growth = levelGrowth(levelBalance(registry), level), more = elite ? eliteBalance(registry) : { health: 1000, damage: 1000 };
  return { health: Math.min(65_535, Math.round(row.health * growth.health * more.health / 1000)), damageCenti: Math.round(row.damageCenti * growth.damage * more.damage / 1000) };
}

/** Read again once a second: what somebody wears and knows seldom changes, and every watcher asks for it. */
const KNOWN_TICKS = 20n;
const KNOWN = new Map<string, { readonly tick: bigint; readonly fighter: number; readonly skill: number }>();
export function levelsOf(ctx: Context, registry: ContentRegistry, identity: Who, tick: bigint): { readonly fighter: number; readonly skill: number } {
  const key = identity.toHexString(), before = KNOWN.get(key);
  if (before !== undefined && tick >= before.tick && tick < before.tick + KNOWN_TICKS) return before;
  const progression = runtimeProgression(registry), rows = [...ctx.db.player_skill_track.by_identity.filter(identity)];
  const [combat, magic] = ['combat', 'magic'].map(track => skillLevelForExperience(rows.find(row => row.track === track)?.experience ?? 0n, progression)) as [number, number];
  const now = { tick, skill: Math.max(1, combat, magic), fighter: fighterLevel(levelBalance(registry), { combat, magic, itemLevels: wornItemLevels(registry, carriedPlayerCellRows(ctx.db, identity)) }) };
  if (KNOWN.size > 500) KNOWN.clear();
  KNOWN.set(key, now);
  return now;
}
/** For tests, whose worlds all begin at the same tick. */
export const forgetLevels = (): void => KNOWN.clear();

/** What the difference of level makes of a meeting. An enemy without a level asks nobody for theirs. */
export function levelMeeting(ctx: Context, registry: ContentRegistry, enemyLevel: number, identity: Who, tick: bigint): LevelDifference {
  const balance = levelBalance(registry);
  return levelDifference(balance, enemyLevel, enemyLevel === 0 ? 0 : levelsOf(ctx, registry, identity, tick).fighter);
}
/** The part of the reward somebody gets for a camp of this level. */
export function levelReward(ctx: Context, registry: ContentRegistry, campLevel: number, identity: Who, tick: bigint): Pick<LevelDifference, 'experience' | 'drops'> {
  if (campLevel === 0) return levelDifference(levelBalance(registry), 0, 0);
  const { fighter, skill } = levelsOf(ctx, registry, identity, tick);
  return levelDifference(levelBalance(registry), campLevel, rewardLevel(fighter, skill));
}
/** What a blow of an enemy is worth against this player. */
export function blowAtLevel(ctx: Context, registry: ContentRegistry, npcId: bigint, identity: Who, damageCenti: number, tick: bigint): number {
  const level = ctx.db.outdoor_enemy_profile.npcId.find(npcId)?.level ?? 0;
  return level === 0 ? damageCenti : Math.round(damageCenti * levelMeeting(ctx, registry, level, identity, tick).taken / 1000);
}
