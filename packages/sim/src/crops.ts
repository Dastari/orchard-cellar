import { calendarAt, calendarTicksIn, realTicksWhile, tickAtCalendar, type CalendarLead } from './calendar-pace.js';
import { BOOTSTRAP_COMPILED_CONTENT } from './content/bootstrap-projection.js';
import {
  AUTHORITY_TICKS_PER_DAY,
  DAYS_PER_SEASON,
  LEGACY_AUTHORITY_TICKS_PER_DAY,
  LEGACY_DAYS_PER_SEASON,
  REAL_QUARTER_TICKS,
} from './time.js';

export const CROP_STAGE_COUNT = 4;
export const CROP_WATERING_TICKS = BigInt(REAL_QUARTER_TICKS);
export const EMPTY_TOPSIDE_SOIL_DECAY_DAYS = 7;
/** An hour and three quarters of real time (seven real quarters). */
export const EMPTY_TOPSIDE_SOIL_DECAY_TICKS = BigInt(REAL_QUARTER_TICKS * EMPTY_TOPSIDE_SOIL_DECAY_DAYS);

/** Crop identifiers are authored data. This deliberately remains a generic
 * string so adding a reviewed crop never requires rebuilding a literal union. */
export type CropKind = string;
export type CropSeedKind = string;

export type CropLight = 'night' | 'dark';

export interface CropDefinition {
  readonly kind: string;
  readonly displayName: string;
  readonly seedItemKind: string;
  readonly harvestItemKind: string;
  readonly assetKey: string;
  readonly signAssetKey?: string;
  readonly growthTicks: bigint;
  readonly harvestQuantity: number;
  readonly seedBuyPriceBronze: number;
  readonly harvestSellPriceBronze: number;
  /** Quest crops may explicitly ignore the ordinary winter dormancy window. */
  readonly seasonless?: boolean;
  /** `night`: grows only while the moon is up. `dark`: planted only in a cellar. */
  readonly grows?: CropLight;
  readonly wateringTicks?: bigint;
  readonly tags?: readonly string[];
}

/** The compiled projection preserves authored source-sheet order. Definitions
 * tagged as quest-only, the herbs for spells and the crops of the far lands remain available to runtime lookup
 * without entering the standard merchant/art compatibility catalogue. */
const BOOTSTRAP_CROPS = BOOTSTRAP_COMPILED_CONTENT.crops;
export const AUTHORED_CROP_DEFINITIONS: readonly CropDefinition[] = BOOTSTRAP_CROPS;
export const CROP_DEFINITIONS: readonly CropDefinition[] = Object.freeze(
  BOOTSTRAP_CROPS.filter((definition) => !definition.tags?.some((tag) => tag === 'crop.quest' || tag === 'crop.herb' || tag === 'crop.far')),
);
/** Bootstrap-only compatibility projection. Live authority must resolve crops
 * from its active ContentRegistry via runtimeCropDefinition*. */
export const CROP_KINDS: readonly string[] = Object.freeze(
  CROP_DEFINITIONS.map(({ kind }) => kind),
);

const AUTHORED_CROP_BY_KIND = new Map<string, CropDefinition>(
  AUTHORED_CROP_DEFINITIONS.map((definition) => [definition.kind, definition]),
);
const AUTHORED_CROP_BY_SEED = new Map<string, CropDefinition>(
  AUTHORED_CROP_DEFINITIONS.map((definition) => [definition.seedItemKind, definition]),
);
const STANDARD_CROP_BY_KIND = new Map<string, CropDefinition>(
  CROP_DEFINITIONS.map((definition) => [definition.kind, definition]),
);
const STANDARD_CROP_BY_SEED = new Map<string, CropDefinition>(
  CROP_DEFINITIONS.map((definition) => [definition.seedItemKind, definition]),
);

export function cropDefinition(kind: string): CropDefinition | null {
  return AUTHORED_CROP_BY_KIND.get(kind) ?? null;
}

export function cropDefinitionForSeed(itemKind: string): CropDefinition | null {
  return AUTHORED_CROP_BY_SEED.get(itemKind) ?? null;
}

export function cropStoredKindForSeed(_itemKind: string, definition: CropDefinition): string {
  return definition.kind;
}

