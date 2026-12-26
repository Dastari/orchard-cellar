import type { CropDefinition, FarmingSkillEffects, SkillNodeDefinition, SkillRankEffect, SpellKind, TrainedSpellNumber } from '@orchard/sim';
import { BASE_CRITICAL_CHANCE_BASIS_POINTS } from '@orchard/sim/combat';
import { PERFECT_VOLLEY_CHANCE_PERCENT, PIERCING_FLIGHT_TICKS, PIERCING_SPEED_PIXELS_PER_TICK, POWER_SWING_DAMAGE_PERCENT, SHIELD_DISCIPLINE_DRAIN_PERCENT, resolveBowVolley } from '@orchard/sim/combat-skills';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { CROP_WATERING_TICKS } from '@orchard/sim/crops';
import { CAVE_WHISPERER_TILES, DEEP_POCKETS_SLOTS, FIELD_NOTES_PERCENT, KEEN_SENSES_TILES, NIGHT_EYES_PERCENT, PATHFINDER_PERCENT } from '@orchard/sim/explorer-skills';
import {
  BOUNTIFUL_HARVEST_CHANCE_BPS, GREEN_THUMB_YIELD_BPS, MASTER_FORESTER_DOUBLE_WOOD_BPS, SEED_SAVER_CHANCE_BPS,
  animalProduceQuantity, farmingBarrelTicks, farmingCropDefinition, farmingHarvestReward, wildHiveHoneycombs,
} from '@orchard/sim/farming-skills';
import { fishingCastTicks } from '@orchard/sim/fishing';
import { fruitSeedChanceBps } from '@orchard/sim/fruit-seeds';
import { ENGINEER_BOOST_TICKS, STEAM_RESERVE_TICKS, beltRate, cleanPourPercent, cooperedBatch, fireRates, powerNeed, stacksPerStop, strokeWork, wheelPower } from '@orchard/sim/industry-skills';
import { spellBook, spellNumbers, spellTrainedBy, type SpellNumbers } from '@orchard/sim/spell-book';
import { MINING_ROCK_BONUS_PERCENT, miningHitsUntilYield, mixedNodeStoneChancePercent } from '@orchard/sim/mining';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { HORSEMANSHIP_PERCENT, HUNTERS_STRIDE_PERCENT, SOFT_STEP_PERCENT } from '@orchard/sim/travel-pace';
import { COAST_PILOT_TILES, LANTERN_WATCH_TILES, SAIL_TRIM_PERCENT, SEA_LEGS_PERCENT, STOWAGE_STACKS } from '@orchard/sim/sailing-skills';

/** What a skill gives at a rank, from the rules the game itself runs on. `what` names the thing, `at` words its value. */
export interface SkillValue { readonly what: string; readonly at: (rank: number) => string }
/** The ranks of the player, for values that several skills raise together, and the skills of the data, for what they build on. */
export interface SkillValueContext { readonly ranks: Readonly<Record<string, number>>; readonly nodes: readonly SkillNodeDefinition[] }

const number = (value: number): string => String(Math.round(value * 100) / 100);
const percent = (value: number): string => `${number(value)}%`;
const seconds = (ticks: number): string => `${number(ticks / AUTHORITY_HZ)} s`;
const minutes = (ticks: number): string => `${number(ticks / AUTHORITY_HZ / 60)} min`;
/** What a skill switches on: a word for before and one for after. */
const opens = (what: string, before: string, after: string): SkillValue => ({ what, at: rank => rank > 0 ? after : before });
const some = (value: number, word: (value: number) => string): string => value > 0 ? word(value) : 'none';
const tiles = (count: number): string => `${number(count)} tile${count === 1 ? '' : 's'}`;

