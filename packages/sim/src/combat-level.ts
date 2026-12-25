import { statelessRoll } from './checks.js';
import type { EnemyRank } from './content/enemy-fight-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { CarriedCellEntry } from './equipment-loadout.js';

/**
 * Levels (wiki: Systems/Enemy Abilities#Levels). An enemy has the level of its zone; where there is no zone it has none
 * (0), and everything is as its row says. The zones have no gates, so the difference between its level and that of a player
 * is the whole border: what is far above notices from further away, hits harder and hardly feels a blow; what is far below
 * looks the other way and teaches nothing.
 */
export interface LevelBalance {
  /** Growth with each level of the enemy, in basis points of the level before. */
  readonly healthGrowth: number; readonly damageGrowth: number;
  /** Levels that worn things may lift somebody above their skill, or hold them below it. */
  readonly gearReach: number;
  /** A fight is even up to this many levels above, and down to this many below. */
  readonly evenAbove: number; readonly evenBelow: number;
  /** So many levels away it is another world: a skull above, grey below. */
  readonly far: number;
  /** For each level above an even fight, in permille. */
  readonly dealtLess: number; readonly dealtLeast: number; readonly takenMore: number; readonly takenMost: number; readonly noticeMore: number; readonly noticeMost: number;
  readonly experienceMore: number; readonly experienceMost: number;
  /** For each level below an even fight, in permille. */
  readonly takenLess: number; readonly takenLeast: number;
  /** What is left of the drops of an enemy that is grey, in permille. */
  readonly greyDrops: number;
  /** A beaten camp comes back when nobody is this near, in tiles: out of sight, and not so far that a busy land stays empty. */
  readonly returnTiles: number;
}
const USUAL: LevelBalance = {
  healthGrowth: 400, damageGrowth: 200, gearReach: 5, evenAbove: 2, evenBelow: 3, far: 10, dealtLess: 60, dealtLeast: 100, takenMore: 60, takenMost: 2500,
  noticeMore: 60, noticeMost: 1600, experienceMore: 50, experienceMost: 1300, takenLess: 50, takenLeast: 300, greyDrops: 100, returnTiles: 48,
};
/** The rows `balance:level_*`, by the field they fill. */
export const LEVEL_BALANCE_ROWS: Readonly<Record<keyof LevelBalance, string>> = {
  healthGrowth: 'level_health_growth', damageGrowth: 'level_damage_growth', gearReach: 'level_gear_reach', evenAbove: 'level_even_above', evenBelow: 'level_even_below',
  far: 'level_far', dealtLess: 'level_dealt_less', dealtLeast: 'level_dealt_least', takenMore: 'level_taken_more', takenMost: 'level_taken_most',
  noticeMore: 'level_notice_more', noticeMost: 'level_notice_most', experienceMore: 'level_experience_more', experienceMost: 'level_experience_most',
  takenLess: 'level_taken_less', takenLeast: 'level_taken_least', greyDrops: 'level_grey_drops', returnTiles: 'level_return_tiles',
};
const known = new WeakMap<object, LevelBalance>();
export function levelBalance(registry: Pick<ContentRegistry, 'balances'>): LevelBalance {
  let balance = known.get(registry.balances);
  if (balance === undefined) {
    const read = (field: keyof LevelBalance): number => {
      const row = registry.balances.get(`balance:${LEVEL_BALANCE_ROWS[field]}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
      return typeof value === 'number' && value >= 0 ? value : USUAL[field];
    };
    known.set(registry.balances, balance = Object.fromEntries((Object.keys(USUAL) as (keyof LevelBalance)[]).map(field => [field, read(field)])) as unknown as LevelBalance);
  }
  return balance;
}

/**
 * The level of somebody in a fight: the greater of Combat and Magic, moved by half of what their gear is above or below it,
 * at most a few levels. Farming and exploring never count against anybody. Only things with an item level count.
 */
export function fighterLevel(balance: LevelBalance, { combat, magic, itemLevels }: { readonly combat: number; readonly magic: number; readonly itemLevels: readonly number[] }): number {
  const skill = Math.max(1, combat, magic);
  if (itemLevels.length === 0) return skill;
  const gear = itemLevels.reduce((sum, level) => sum + level, 0) / itemLevels.length;
  return Math.max(1, skill + Math.max(-balance.gearReach, Math.min(balance.gearReach, Math.round((gear - skill) / 2))));
}

/** The item levels of what somebody wears. */
export const wornItemLevels = (registry: Pick<ContentRegistry, 'items'>, cells: Iterable<CarriedCellEntry>): number[] => [...cells].flatMap(cell => {
  const level = cell.container === 'equipment' && cell.quantity > 0 ? registry.items.get(`item:${cell.itemKind}`)?.equip?.itemLevel : undefined;
  return level === undefined ? [] : [level];
});

/** The level of a member of a camp. A camp keeps its own for good, so a place feels the same each time one comes there;
 * its members stand at most one apart. The great ones stand at the top of their zone. */
export function campMemberLevel(levels: readonly [lowest: number, highest: number], rank: EnemyRank, campId: string, slot: number): number {
  const [lowest, highest] = levels;
  if (rank === 'boss' || rank === 'elite') return highest;
  const camp = lowest + statelessRoll(['camp_level', campId], highest - lowest + 1), own = camp + statelessRoll(['camp_level', campId, slot], 3) - 1;
  return Math.max(lowest, Math.min(highest, own + (rank === 'strong' ? 1 : 0)));
}
/** What a row grows by at a level. The row itself is level 1, or no level at all. */
export function levelGrowth(balance: LevelBalance, level: number): { readonly health: number; readonly damage: number } {
  const steps = Math.max(0, level - 1);
  return { health: (1 + balance.healthGrowth / 10_000) ** steps, damage: (1 + balance.damageGrowth / 10_000) ** steps };
}

export type LevelBand = 'none' | 'grey' | 'green' | 'even' | 'orange' | 'red' | 'skull';
/** How an enemy looks to somebody. `none`: it has no level. */
export function levelBand(balance: LevelBalance, enemy: number, player: number): LevelBand {
  if (enemy <= 0) return 'none';
  const above = enemy - player;
  if (above >= balance.far) return 'skull';
  if (above > balance.evenAbove + 3) return 'red';
  if (above > balance.evenAbove) return 'orange';
  if (above >= -balance.evenBelow) return 'even';
  return above > -balance.far ? 'green' : 'grey';
}

export interface LevelDifference {
  /** Of the blows of the player, of those of the enemy, of how far it notices them, of experience and of the chance of drops: in permille. */
  readonly dealt: number; readonly taken: number; readonly notice: number; readonly experience: number; readonly drops: number;
}
const EVEN: LevelDifference = { dealt: 1000, taken: 1000, notice: 1000, experience: 1000, drops: 1000 };
export function levelDifference(balance: LevelBalance, enemy: number, player: number): LevelDifference {
  if (enemy <= 0) return EVEN;
  const above = enemy - player - balance.evenAbove, below = player - enemy - balance.evenBelow;
  if (above > 0) return {
    dealt: Math.max(balance.dealtLeast, 1000 - balance.dealtLess * above), taken: Math.min(balance.takenMost, 1000 + balance.takenMore * above),
    notice: Math.min(balance.noticeMost, 1000 + balance.noticeMore * above), experience: Math.min(balance.experienceMost, 1000 + balance.experienceMore * above), drops: 1000,
  };
  if (below <= 0) return EVEN;
  // From an even fight down to grey in equal steps.
  const steps = Math.max(1, balance.far - balance.evenBelow), left = Math.max(0, 1 - below / steps);
  return {
    dealt: 1000, taken: Math.max(balance.takenLeast, 1000 - balance.takenLess * below), notice: Math.round(1000 * left), experience: Math.round(1000 * left),
    drops: Math.round(balance.greyDrops + (1000 - balance.greyDrops) * left),
  };
}
/** Going without gear makes nobody a beginner: rewards ask for the skill as well. */
export const rewardLevel = (fighter: number, skill: number): number => Math.max(fighter, skill);