export function isCropKind(kind: string): kind is CropKind {
  return STANDARD_CROP_BY_KIND.has(kind);
}

export function isCropSeedKind(kind: string): kind is CropSeedKind {
  return STANDARD_CROP_BY_SEED.has(kind);
}

export interface CropGrowthSnapshot {
  readonly growthTicks: bigint;
  readonly remainingTicks: bigint;
  readonly progress: number;
  readonly stage: number;
  readonly mature: boolean;
  readonly watered: boolean;
  readonly wateredUntilTick: bigint;
  readonly inSeason: boolean;
  /** A night crop by day: it keeps what it has and waits. */
  readonly asleep: boolean;
  /** Winter, but under straw: it grows at half speed. */
  readonly slowed: boolean;
}

const CROP_ACTIVE_SEASON_TICKS = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON * 3);
const CROP_YEAR_TICKS = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON * 4);

const isCropWinter = (calendarTick: bigint): boolean => (calendarTick > 0n ? calendarTick : 0n) % CROP_YEAR_TICKS >= CROP_ACTIVE_SEASON_TICKS;

function activeSeasonTicksBefore(tick: bigint): bigint {
  const safe = tick > 0n ? tick : 0n;
  const years = safe / CROP_YEAR_TICKS;
  const withinYear = safe % CROP_YEAR_TICKS;
  return years * CROP_ACTIVE_SEASON_TICKS
    + (withinYear < CROP_ACTIVE_SEASON_TICKS ? withinYear : CROP_ACTIVE_SEASON_TICKS);
}

/** The moon is up from 21:00 to 5:00, in every season. A game day begins at 6:00. */
const MOON_RISES = BigInt(AUTHORITY_TICKS_PER_DAY * 15 / 24), MOON_SETS = BigInt(AUTHORITY_TICKS_PER_DAY * 23 / 24);
const DAY_TICKS = BigInt(AUTHORITY_TICKS_PER_DAY);
/** The part of a game day in which a night crop grows. */
export const MOONLIT_TICKS_PER_DAY = MOON_SETS - MOON_RISES;

export function moonIsUpAt(calendarTick: bigint): boolean {
  const within = (calendarTick > 0n ? calendarTick : 0n) % DAY_TICKS;
  return within >= MOON_RISES && within < MOON_SETS;
}

function moonlitTicksBefore(calendarTick: bigint): bigint {
  const safe = calendarTick > 0n ? calendarTick : 0n, within = safe % DAY_TICKS;
  return safe / DAY_TICKS * MOONLIT_TICKS_PER_DAY
    + (within <= MOON_RISES ? 0n : (within < MOON_SETS ? within : MOON_SETS) - MOON_RISES);
}

/** How long it takes from a calendar tick until so much moonlight has passed. */
export function ticksUntilMoonlit(calendarTick: bigint, moonlitTicks: bigint): bigint {
  if (moonlitTicks <= 0n) return 0n;
  const from = calendarTick > 0n ? calendarTick : 0n, target = moonlitTicksBefore(from) + moonlitTicks;
  const nights = (target - 1n) / MOONLIT_TICKS_PER_DAY;
  return nights * DAY_TICKS + MOON_RISES + target - nights * MOONLIT_TICKS_PER_DAY - from;
}

/** How long it takes in real ticks until a night crop has had so many of them by moonlight, at any length of the day. */
export function realTicksUntilMoonlit(lead: CalendarLead, tick: bigint, moonlitTicks: bigint): bigint {
  if (moonlitTicks <= 0n) return 0n;
  const calendarTick = calendarAt(lead, tick);
  return tickAtCalendar(lead, calendarTick + ticksUntilMoonlit(calendarTick, calendarTicksIn(lead, moonlitTicks))) - tick;
}

/** Why a seed cannot go into the ground here; null when it can. A fruit tree has no crop definition. */
export function cropPlantingRefusal(definition: Pick<CropDefinition, 'grows'> | null, underground: boolean): 'crop_needs_daylight' | 'crop_needs_darkness' | null {
  const dark = definition?.grows === 'dark';
  return dark === underground ? null : dark ? 'crop_needs_darkness' : 'crop_needs_daylight';
}