const CONTEXT_WORDS: Readonly<Record<string, string>> = { weapon: 'Vigour per attack', farming: 'Vigour, hoe and can', mining: 'Vigour, pick and shovel', fishing: 'Vigour, rod', woodcutting: 'Vigour, axe' };
/** A share of the untrained value: 100% is what everybody has. */
const TARGET_WORDS: Readonly<Record<string, string>> = { attackPower: 'sword damage', rangedPower: 'arrow damage', bowDrawTime: 'time to a full draw', swingSpeed: 'time between swings', maxHealth: 'your Health', maxMana: 'all your Mana', sprintSpeed: 'running speed', sprintVigourCost: 'Vigour to run', vigourRegen: 'Vigour regained' };
function effectValue(effect: SkillRankEffect): SkillValue | null {
  if (effect.target === 'criticalChance') return { what: 'chance of a critical hit', at: rank => percent(BASE_CRITICAL_CHANCE_BASIS_POINTS * (10_000 + effect.value * rank) / 1_000_000) };
  const what = effect.target === 'toolVigourCost' ? CONTEXT_WORDS[effect.context] : TARGET_WORDS[effect.target];
  return what === undefined ? null : { what, at: rank => percent(100 + effect.value * rank / 100) };
}
const farming = (ranks: Partial<FarmingSkillEffects>): FarmingSkillEffects => ({ greenThumb: 0, seedSaver: 0, orchardSeedSaver: 0, bountifulHarvest: 0, tenderHand: 0, masterGrower: false, barreling: 0, harvestFestival: false, soilWhisperer: false,
  grafting: false, masterAngler: 0, masterForester: 0, animalFriend: 0, herdKeeper: 0, beekeeping: false, hiveKeeper: 0, ...ranks });
const volley = (skills: { readonly multishot: boolean; readonly perfectVolley: boolean }) => resolveBowVolley({ chargeMs: 1_000, skills, ammunition: 3, affordsMultishot: true, seedParts: ['skill window'] });

/** The most sword damage the rhythm of the Blade Dancer adds, from its effect in the content. */
function bladeRhythm(): number {
  const effect = bootstrapContentRegistry().effects.get('effect:blade_rhythm');
  return (effect?.modifiers?.[0]?.value ?? 0) * (effect?.maxStacks ?? 1) / 100;
}

/** The skills whose effect is a rule and not a stat. Every number comes from the rule itself; a skill that only switches something on
 * says in a word what is there before and after. */
