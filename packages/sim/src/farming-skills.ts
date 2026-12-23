import type { CropDefinition } from './crops.js';
import { CROP_WATERING_TICKS } from './crops.js';
import { AUTHORITY_TICKS_PER_DAY } from './time.js';
import type { FarmingSkillEffects } from './skill-effects.js';
import type { CreatureHusbandry } from './content/world-definition.js';
import type { Modifier } from './modifiers.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { TILE_SIZE_FIXED } from './state.js';
import { statelessRoll, type SkillCheckSeedPart } from './checks.js';

/** What one rank adds to each roll, in basis points. The skill window shows the same numbers. */
export const GREEN_THUMB_YIELD_BPS = 300;
export const BOUNTIFUL_HARVEST_CHANCE_BPS = 1_000;
export const SEED_SAVER_CHANCE_BPS = 1_000;
export const MASTER_FORESTER_DOUBLE_WOOD_BPS = 1_500;

/** Independent deterministic rolls remain stable across retries and reconnects. */
function harvestRoll(seed: number, salt: number): number {
  let value = (seed ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return ((value ^ (value >>> 16)) >>> 0) % 10_000;
}

export function farmingHarvestReward(
  baseQuantity: number, skills: FarmingSkillEffects, seed: number, firstHarvest: boolean,
): { quantity: number; seeds: number } {
  const bonus = baseQuantity * Math.min(5, skills.greenThumb) * GREEN_THUMB_YIELD_BPS;
  let quantity = baseQuantity + Math.floor(bonus / 10_000)
    + Number(harvestRoll(seed, 1) < bonus % 10_000);
  if (harvestRoll(seed, 2) < Math.min(3, skills.bountifulHarvest) * BOUNTIFUL_HARVEST_CHANCE_BPS) quantity += baseQuantity;
  if (firstHarvest && skills.harvestFestival) quantity *= 2;
  return { quantity, seeds: Number(harvestRoll(seed, 3) < Math.min(3, skills.seedSaver) * SEED_SAVER_CHANCE_BPS) };
}

export function firstHarvestOfDay(authorityTick: bigint, previousHarvestTick: bigint | undefined): boolean {
  return previousHarvestTick === undefined
    || previousHarvestTick / BigInt(AUTHORITY_TICKS_PER_DAY) < authorityTick / BigInt(AUTHORITY_TICKS_PER_DAY);
}

export function farmingCropDefinition(definition: CropDefinition, skills: FarmingSkillEffects): CropDefinition {
  return {
    ...definition,
    wateringTicks: CROP_WATERING_TICKS * BigInt(4 + Math.min(3, skills.tenderHand)) / 4n,
    seasonless: definition.seasonless === true || skills.masterGrower,
  };
}

export function farmingBarrelTicks(baseTicks: bigint, rank: number): bigint {
  return baseTicks * 5n / BigInt(5 + Math.min(1, Math.max(0, Math.floor(rank))));
}

/** Grafting: every orchard tree carries one more fruit. */
export function graftedFruitQuantity(quantity: number, skills: Pick<FarmingSkillEffects, 'grafting'>): number {
  return quantity + Number(skills.grafting);
}

/** Master Angler: one point per rank on the d20 that decides how good a catch is. */
export function anglerCatchModifiers(rank: number): readonly Modifier[] {
  const value = Math.min(3, Math.max(0, Math.floor(rank)));
  return value === 0 ? [] : [{ id: 'skill:master_angler:catch', target: 'checkBonus', layer: 'flat', value,
    source: 'skill' }];
}

/** Master Forester: 15% per rank that a felled tree gives double wood. */
export function foresterDoublesWood(rank: number, seedParts: readonly SkillCheckSeedPart[]): boolean {
  const chance = Math.min(3, Math.max(0, Math.floor(rank))) * MASTER_FORESTER_DOUBLE_WOOD_BPS;
  return chance > 0 && statelessRoll(['skill.master_forester', ...seedParts], 10_000) < chance;
}

/** Master Forester: the stump starts an hour of growth ahead per rank. */
export function foresterStumpProgress(rank: number): number {
  return Math.min(3, Math.max(0, Math.floor(rank)));
}

/** Honey that fills one comb in a wild hive, and combs taken in one visit. */
export const WILD_HIVE_HONEY_PER_COMB = 25;
export const WILD_HIVE_COMBS_PER_VISIT = 4;
/** The most honey a wild hive holds: ten combs. */
export const WILD_HIVE_HONEY_CAPACITY = 10 * WILD_HIVE_HONEY_PER_COMB;

function hiveKeeperRank(skills: Pick<FarmingSkillEffects, 'hiveKeeper'>): number {
  return Math.min(3, Math.max(0, skills.hiveKeeper));
}

/** Hive Keeper: combs fill 15% faster per rank. */
function combCost(base: number, skills: Pick<FarmingSkillEffects, 'hiveKeeper'>): number {
  return Math.max(1, Math.floor(base * 100 / (100 + 15 * hiveKeeperRank(skills))));
}

export function wildHiveHoneycombs(
  honey: number, skills: Pick<FarmingSkillEffects, 'hiveKeeper'>,
): { readonly combs: number; readonly honey: number } {
  const cost = combCost(WILD_HIVE_HONEY_PER_COMB, skills);
  // Hives filled before the limit was set hold more; the surplus is gone with the first visit.
  const held = Math.min(WILD_HIVE_HONEY_CAPACITY, Math.max(0, honey));
  const combs = Math.min(WILD_HIVE_COMBS_PER_VISIT + 2 * hiveKeeperRank(skills), Math.floor(held / cost));
  return { combs, honey: held - combs * cost };
}

/** A kept hive needs no timer: its combs follow from when it was last emptied. */
export function beehiveHoneycombs(
  beehive: { readonly ticksPerComb: number; readonly capacity: number },
  fillingSinceTick: bigint, authorityTick: bigint, skills: Pick<FarmingSkillEffects, 'hiveKeeper'>,
): { readonly combs: number; readonly capacity: number; readonly fillingSinceTick: bigint } {
  const { pieces, ...filled } = filledSince(combCost(beehive.ticksPerComb, skills), beehive.capacity + 2 * hiveKeeperRank(skills), fillingSinceTick, authorityTick);
  return { combs: pieces, ...filled };
}

/** The crystals that have grown in a bed since it was last emptied. */
export function crystalBedPieces(bed: { readonly ticksPerPiece: number; readonly capacity: number }, fillingSinceTick: bigint, authorityTick: bigint) {
  return filledSince(bed.ticksPerPiece, bed.capacity, fillingSinceTick, authorityTick);
}

function filledSince(ticksPerPiece: number, capacity: number, fillingSinceTick: bigint, authorityTick: bigint):
{ readonly pieces: number; readonly capacity: number; readonly fillingSinceTick: bigint } {
  const cost = BigInt(ticksPerPiece);
  const elapsed = authorityTick > fillingSinceTick ? authorityTick - fillingSinceTick : 0n;
  const filled = elapsed / cost;
  return filled >= BigInt(capacity)
    ? { pieces: capacity, capacity, fillingSinceTick: authorityTick }
    : { pieces: Number(filled), capacity, fillingSinceTick: fillingSinceTick + filled * cost };
}

export const ANIMAL_CARE_REACH_FIXED = Math.floor(2.5 * TILE_SIZE_FIXED);
export const ANIMAL_FRIEND_TICKS = BigInt(5 * 60 * AUTHORITY_HZ);
export const ANIMAL_PRODUCE_TICKS = BigInt(AUTHORITY_TICKS_PER_DAY);

export type AnimalCareAction = 'gather' | 'befriend' | 'release' | 'wait' | 'none';

/** What E does to a farm animal. The client words its prompt from the same
 * answer, and the server decides again with its own rows. */
export function animalCareAction(
  husbandry: CreatureHusbandry | undefined,
  skills: Pick<FarmingSkillEffects, 'animalFriend' | 'herdKeeper'>,
  state: { readonly produceReady: boolean; readonly following: boolean },
): AnimalCareAction {
  if (husbandry === undefined) return 'none';
  const gathers = skills.herdKeeper > 0 && husbandry.produce !== undefined;
  if (gathers && state.produceReady) return 'gather';
  if (skills.animalFriend > 0 && husbandry.follows) return state.following ? 'release' : 'befriend';
  return gathers ? 'wait' : 'none';
}

/** Herd Keeper: one wool or feather per rank from each animal each day. */
export function animalProduceQuantity(skills: Pick<FarmingSkillEffects, 'herdKeeper'>): number {
  return Math.min(2, Math.max(0, skills.herdKeeper));
}