/** What keeps a crop going in winter: `true` under glass or in a cellar, where there is none; `straw` over an open bed, where it
 * grows at half speed; `false` where it sleeps until spring. */
export type WinterCover = boolean | 'straw';
/** `strawAtTick`: when the bed was covered, 0 for a bare one. The straw lies until the crop is gone. */
export const winterCover = (greenhouseProtected: boolean, crop: { readonly strawAtTick?: bigint } | undefined): WinterCover =>
  greenhouseProtected || ((crop?.strawAtTick ?? 0n) > 0n && 'straw');

/** Why straw over this bed would be wasted; null when it helps. */
export function strawRefusal(definition: Pick<CropDefinition, 'seasonless' | 'grows'>, crop: { readonly strawAtTick?: bigint }, greenhouseProtected: boolean, mature: boolean):
'bed_already_covered' | 'crop_already_mature' | 'crop_needs_no_straw' | null {
  if (winterCover(false, crop) === 'straw') return 'bed_already_covered';
  if (mature) return 'crop_already_mature';
  return greenhouseProtected || definition.seasonless === true || definition.grows === 'dark' ? 'crop_needs_no_straw' : null;
}

/** Spring through autumn are the broad outdoor growing window. This prefix
 * calculation remains O(1) even when a reconnect spans many game years. */
export function cropSeasonalGrowthBetween(
  fromCalendarTick: bigint,
  toCalendarTick: bigint,
  greenhouseProtected: WinterCover = false,
  nightOnly = false,
): bigint {
  if (toCalendarTick <= fromCalendarTick) return 0n;
  const grown = growingTicksBefore(greenhouseProtected, nightOnly);
  return grown(toCalendarTick) - grown(fromCalendarTick);
}
/** The growing seasons are whole days, so the nights in them keep their place. */
const growingTicksBefore = (cover: WinterCover, nightOnly: boolean) => (tick: bigint): bigint => {
  const lit = (at: bigint) => nightOnly ? moonlitTicksBefore(at) : at;
  if (cover === true) return lit(tick);
  const active = lit(activeSeasonTicksBefore(tick));
  // Under straw the winter counts half, night for night.
  return cover === 'straw' ? active + (lit(tick > 0n ? tick : 0n) - active) / 2n : active;
};
/** The real time between two moments in which a crop could grow. Crops grow by the real clock; the calendar only says when. */
export function cropGrowingTimeBetween(lead: CalendarLead, fromTick: bigint, toTick: bigint, greenhouseProtected: WinterCover = false, nightOnly = false): bigint {
  return greenhouseProtected === true && !nightOnly && typeof lead !== 'bigint' ? (toTick > fromTick ? toTick - fromTick : 0n)
    : realTicksWhile(lead, fromTick, toTick, growingTicksBefore(greenhouseProtected, nightOnly));
}

const LEGACY_DAY_TICKS = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY);
const LEGACY_ACTIVE_SEASON_TICKS = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY * LEGACY_DAYS_PER_SEASON * 3);
const LEGACY_YEAR_TICKS = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY * LEGACY_DAYS_PER_SEASON * 4);
const LEGACY_MOON_RISES = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY * 15 / 24);
const LEGACY_MOON_SETS = BigInt(LEGACY_AUTHORITY_TICKS_PER_DAY * 23 / 24);
const LEGACY_MOONLIT_TICKS_PER_DAY = LEGACY_MOON_SETS - LEGACY_MOON_RISES;

function legacyActiveSeasonTicksBefore(tick: bigint): bigint {
  const safe = tick > 0n ? tick : 0n;
  const years = safe / LEGACY_YEAR_TICKS;
  const withinYear = safe % LEGACY_YEAR_TICKS;
  return years * LEGACY_ACTIVE_SEASON_TICKS
    + (withinYear < LEGACY_ACTIVE_SEASON_TICKS ? withinYear : LEGACY_ACTIVE_SEASON_TICKS);
}