const RULES: Readonly<Record<string, SkillValue>> = {
  weapon_arts: opens('the special blow of a weapon', 'not yours', 'on Y'),
  power_swing: { what: 'damage after a rest', at: rank => percent(rank > 0 ? POWER_SWING_DAMAGE_PERCENT : 100) },
  shield_discipline: { what: 'Vigour to guard', at: rank => percent(rank > 0 ? SHIELD_DISCIPLINE_DRAIN_PERCENT : 100) },
  piercing_shot: { what: 'the arrow flies on', at: rank => some(rank, () => tiles(Math.round(PIERCING_FLIGHT_TICKS * PIERCING_SPEED_PIXELS_PER_TICK / 16))) },
  multishot: { what: 'arrows per full draw', at: rank => String(volley({ multishot: rank > 0, perfectVolley: false }).arrows.length) },
  perfect_volley: { what: 'chance of five arrows', at: rank => some(rank, () => percent(PERFECT_VOLLEY_CHANCE_PERCENT)) },
  blade_dancer: { what: 'most extra damage in a rhythm', at: rank => some(rank, () => `+${percent(bladeRhythm())}`) },
  hunters_stride: { what: 'speed on foot', at: rank => percent(100 + HUNTERS_STRIDE_PERCENT * rank) },
  soft_step: { what: 'speed when low', at: rank => percent(100 + SOFT_STEP_PERCENT * rank) },
  horsemanship: { what: 'speed of your horse', at: rank => percent(100 + HORSEMANSHIP_PERCENT * rank) },
  steeplechase: opens('your horse over obstacles', 'stops', 'jumps'),
  cartographer: opens('your place on the minimap', 'hidden', 'shown'),
  keen_senses: { what: 'entrances shown within', at: rank => some(rank, () => tiles(KEEN_SENSES_TILES * rank)) },
  pathfinder: { what: 'speed on roads', at: rank => percent(100 + PATHFINDER_PERCENT * rank) },
  surefooted: { what: 'gap you can jump', at: rank => some(rank, tiles) },
  cliff_climber: { what: 'cliff you can climb', at: rank => some(rank, count => `${count} level${count === 1 ? '' : 's'}`) },
  night_eyes: { what: 'darkness you see', at: rank => percent(100 - NIGHT_EYES_PERCENT * rank) },
  cave_whisperer: { what: 'way in or out sensed within', at: rank => some(rank, () => tiles(CAVE_WHISPERER_TILES)) },
  field_notes: { what: 'experience for new places', at: rank => percent(100 + FIELD_NOTES_PERCENT * rank) },
  deep_pockets: { what: 'more backpack slots', at: rank => some(rank, () => `+${DEEP_POCKETS_SLOTS * rank}`) },
  soil_whisperer: opens('growth and water of a crop', 'stage only', 'exact'),
  sprinkler_engineering: opens('sprinklers in the shop', 'not for you', 'for sale'),
  greenhouse_charter: opens('building a greenhouse', 'locked', 'open'),
  master_grower: opens('crops in their dormant season', 'rest', 'grow'),
  prospector: opens('what a vein will yield', 'hidden', 'shown'),
  mother_lode: { what: 'extra from a rich pure vein', at: rank => some(rank, count => `+${count}`) },
  stable_hand: opens('riding a horse', 'no', 'yes'),
  ore_identification: opens('kind of a buried ore', 'unknown', 'shown'),
  green_thumb: { what: 'crop yield', at: rank => percent(100 + GREEN_THUMB_YIELD_BPS * rank / 100) },
  seed_saver: { what: 'chance of a seed', at: rank => percent(SEED_SAVER_CHANCE_BPS * rank / 100) },
  bountiful_harvest: { what: 'chance of an extra bundle', at: rank => percent(BOUNTIFUL_HARVEST_CHANCE_BPS * rank / 100) },
  tender_hand: { what: 'watering lasts', at: rank => percent(Number(farmingCropDefinition({} as CropDefinition, farming({ tenderHand: rank })).wateringTicks) * 100 / Number(CROP_WATERING_TICKS)) },
  grafting: { what: 'more for every second fruit', at: rank => some(Number(rank > 0), more => `+${more}`) },
  barreling: { what: 'preserving speed', at: rank => percent(12_000 * 100 / Number(farmingBarrelTicks(12_000n, rank))) },
  harvest_festival: { what: 'first harvest every 15 min', at: rank => percent(farmingHarvestReward(100, farming({ harvestFestival: rank > 0 }), 0, true).quantity) },
  orchard_seed_saver: { what: 'chance of a tree seed', at: rank => percent(fruitSeedChanceBps(rank) / 100) },
  efficient_strikes: { what: 'strikes for a payout', at: rank => String(miningHitsUntilYield(0, rank)) },
  ore_dressing: { what: 'chance of plain stone', at: rank => percent(mixedNodeStoneChancePercent(rank)) },
  rockhound: { what: 'chance of a bonus fragment', at: rank => percent(MINING_ROCK_BONUS_PERCENT + rank) },
  master_angler: { what: 'until a fish bites', at: rank => seconds(Number(fishingCastTicks(rank))) },
  master_forester: { what: 'chance of double wood', at: rank => percent(MASTER_FORESTER_DOUBLE_WOOD_BPS * rank / 100) },
  animal_friend: { what: 'animals that follow you', at: rank => some(rank, String) },
  herd_keeper: { what: 'wool or feathers every 15 min', at: rank => some(animalProduceQuantity({ herdKeeper: rank }), String) },
  hive_keeper: { what: 'honeycomb at a time', at: rank => String(wildHiveHoneycombs(1_000_000, { hiveKeeper: rank }).combs) },
  ind_belt: { what: 'goods on a belt in a minute', at: rank => percent(beltRate(100, { belt: rank })) },
  ind_crank: { what: 'speed of work by hand', at: rank => percent(strokeWork(100, { crank: rank })) },
  ind_wind: { what: 'power of a waterwheel', at: rank => percent(wheelPower(100, { wind: rank })) },
  ind_stoker: { what: 'fuel lasts', at: rank => percent(fireRates('furnace', { bellows: 0, stoker: rank }).fuelPermille / 10) },
  ind_bellows: { what: 'furnace speed', at: rank => percent(fireRates('furnace', { bellows: rank, stoker: 0 }).speedPermille / 10) },
  ind_pour: { what: 'chance that a bar costs no ore', at: rank => percent(cleanPourPercent(rank)) },
  ind_cooper: { what: 'room in your barrels', at: rank => percent(cooperedBatch(100, rank)) },
  ind_gears: { what: 'turning power a machine needs', at: rank => percent(powerNeed(100, { gears: rank })) },
  ind_steam: { what: 'steam kept when the fire is out', at: rank => some(rank, () => minutes(STEAM_RESERVE_TICKS)) },
  ind_timetable: { what: 'stacks a wagon moves at a stop', at: rank => String(stacksPerStop({ timetable: rank })) },
  ind_engineer: { what: 'double speed, every 15 min', at: rank => some(rank, () => minutes(ENGINEER_BOOST_TICKS)) },
  ind_eye: opens('how a machine is doing', 'open it', 'at a glance'),
  ind_flow: opens('what belts and shafts carry', 'hidden', 'shown'),
  magic_ways_hearth: opens('the way home', 'on foot', 'in 8 s'),
  magic_ways_mark: opens('journeys a stone holds', 'none', '10'),
  magic_ways_portal: opens('the way to a lodestone', 'alone', 'for 8 people'),
  sail_legs: { what: 'speed of every boat', at: rank => percent(100 + SEA_LEGS_PERCENT * rank) },
  sail_trim: { what: 'sloop speed in a side wind', at: rank => percent(100 + SAIL_TRIM_PERCENT * rank) },
  sail_pilot: { what: 'shallows and reefs shown within', at: rank => some(rank, () => tiles(COAST_PILOT_TILES)) },
  sail_stowage: { what: 'more stacks in a hold', at: rank => some(rank, () => `+${STOWAGE_STACKS * rank}`) },
  sail_lantern: { what: 'farther light at sea', at: rank => some(rank, () => `+${tiles(LANTERN_WATCH_TILES * rank)}`) },
};
/** How each number of a spell reads. `gain`: only what the training adds is told. */
const SPELL_WORDS: Readonly<Partial<Record<TrainedSpellNumber, { readonly what: (spell: string) => string; readonly gain?: true; readonly word: (value: number) => string }>>> = {
  refundCenti: { what: () => 'Mana back per cast', gain: true, word: value => number(value / 100) },
  recoveryTicks: { what: () => 'until you move again', word: seconds },
  cooldownTicks: { what: () => 'wait between casts', word: seconds },
  durationTicks: { what: spell => `your ${spell} lasts`, word: seconds },
  speed: { what: spell => `how far ${spell} flies in a second`, word: value => tiles(value * AUTHORITY_HZ / 16) },
  targets: { what: spell => `more strikes of ${spell}`, gain: true, word: value => `+${number(value)}` },
  damageCenti: { what: spell => `more ${spell} damage`, gain: true, word: value => `+${number(value / 100)}` },
};
/** What the skill that teaches a spell shows: the spell itself, with the Intellect everybody starts with. */
const STARTING_INTELLECT = 10, WOOD_FUEL_TICKS = 6_000;
const TAUGHT_WORDS: Readonly<Partial<Record<TrainedSpellNumber, { readonly what: string; readonly word: (numbers: SpellNumbers) => string }>>> = {
  damageCenti: { what: 'damage', word: spell => number((spell.damageCenti + spell.damagePerIntCenti * STARTING_INTELLECT) / 100) },
  healCenti: { what: 'Health given back', word: spell => number(spell.healCenti / 100) },
  holdTicks: { what: 'held in place', word: spell => seconds(spell.holdTicks) },
  jarTicks: { what: 'a machine runs', word: spell => seconds(spell.jarTicks) },
  pushTiles: { what: 'thrown back', word: spell => tiles(spell.pushTiles) },
  range: { what: 'as far as', word: spell => tiles(Math.floor(spell.range / 16)) },
  fuelTicks: { what: 'as fuel, each cast', word: spell => spell.fuelTicks >= WOOD_FUEL_TICKS ? 'a Wood' : 'a Plank' },
};
const TARGETS_WORDS: Readonly<Partial<Record<SpellKind, { readonly what: string; readonly first: number }>>> = { arc: { what: 'enemies it can jump to', first: 1 }, growth: { what: 'crops for one cast', first: 0 }, storm: { what: 'stones in one cast', first: 0 } };
/** Skills that change a share of a number in every spell of a road. */
const SHARE_WORDS: Readonly<Partial<Record<TrainedSpellNumber, string>>> = { cooldownTicks: 'wait between Fire or Storm spells', manaCenti: 'Mana for Rain spells' };
/** Values of the spells, with the ranks the player already has in their other skills. */
function spellValue(node: SkillNodeDefinition, { ranks, nodes }: SkillValueContext): SkillValue | null {
  const [capability] = node.capabilities ?? [], trains = capability && spellTrainedBy(spellBook(bootstrapContentRegistry()), capability), words = trains && SPELL_WORDS[trains.number];
  if (!trains) {
    // A spell that no rank makes stronger: how far it reaches.
    const lesson = capability && [...spellBook(bootstrapContentRegistry()).spells.values()].find(spell => spell.learn.skill === capability && (spell.spellKind === 'ice' || spell.numbers.radiusTiles !== undefined));
    if (lesson?.spellKind === 'ice') return { what: 'water it freezes', at: rank => some(rank, () => tiles(lesson.numbers.targets!)) };
    return lesson ? { what: 'your crops within', at: rank => some(rank, () => tiles(lesson.numbers.radiusTiles!)) } : null;
  }
  const { row, number: name, training } = trains, share = training.percent?.[name];
  if (share !== undefined) { const what = SHARE_WORDS[name]; return what === undefined ? null : { what, at: rank => percent(100 + share * rank) }; }
  if (training.above !== undefined) {
    const aims = name === 'targets' ? TARGETS_WORDS[row.spellKind] : undefined, taught = aims ? { what: aims.what, word: (numbers: SpellNumbers) => String(numbers.targets - aims.first) } : TAUGHT_WORDS[name];
    return taught ? { what: row.spellKind === 'ward' && name === 'healCenti' ? 'damage it takes' : taught.what, at: rank => some(rank, () => taught.word(spellNumbers(row, new Map([[capability!, rank]])))) } : null;
  }
  if (!words) return null;
  const others = new Map(nodes.flatMap(entry => (entry.capabilities ?? []).map(name => [name as string, ranks[entry.id] ?? 0])));
  const at = (rank: number) => spellNumbers(trains.row, new Map(others).set(capability, rank))[trains.number];
  return { what: words.what(trains.row.name), at: rank => words.gain ? some(at(rank) - at(0), words.word) : words.word(at(rank)) };
}
/** Skills that show what is far away carry their reach in the data; the first rank grows from the reach of the skill before. */
function reachValue(node: SkillNodeDefinition, nodes: readonly SkillNodeDefinition[]): SkillValue | null {
  const { buriedOreDetectionRadiusTiles: buried, minimapRadiusTiles: map, minimapResources } = node.passive ?? {};
  if (buried !== undefined) { const before = Math.max(0, ...(node.prerequisites ?? []).map(id => nodes.find(entry => entry.id === id)?.passive?.buriedOreDetectionRadiusTiles ?? 0)); return { what: 'buried ore sensed within', at: rank => some(rank > 0 ? buried : before, tiles) }; }
  if (map !== undefined) return { what: minimapResources?.includes('fish_pool') ? 'fish on the minimap within' : 'ore on the minimap within', at: rank => some(rank > 0 ? map : 0, tiles) };
  return null;
}

