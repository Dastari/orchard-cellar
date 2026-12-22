import type { CropDefinition, FarmingSkillEffects, SkillNodeDefinition, SkillRankEffect } from '@orchard/sim';
import { BASE_CRITICAL_CHANCE_BASIS_POINTS } from '@orchard/sim/combat';
import { PERFECT_VOLLEY_CHANCE_PERCENT, PIERCING_FLIGHT_TICKS, PIERCING_SPEED_PIXELS_PER_TICK, POWER_SWING_DAMAGE_PERCENT, SHIELD_DISCIPLINE_DRAIN_PERCENT, resolveBowVolley } from '@orchard/sim/combat-skills';
import { CROP_WATERING_TICKS } from '@orchard/sim/crops';
import { CAVE_WHISPERER_TILES, DEEP_POCKETS_SLOTS, FIELD_NOTES_PERCENT, KEEN_SENSES_TILES, NIGHT_EYES_PERCENT, PATHFINDER_PERCENT } from '@orchard/sim/explorer-skills';
import {
  BOUNTIFUL_HARVEST_CHANCE_BPS, GREEN_THUMB_YIELD_BPS, MASTER_FORESTER_DOUBLE_WOOD_BPS, SEED_SAVER_CHANCE_BPS,
  animalProduceQuantity, farmingBarrelTicks, farmingCropDefinition, farmingHarvestReward, graftedFruitQuantity, wildHiveHoneycombs,
} from '@orchard/sim/farming-skills';
import { fishingCastTicks } from '@orchard/sim/fishing';
import { fruitSeedChanceBps } from '@orchard/sim/fruit-seeds';
import { magicSpellEffects } from '@orchard/sim/magic-skills';
import { MINING_ROCK_BONUS_PERCENT, miningHitsUntilYield, mixedNodeStoneChancePercent } from '@orchard/sim/mining';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';

/** What a skill gives at a rank, from the rules the game itself runs on. `what` names the thing, `at` words its value. */
export interface SkillValue { readonly what: string; readonly at: (rank: number) => string }
/** The ranks of the player, for values that several skills raise together, and the skills of the data, for what they build on. */
export interface SkillValueContext { readonly ranks: Readonly<Record<string, number>>; readonly nodes: readonly SkillNodeDefinition[] }

const number = (value: number): string => String(Math.round(value * 100) / 100);
const percent = (value: number): string => `${number(value)}%`;
const seconds = (ticks: number): string => `${number(ticks / AUTHORITY_HZ)} s`;
const some = (value: number, word: (value: number) => string): string => value > 0 ? word(value) : 'none';
const tiles = (count: number): string => `${number(count)} tile${count === 1 ? '' : 's'}`;

const CONTEXT_WORDS: Readonly<Record<string, string>> = { weapon: 'Vigour per attack', farming: 'Vigour, hoe and can', mining: 'Vigour, pick and shovel', fishing: 'Vigour, rod', woodcutting: 'Vigour, axe' };
/** A share of the untrained value: 100% is what everybody has. */
const TARGET_WORDS: Readonly<Record<string, string>> = { attackPower: 'sword damage', rangedPower: 'arrow damage', bowDrawTime: 'time to a full draw', swingSpeed: 'time between swings', maxHealth: 'your Health', sprintSpeed: 'running speed', sprintVigourCost: 'Vigour to run', vigourRegen: 'Vigour regained' };
function effectValue(effect: SkillRankEffect): SkillValue | null {
  if (effect.target === 'criticalChance') return { what: 'chance of a critical hit', at: rank => percent(BASE_CRITICAL_CHANCE_BASIS_POINTS * (10_000 + effect.value * rank) / 1_000_000) };
  const what = effect.target === 'toolVigourCost' ? CONTEXT_WORDS[effect.context] : TARGET_WORDS[effect.target];
  return what === undefined ? null : { what, at: rank => percent(100 + effect.value * rank / 100) };
}
const farming = (ranks: Partial<FarmingSkillEffects>): FarmingSkillEffects => ({ greenThumb: 0, seedSaver: 0, orchardSeedSaver: 0, bountifulHarvest: 0, tenderHand: 0, masterGrower: false, barreling: 0, harvestFestival: false, soilWhisperer: false,
  grafting: false, masterAngler: 0, masterForester: 0, animalFriend: 0, herdKeeper: 0, beekeeping: false, hiveKeeper: 0, ...ranks });