function legacyMoonlitTicksBefore(calendarTick: bigint): bigint {
  const safe = calendarTick > 0n ? calendarTick : 0n;
  const within = safe % LEGACY_DAY_TICKS;
  return safe / LEGACY_DAY_TICKS * LEGACY_MOONLIT_TICKS_PER_DAY
    + (within <= LEGACY_MOON_RISES ? 0n : (within < LEGACY_MOON_SETS ? within : LEGACY_MOON_SETS) - LEGACY_MOON_RISES);
}

/** Legacy 15-minute / 7-day-season growth settlement, used once at cutover so crops bank exact pre-World-D4 growth
 * before the calendar switches to 46-minute days and 3-day seasons. */
export function legacyCropGrowthAt(
  definition: CropDefinition,
  storedGrowthTicks: bigint,
  growthUpdatedAtTick: bigint,
  wateredAtTick: bigint,
  currentTick: bigint,
  hasBeenWatered = true,
  automaticallyWatered = false,
  calendarOffsetTicks = 0n,
  greenhouseProtected = false,
): bigint {
  const growthStart = automaticallyWatered
    ? growthUpdatedAtTick
    : growthUpdatedAtTick > wateredAtTick ? growthUpdatedAtTick : wateredAtTick;
  const wateredUntil = wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS);
  const growthEnd = automaticallyWatered
    ? currentTick
    : currentTick < wateredUntil ? currentTick : wateredUntil;
  const seasonProtected = greenhouseProtected || definition.seasonless === true;
  if (!(automaticallyWatered || hasBeenWatered) || growthEnd <= growthStart) {
    return storedGrowthTicks < definition.growthTicks ? storedGrowthTicks : definition.growthTicks;
  }
  const grown = (tick: bigint) => {
    const active = seasonProtected ? tick : legacyActiveSeasonTicksBefore(tick);
    return definition.grows === 'night' ? legacyMoonlitTicksBefore(active) : active;
  };
  const accumulated = storedGrowthTicks + (grown(growthEnd + calendarOffsetTicks) - grown(growthStart + calendarOffsetTicks));
  return accumulated < definition.growthTicks ? accumulated : definition.growthTicks;
}

/** Adds only the overlap between an observation interval and the current
 * watering window. This keeps growth closed-form and requires no crop ticks. */
export function wateredGrowthBetween(
  fromTick: bigint,
  toTick: bigint,
  wateredAtTick: bigint,
  wateringTicks = CROP_WATERING_TICKS,
): bigint {
  if (toTick <= fromTick || wateringTicks <= 0n) return 0n;
  const start = fromTick > wateredAtTick ? fromTick : wateredAtTick;
  const wateredUntil = wateredAtTick + wateringTicks;
  const end = toTick < wateredUntil ? toTick : wateredUntil;
  return end > start ? end - start : 0n;
}

export function cropGrowthAt(
  definition: CropDefinition,
  storedGrowthTicks: bigint,
  growthUpdatedAtTick: bigint,
  wateredAtTick: bigint,
  currentTick: bigint,
  hasBeenWatered = true,
  automaticallyWatered = false,
  calendarOffsetTicks: CalendarLead = 0n,
  greenhouseProtected: WinterCover = false,
): CropGrowthSnapshot {
  const growthStart = automaticallyWatered
    ? growthUpdatedAtTick
    : growthUpdatedAtTick > wateredAtTick ? growthUpdatedAtTick : wateredAtTick;
  const wateredUntil = wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS);
  const growthEnd = automaticallyWatered
    ? currentTick
    : currentTick < wateredUntil ? currentTick : wateredUntil;
  const seasonProtected: WinterCover = definition.seasonless === true || greenhouseProtected;
  const intervalGrowth = (automaticallyWatered || hasBeenWatered) && growthEnd > growthStart
    ? cropGrowingTimeBetween(calendarOffsetTicks, growthStart, growthEnd, seasonProtected, definition.grows === 'night')
    : 0n;
  const accumulated = storedGrowthTicks + intervalGrowth, calendarTick = calendarAt(calendarOffsetTicks, currentTick);
  const growthTicks = accumulated < definition.growthTicks ? accumulated : definition.growthTicks;
  const remainingTicks = definition.growthTicks - growthTicks;
  const progress = definition.growthTicks === 0n
    ? 1
    : Number(growthTicks) / Number(definition.growthTicks);
  return {
    growthTicks,
    remainingTicks,
    progress,
    stage: Math.min(CROP_STAGE_COUNT - 1, Math.floor(progress * CROP_STAGE_COUNT)),
    mature: remainingTicks === 0n,
    watered: automaticallyWatered || (hasBeenWatered
      && currentTick >= wateredAtTick && currentTick < wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS)),
    wateredUntilTick: automaticallyWatered
      ? currentTick + (definition.wateringTicks ?? CROP_WATERING_TICKS)
      : wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS),
    inSeason: seasonProtected !== false || !isCropWinter(calendarTick),
    slowed: seasonProtected === 'straw' && isCropWinter(calendarTick),
    asleep: definition.grows === 'night' && !moonIsUpAt(calendarTick),
  };
}