/** Skills of the trades change work at a bench by a share the data gives. */
function benchValue(node: SkillNodeDefinition): SkillValue | null {
  const effect = node.benchEffects?.[0]; if (!effect) return null;
  if (effect.kind === 'faster') return { what: 'time a piece takes', at: rank => percent(100 - effect.percentPerRank * rank) };
  if (effect.kind === 'bright') return { what: 'time metal stays bright', at: rank => percent(100 + effect.percentPerRank * rank) };
  if (effect.kind === 'blows') return { what: 'blows a piece needs', at: rank => percent(100 - effect.percentPerRank * rank) };
  return { what: effect.kind === 'extra' ? 'chance of one more' : 'chance to save material', at: rank => some(rank, () => percent(effect.percentPerRank * rank)) };
}

/** The value of a skill at each rank, or null when the game has no number for it: the window then shows its description. */
export function skillValueOf(node: SkillNodeDefinition, { ranks, nodes }: SkillValueContext): SkillValue | null {
  if (node.root) return null;
  // The first comb a wild hive gives, with the ranks the player has for more of them.
  if (node.id === 'beekeeping') return { what: 'honeycomb from a wild hive', at: rank => some(rank, () => String(wildHiveHoneycombs(1_000_000, { hiveKeeper: ranks['hive_keeper'] ?? 0 }).combs)) };
  const effect = node.effectsPerRank?.[0];
  return RULES[node.id] ?? spellValue(node, { ranks, nodes }) ?? reachValue(node, nodes) ?? benchValue(node) ?? (effect ? effectValue(effect) : null);
}