const volley = (skills: { readonly multishot: boolean; readonly perfectVolley: boolean }) => resolveBowVolley({ chargeMs: 1_000, skills, ammunition: 3, affordsMultishot: true, seedParts: ['skill window'] });

/** The skills whose effect is a rule and not a stat. Every number comes from the rule itself. */
const RULES: Readonly<Record<string, SkillValue>> = {
  power_swing: { what: 'damage after a rest', at: rank => percent(rank > 0 ? POWER_SWING_DAMAGE_PERCENT : 100) },
  shield_discipline: { what: 'Vigour to guard', at: rank => percent(rank > 0 ? SHIELD_DISCIPLINE_DRAIN_PERCENT : 100) },
  piercing_shot: { what: 'the arrow flies on', at: rank => some(rank, () => tiles(Math.round(PIERCING_FLIGHT_TICKS * PIERCING_SPEED_PIXELS_PER_TICK / 16))) },
  multishot: { what: 'arrows per full draw', at: rank => String(volley({ multishot: rank > 0, perfectVolley: false }).arrows.length) },
  perfect_volley: { what: 'chance of five arrows', at: rank => some(rank, () => percent(PERFECT_VOLLEY_CHANCE_PERCENT)) },
  keen_senses: { what: 'entrances shown within', at: rank => some(rank, () => tiles(KEEN_SENSES_TILES * rank)) },
  pathfinder: { what: 'speed on roads', at: rank => percent(100 + PATHFINDER_PERCENT * rank) },
  surefooted: { what: 'gap you can jump', at: rank => some(rank, tiles) },
  cliff_climber: { what: 'cliff you can climb', at: rank => some(rank, count => `${count} level${count === 1 ? '' : 's'}`) },
  night_eyes: { what: 'darkness you see', at: rank => percent(100 - NIGHT_EYES_PERCENT * rank) },
  cave_whisperer: { what: 'way in or out sensed within', at: rank => some(rank, () => tiles(CAVE_WHISPERER_TILES)) },
  field_notes: { what: 'experience for new places', at: rank => percent(100 + FIELD_NOTES_PERCENT * rank) },
  deep_pockets: { what: 'more backpack slots', at: rank => some(rank, () => `+${DEEP_POCKETS_SLOTS * rank}`) },
  green_thumb: { what: 'crop yield', at: rank => percent(100 + GREEN_THUMB_YIELD_BPS * rank / 100) },
  seed_saver: { what: 'chance of a seed', at: rank => percent(SEED_SAVER_CHANCE_BPS * rank / 100) },
  bountiful_harvest: { what: 'chance of an extra bundle', at: rank => percent(BOUNTIFUL_HARVEST_CHANCE_BPS * rank / 100) },
  tender_hand: { what: 'watering lasts', at: rank => percent(Number(farmingCropDefinition({} as CropDefinition, farming({ tenderHand: rank })).wateringTicks) * 100 / Number(CROP_WATERING_TICKS)) },
  grafting: { what: 'more fruit from a tree', at: rank => some(graftedFruitQuantity(0, { grafting: rank > 0 }), more => `+${more}`) },
  barreling: { what: 'preserving speed', at: rank => percent(12_000 * 100 / Number(farmingBarrelTicks(12_000n, rank))) },
  harvest_festival: { what: 'first harvest of the day', at: rank => percent(farmingHarvestReward(100, farming({ harvestFestival: rank > 0 }), 0, true).quantity) },
  orchard_seed_saver: { what: 'chance of a tree seed', at: rank => percent(fruitSeedChanceBps(rank) / 100) },
  efficient_strikes: { what: 'strikes for a payout', at: rank => String(miningHitsUntilYield(0, rank)) },
  ore_dressing: { what: 'chance of plain stone', at: rank => percent(mixedNodeStoneChancePercent(rank)) },
  rockhound: { what: 'chance of a bonus fragment', at: rank => percent(MINING_ROCK_BONUS_PERCENT + rank) },
  master_angler: { what: 'until a fish bites', at: rank => seconds(Number(fishingCastTicks(rank))) },
  master_forester: { what: 'chance of double wood', at: rank => percent(MASTER_FORESTER_DOUBLE_WOOD_BPS * rank / 100) },
  animal_friend: { what: 'animals that follow you', at: rank => some(rank, String) },
  herd_keeper: { what: 'wool or feathers a day', at: rank => some(animalProduceQuantity({ herdKeeper: rank }), String) },
  hive_keeper: { what: 'honeycomb at a time', at: rank => String(wildHiveHoneycombs(1_000_000, { hiveKeeper: rank }).combs) },
};
/** Values of the spells, with the ranks the player already has in their other skills. */
function spellValue(node: SkillNodeDefinition, ranks: Readonly<Record<string, number>>): SkillValue | null {
  const [, spell, part] = /^magic_(fire|rain|wisp)_(mastery|refund|tempo|recovery)$/u.exec(node.id) ?? []; if (!spell || !part) return null;
  const own = (name: string) => ranks[`magic_${spell}_${name}`] ?? 0, kind = spell as 'fire' | 'rain' | 'wisp';
  const at = (rank: number) => magicSpellEffects(kind, { mastery: own('mastery'), refund: own('refund'), tempo: own('tempo'), recovery: own('recovery'), [part]: rank });
  if (part === 'refund') return { what: 'Mana back per cast', at: rank => some(at(rank).refundCenti, value => number(value / 100)) };
  if (part === 'recovery') return { what: 'until you move again', at: rank => seconds(at(rank).recoveryTicks) };
  if (spell === 'wisp') return { what: 'your light lasts', at: rank => seconds(at(rank).lightTicks) };
  if (spell === 'rain' && part === 'tempo') return { what: 'how far the rain flies in a second', at: rank => tiles(at(rank).speed * AUTHORITY_HZ / 16) };
  if (spell === 'fire' && part === 'mastery') return { what: 'more Firebolt damage', at: rank => some(at(rank).damageCenti, value => `+${number(value / 100)}`) };
  return { what: 'wait between casts', at: rank => seconds(at(rank).cooldown) };
}
/** Skills that show what is far away carry their reach in the data; the first rank grows from the reach of the skill before. */
function reachValue(node: SkillNodeDefinition, nodes: readonly SkillNodeDefinition[]): SkillValue | null {
  const { buriedOreDetectionRadiusTiles: buried, minimapRadiusTiles: map, minimapResources } = node.passive ?? {};
  if (buried !== undefined) { const before = Math.max(0, ...(node.prerequisites ?? []).map(id => nodes.find(entry => entry.id === id)?.passive?.buriedOreDetectionRadiusTiles ?? 0)); return { what: 'buried ore sensed within', at: rank => some(rank > 0 ? buried : before, tiles) }; }
  if (map !== undefined) return { what: minimapResources?.includes('fish_pool') ? 'fish on the minimap within' : 'ore on the minimap within', at: rank => some(rank > 0 ? map : 0, tiles) };
  return null;
}

/** The value of a skill at each rank, or null when the game has no number for it: the window then shows its description. */
export function skillValueOf(node: SkillNodeDefinition, { ranks, nodes }: SkillValueContext): SkillValue | null {
  if (node.root) return null;
  const effect = node.effectsPerRank?.[0];
  return RULES[node.id] ?? spellValue(node, ranks) ?? reachValue(node, nodes) ?? (effect ? effectValue(effect) : null);
}