/** True when a shower must top a tile up: it is dry, or its watering window
 * would lapse before the next weather sweep. Rain therefore writes only to the
 * tiles that would otherwise go thirsty mid-shower, not to every wet tile on
 * every sweep. */
export function rainWateringDue(
  soil: { readonly watered: boolean; readonly wateredAtTick: bigint },
  currentTick: bigint,
  sweepTicks: bigint,
  wateringTicks = CROP_WATERING_TICKS,
): boolean {
  return !soil.watered || soil.wateredAtTick + wateringTicks <= currentTick + sweepTicks;
}

/** Empty overworld soil gets a fresh grace period whenever it is tilled,
 * watered, or returned to an empty cultivated state after harvest. */
export function emptySoilDecayAtTick(
  tilledAtTick: bigint,
  wateredAtTick: bigint,
  decayTicks = EMPTY_TOPSIDE_SOIL_DECAY_TICKS,
): bigint {
  const lastTendedTick = tilledAtTick > wateredAtTick ? tilledAtTick : wateredAtTick;
  return lastTendedTick + decayTicks;
}

export function emptySoilDecayDue(
  currentTick: bigint,
  decayAtTick: bigint,
  cropOccupiesTile: boolean,
): boolean {
  return !cropOccupiesTile && currentTick >= decayAtTick;
}

function bootstrapItemDefinition(itemKind: string) {
  const definition = BOOTSTRAP_COMPILED_CONTENT.itemDefinitions[itemKind];
  if (definition === undefined) throw new Error(`bootstrap_crop_item_missing:${itemKind}`);
  return definition;
}

function bootstrapItemEconomy(itemKind: string) {
  const economy = BOOTSTRAP_COMPILED_CONTENT.itemEconomy[itemKind];
  if (economy === undefined) throw new Error(`bootstrap_crop_economy_missing:${itemKind}`);
  return economy;
}

/** Retained compatibility exports, now projected entirely from parsed item and
 * crop content rather than maintaining a second catalogue in TypeScript. */
export const CROP_SEED_ITEM_DEFINITIONS = Object.freeze(Object.fromEntries(
  CROP_DEFINITIONS.map(({ seedItemKind }) => [
    seedItemKind, bootstrapItemDefinition(seedItemKind),
  ]),
));

export const CROP_HARVEST_ITEM_DEFINITIONS = Object.freeze(Object.fromEntries(
  CROP_DEFINITIONS.map(({ harvestItemKind }) => [
    harvestItemKind, bootstrapItemDefinition(harvestItemKind),
  ]),
));

export const CROP_SEED_ECONOMY = Object.freeze(Object.fromEntries(
  CROP_DEFINITIONS.map(({ seedItemKind }) => [
    seedItemKind, bootstrapItemEconomy(seedItemKind),
  ]),
));

export const CROP_HARVEST_ECONOMY = Object.freeze(Object.fromEntries(
  CROP_DEFINITIONS.map(({ harvestItemKind }) => [
    harvestItemKind, bootstrapItemEconomy(harvestItemKind),
  ]),
));

/** From when growth counts that is written down now. A crop that was full already keeps the tick at which it was, so a
 * late picker is not told that it stood dry. */
export const ripeSince = (crop: { readonly growthTicks: bigint; readonly growthUpdatedAtTick: bigint }, full: bigint, tick: bigint): bigint =>
  crop.growthTicks >= full ? crop.growthUpdatedAtTick : tick;
