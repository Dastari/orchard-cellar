import { parseGearDefinition, type GearContentDefinition, type GearDefinitionId } from './gear-definition.js';
import { parsePlaceFields, type PlaceContentDefinition, type PlaceDefinitionId } from './place-definition.js';
import { parseDyeFields, type DyeContentDefinition, type DyeDefinitionId } from './dye-definition.js';
import { parseGearSetFields, type GearSetContentDefinition, type GearSetDefinitionId } from './gear-set-definition.js';
import { parseZoneFields, type ZoneContentDefinition, type ZoneDefinitionId } from './zone-definition.js';
import { parseGuildFields, type GuildContentDefinition, type GuildDefinitionId } from './guild-definition.js';
import { parseCombatAbilityFields, type CombatAbilityContentDefinition, type CombatAbilityDefinitionId } from './combat-ability-definition.js';
import { parseSeaFields, type SeaContentDefinition } from './sea-definition.js';
import { parseSpellFields, type SpellContentDefinition, type SpellDefinitionId } from './spell-definition.js';
import { parseSpellTrailFields, type SpellTrailContentDefinition, type SpellTrailDefinitionId } from './spell-trail-definition.js';
import { lockForces, parseWeaponKindFields, type WeaponKindContentDefinition, type WeaponKindDefinitionId } from './weapon-kind-definition.js';
import { parseMachineFields, type MachineContentDefinition, type MachineDefinitionId } from './machine-definition.js';
import { parseWorldRulesDefinition, type WorldRulesContentDefinition, type WorldRulesDefinitionId } from './world-rules-definition.js';
import { parsePrivateAreaDefinition, type PrivateAreaDefinition } from './private-area-definition.js';
import { parseTownLawDefinition, type TownLawDefinition, type TownLawDefinitionId } from './town-law-definition.js';
import { parseLandRulesDefinition, type LandRulesContentDefinition, type LandRulesDefinitionId } from './land-rules-definition.js';
import { parseRuleCatalogue, type RuleCatalogue } from '../rule-catalogue.js';
import { BALANCE_FIELD_METADATA, balanceTupleFields } from './balance-fields.js';
import { parseProgressionDefinition, type ProgressionContentDefinition, type ProgressionDefinitionId } from './progression-definition.js';
import { CONTENT_DEFINITION_ID_PATTERN as ID_PATTERN } from './definition-id.js';
export { definitionSlug } from './definition-id.js';
import { CONTAINER_SIZES, isContainerSize, type ContainerSize, type GoodsPart, type GoodsRule } from '../container-sizes.js';
import type { Modifier } from '../modifiers.js';
import { BLOWS, blowTotal, type BlowCounts } from '../smithing.js';
import {
  parseInteractionDefinition,
  parseObjectDefinition,
  type ObjectContentDefinition,
  type ObjectDefinitionId,
} from './object-definition.js';
import {
  parseFrameDefinition,
  type FrameContentDefinition,
  type FrameDefinitionId,
} from './frame-definition.js';
import type {
  LootCondition,
  LootContentDefinition,
  LootDefinitionId,
  LootEntryDefinition,
  LootScalar,
} from './loot-definition.js';
import {
  parseDialogueDefinition,
  parseNpcDefinition,
  parseQuestDefinition,
  type DialogueContentDefinition,
  type DialogueDefinitionId,
  type NpcContentDefinition,
  type NpcDefinitionId,
  type QuestContentDefinition,
  type QuestDefinitionId,
} from './npc-definition.js';
import type {
  BalanceContentDefinition,
  BalanceDefinitionId,
  BalanceUnit,
  ResidenceConstructionBalanceTuple,
  FarmStarsFields, FarmLivestockFields, FarmhandsFields, FarmVisitsFields, FarmersUnionFields, MarketStallsFields,
  ShopAppetiteFields,
  ShopWishFields,
  BoardGiftFields,
  BoardPostFields,
  MailFields,
  BoardListFields,
  BoardThanksFields,
  VillageBoardFields,
  SupportCapCapability,
} from './balance-definition.js';
import {
  parseBalanceGroupDefinition,
  parseCreatureDefinition,
  parseCropDefinition,
  parseEffectContentDefinition,
  parseSkillTreeDefinition,
  parseSpaceContentDefinition,
  parseSpawnDefinition,
  parseStatisticDefinition,
  parseUpgradeDefinition,
  type BalanceGroupContentDefinition,
  type BalanceGroupDefinitionId,
  type CreatureContentDefinition,
  type CreatureDefinitionId,
  type CropContentDefinition,
  type CropDefinitionId,
  type EffectContentDefinition,
  type EffectContentDefinitionId,
  type SkillTreeContentDefinition,
  type SkillTreeDefinitionId,
  type SpaceContentDefinition,
  type SpaceContentDefinitionId,
  type SpawnContentDefinition,
  type SpawnDefinitionId,
  type StatisticContentDefinition,
  type StatisticDefinitionId,
  type UpgradeContentDefinition,
  type UpgradeDefinitionId,
} from './world-definition.js';
import type { InteractionDefinition } from '../behaviour/handler.js';
import {
  parseResourceDefinition,
  type ResourceContentDefinition,
  type ResourceDefinitionId,
} from './resource-definition.js';
import {
  parseLoadoutDefinition,
  type LoadoutContentDefinition,
  type LoadoutDefinitionId,
} from './loadout-definition.js';
import {
  parseEncounterDefinition,
  parseEnemyDefinition,
  type EncounterContentDefinition,
  type EncounterDefinitionId,
  type EnemyContentDefinition,
  type EnemyDefinitionId,
} from './outdoor-encounter-definition.js';

import { CONTENT_SCHEMA_VERSION, ContentParseError, MAX_CONTAINER_CAPACITY, type ContentParseErrorCode } from './parse-contract.js';
/** Gear-D1. */
export const MAX_ITEM_LEVEL = 60;
export { CONTENT_SCHEMA_VERSION, ContentParseError, MAX_CONTAINER_CAPACITY, type ContentParseErrorCode } from './parse-contract.js';

export const SUPPORTED_CONTENT_KINDS = [
  'item', 'recipe', 'process', 'shop', 'tileset', 'object', 'frame', 'loot',
  'npc', 'dialogue', 'quest', 'balance', 'progression',
  'crop', 'creature', 'spawn', 'space', 'skill_tree', 'effect', 'statistic',
  'upgrade', 'balance_group', 'resource',
  'loadout', 'enemy', 'encounter', 'world_rules', 'gear', 'machine', 'spell', 'spell_trail', 'weapon_kind', 'place', 'land_rules', 'guild', 'town_law', 'private_area', 'gear_set', 'dye', 'combat_ability', 'zone', 'sea',
] as const;
export type SupportedContentKind = typeof SUPPORTED_CONTENT_KINDS[number];

export type ItemDefinitionId = `item:${string}`;
export type RecipeDefinitionId = `recipe:${string}`;
export type ProcessDefinitionId = `process:${string}`;
export type ShopDefinitionId = `shop:${string}`;
export type TilesetDefinitionId = `tileset:${string}`;
export type ContentDefinitionId =
  | ItemDefinitionId
  | RecipeDefinitionId
  | ProcessDefinitionId
  | ShopDefinitionId
  | TilesetDefinitionId
  | ObjectDefinitionId
  | FrameDefinitionId
  | LootDefinitionId
  | NpcDefinitionId
  | DialogueDefinitionId
  | QuestDefinitionId
  | ProgressionDefinitionId
  | BalanceDefinitionId
  | CropDefinitionId
  | CreatureDefinitionId
  | SpawnDefinitionId
  | SpaceContentDefinitionId
  | SkillTreeDefinitionId
  | EffectContentDefinitionId
  | StatisticDefinitionId
  | UpgradeDefinitionId
  | BalanceGroupDefinitionId
  | ResourceDefinitionId
  | LoadoutDefinitionId
  | EnemyDefinitionId
  | EncounterDefinitionId
  | WorldRulesDefinitionId
  | GearDefinitionId
  | MachineDefinitionId
  | SpellDefinitionId
  | SpellTrailDefinitionId
  | WeaponKindDefinitionId
  | PlaceDefinitionId
  | LandRulesDefinitionId
  | GuildDefinitionId
  | TownLawDefinitionId
  | GearSetDefinitionId
  | DyeDefinitionId
  | CombatAbilityDefinitionId
  | ZoneDefinitionId;

export interface ContentDefinitionRow {
  readonly id: string;
  readonly kind: string;
  readonly slug?: string;
  /** SpaceTimeDB stores the payload as JSON text. Tests and editor drafts may
   * pass an already-decoded value through the same parser. */
  readonly json: string | unknown;
}

interface DefinitionBase<K extends SupportedContentKind, I extends ContentDefinitionId> {
  readonly id: I;
  readonly kind: K;
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  readonly retired?: boolean;
  readonly replacement?: I;
}

export type ContentItemQuality = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type ContentToolSpecialization = 'farming' | 'mining' | 'fishing' | 'woodcutting';
export type ItemPurchaseGrant = 'homestead_claim';
export type ItemSalePremium = 'estate_vintage';

/** What an item holds as a container (Craft-D5): the goods by their tags, and for a pouch its number of places. */
export interface ItemHolds extends GoodsRule {
  /** Only for a pouch. The places of something that stands in the world belong to its object. */
  readonly places?: number;
  /** How many places lie side by side in the window of a pouch, and how many rows show before it scrolls. Missing: what
   * suits the number of places. */
  readonly columns?: number;
  readonly rows?: number;
  /** What it takes, in a few words for the player, such as "Arrows, bolts". Missing: made from the tags. */
  readonly words?: string;
  /** Instead of `places` and `takes`: a pouch with several parts, each with places and goods of its own. */
  readonly parts?: readonly ItemHoldsPart[];
  /** What it takes goes into it by itself when it is picked up, as long as there is room. */
  readonly gathers?: true;
}

export interface ItemHoldsPart extends GoodsPart {
  readonly columns?: number;
  /** The heading over this part in the window, such as "Chapters". */
  readonly words: string;
  /** What lies in it is only put in or taken out while the player rests (`isResting`). */
  readonly resting?: true;
}

export interface ItemContentDefinition extends DefinitionBase<'item', ItemDefinitionId> {
  readonly displayName: string;
  readonly icon: {
    readonly asset: string;
    readonly animation?: string;
  };
  readonly quality: ContentItemQuality;
  readonly maxStack: number;
  readonly tags: readonly string[];
  readonly modifiers?: readonly Modifier[];
  readonly combat?: { readonly attackKind: 'melee' | 'ranged'; readonly baseDamageCenti: number; /** How it is swung or shot. Without one it swings the way tools do. */ readonly kind?: WeaponKindDefinitionId };
  /** How well a shield covers, and its push. */
  readonly shield?: { readonly kind: WeaponKindDefinitionId };
  readonly economy: {
    readonly buy: number | null;
    readonly sell: number;
    /** Optional purchase eligibility remains an authority-side preflight. */
    readonly purchaseRequirement?: {
      readonly skillNode: string;
      readonly minimumRank: number;
    };
    /** Selects a bounded engine-owned durable grant; it does not write rows by itself. */
    readonly purchaseGrant?: ItemPurchaseGrant;
    /** Selects a bounded engine-owned sale calculation; base valuation remains generic. */
    readonly salePremium?: ItemSalePremium;
  };
  /** For something that holds things: a bag is small, a chest large, a boat or a cart a vehicle. With things in it, it
   * only goes into a bigger one. */
  readonly containerSize?: ContainerSize;
  /** What a container takes. Every small one (a pouch) has it, a large one only if it is made for certain goods. */
  readonly holds?: ItemHolds;
  /** Omitted means ordinary world dropping is allowed. */
  readonly droppable?: boolean;
  readonly durability?: {
    readonly max: number;
    readonly repairMaterial: ItemDefinitionId;
    readonly repairCost: number;
  };
  readonly vigour?: {
    readonly costCenti: number;
    readonly minimumSwingTicks: number;
  };
  /** A fish with a weight: every catch is weighed between the two (wiki Systems/Fishing). */
  readonly fish?: { readonly leastGrams: number; readonly mostGrams: number };
  readonly food?: {
    readonly restoreCenti: number;
    readonly cookedFrom?: ItemDefinitionId;
  };
  readonly fuel?: {
    readonly smelts: number;
  };
  readonly tool?: {
    readonly specialization?: ContentToolSpecialization;
    readonly tier: number;
    readonly reachTiles?: number;
    readonly swingTicks?: number;
    readonly swing?: { readonly rangeFixed: number; readonly arcDegrees: number; readonly baseDamageCenti?: number };
    /** Reviewed resource adapters this tool may mine; absence grants none. */
    readonly mineableResources?: readonly string[];
  };
  /** Parameters for the trusted ranged-projectile engine. Presence never
   * grants use; an authored lifecycle must emit a bowAction first. */
  readonly ranged?: {
    readonly ammunition: ItemDefinitionId;
    readonly projectile: 'arrow';
  };
  readonly light?: {
    readonly color: readonly [number, number, number];
    readonly radiusTiles: number;
    readonly profile: 'steady' | 'flicker';
    readonly offsetY?: number;
  };
  /** Can be thrown to make a noise somewhere else. It hurts nobody. */
  readonly lure?: ItemLure;
  /** A tool that levers locks open, and what it takes for each sort. One pull takes the `swingTicks` of the tool and its `vigour`. */
  readonly force?: NonNullable<WeaponKindContentDefinition['force']>;
  readonly equip?: {
    readonly slot: string;
    /** How good a fixed piece is, 1 to 60 (Gear-D1). Sets its base strength; shown in the description. */
    readonly itemLevel?: number;
    /** One fixed +1 node rank; rarity supplies bounded over-cap permission. */
    readonly skillNode?: string;
    readonly avatarAction?: string;
    /** Presentation-only sprite asset for the generic action animation. */
    readonly avatarActionAsset?: string;
    /** Backpack slots while this bag is worn in the `back` slot, 1 to 65,535 (the shared container ceiling). A player
     * without a bag has 8; the bag alone decides the rest. */
    readonly inventoryCapacity?: number;
  };
  /** Universal selected-item lifecycle surface. An empty list means the item
   * has no direct use action; non-empty actions are compiled into the same
   * handler ABI as object interactions.
   * @authoringOptional The parser supplies a non-enumerable empty array when omitted from authored JSON.
   */
  readonly onUse: readonly InteractionDefinition[];
}

/** Something small one throws so that others look there. */
export interface ItemLure {
  /** How near and how far it can be thrown, in tiles. */
  readonly nearestTiles: number;
  readonly farthestTiles: number;
  /** How far it is heard from where it lands, in tiles. */
  readonly noiseTiles: number;
  /** The least time between two throws, in ticks of a twentieth of a second. */
  readonly waitTicks: number;
}

export interface ItemQuantity {
  readonly item: ItemDefinitionId;
  readonly count: number;
}

/** The five trades of the Journeyman track. */
export const TRADES = ['smithing', 'leather', 'tailoring', 'woodwork', 'jewels'] as const;
export type TradeId = typeof TRADES[number];

interface RecipeContentDefinitionBase extends DefinitionBase<'recipe', RecipeDefinitionId> {
  /** The trade the recipe belongs to. The bench names it. */
  readonly trade?: TradeId;
  /** Journeyman experience for making it once, before the bonus for the first piece of its kind. Needs a trade. */
  readonly experience?: number;
  /** The blows the piece needs when it is forged hot. Without them it is only made cold. */
  readonly blows?: BlowCounts;
  /** Seconds one piece takes by hand at its station, with somebody standing there. Without it making is instant. */
  readonly workSeconds?: number;
  /** Seconds the goods lie by themselves, for example a hide in the vat. The station says what it does with them. */
  readonly waitSeconds?: number;
  /** Fine work: ranks needed in all skills of this trade together. */
  readonly tradeRanks?: number;
  /** Opt-in progression gate; ordinary manual recipes remain knowledge-free. */
  readonly requiresKnowledge?: boolean;
  /** What kind of thing it is. Whoever makes one of a family by hand may discover another of it. */
  readonly family?: string;
  /** Whether it can be discovered while making something of its family. */
  readonly discoverable?: boolean;
  readonly output: ItemQuantity;
  readonly skillRequirement?: { readonly skillNode: string; readonly minimumRank: number };
  readonly stationRequirement?: {
    readonly objectTag: string;
  };
  readonly unlockHint?: {
    readonly book: ItemDefinitionId;
  };
}

export interface ShapedRecipeContentDefinition extends RecipeContentDefinitionBase {
  readonly recipeKind: 'shaped';
  readonly pattern: ReadonlyArray<ReadonlyArray<ItemDefinitionId | null>>;
}

export interface ShapelessRecipeContentDefinition extends RecipeContentDefinitionBase {
  readonly recipeKind: 'shapeless';
  readonly inputs: readonly ItemQuantity[];
}

export type RecipeContentDefinition =
  | ShapedRecipeContentDefinition
  | ShapelessRecipeContentDefinition;

export interface ProcessContentDefinition extends DefinitionBase<'process', ProcessDefinitionId> {
  /** Historical player job progression; independent of current process outputs and timing. */
  readonly legacyJob?: { readonly recipeId: string; readonly farmingExperiencePerItem: number };
  readonly stationTag: string;
  readonly input: ItemQuantity;
  /** What it needs besides `input`. Only machines run a process with several inputs; a hand station has one input slot. */
  readonly moreInputs?: readonly ItemQuantity[];
  readonly outputs: readonly ItemQuantity[];
  readonly ticksPerUnit: number;
  readonly fuelPolicy?: {
    readonly acceptedItems: readonly ItemDefinitionId[];
    readonly unitsPerItem: number;
  };
  readonly experience?: {
    readonly skill: string;
    readonly amount: number;
  };
  /** Industry experience for one unit, on top of `experience`, for the character whose machine it is. */
  readonly machineExperience?: number;
  readonly qualityHook?: string;
  readonly presentation?: {
    /** Optional transparent contents layer drawn over the processor body. */
    readonly contentsAnimation: string;
  };
  /** Identifies a temporary adapter while Phase 1 still projects definitions
   * back into the compiled processor tables. */
  readonly adapter?: 'smelting' | 'campfire_cooking' | 'press' | 'fermentation' | 'barrel';
}

export interface ShopOfferDefinition {
  readonly item: ItemDefinitionId;
  readonly stock?: number;
  readonly markupBasisPoints?: number;
  /** Only somebody who belongs to this guild, and has paid its dues, sees it and may buy it. */
  readonly membersOf?: `guild:${string}`;
}

export interface ShopContentDefinition extends DefinitionBase<'shop', ShopDefinitionId> {
  readonly offers: readonly ShopOfferDefinition[];
  readonly currency: {
    readonly kind: 'bronze';
  };
}

export const TILESET_ROLE_GROUPS = ['edge', 'inset', 'ledge_edge', 'ledge_inset'] as const;
export type TilesetRoleGroup = typeof TILESET_ROLE_GROUPS[number];
export const TILESET_TRANSITION_KINDS = ['ramp', 'stair', 'ladder'] as const;
export type TilesetTransitionKind = typeof TILESET_TRANSITION_KINDS[number];

export interface TilesetRoleFrameDefinition {
  readonly group: TilesetRoleGroup;
  readonly role: string;
  readonly assetId: string;
  readonly frame: number;
}

export interface TilesetUnavailableRoleGroup {
  readonly group: Exclude<TilesetRoleGroup, 'edge'>;
  readonly reason: string;
}

export interface TilesetFaceRowDefinition {
  readonly id: string;
  readonly assetId: string;
  readonly frames: readonly [left: number, middle: number, right: number];
  readonly blocksMovement: boolean;
  readonly blocksLight: boolean;
  readonly contributesHeight?: boolean;
  readonly middleVariants?: readonly number[];
}

export interface TilesetFaceProfileDefinition {
  readonly id: string;
  readonly rows: readonly TilesetFaceRowDefinition[];
  readonly repeatRows: readonly TilesetFaceRowDefinition[];
}

export interface AvailableTilesetTransitionDefinition {
  readonly available: true;
  readonly assetId: string;
  /** Variant ids are semantic (`crest`, `tread.0`, `base`, `top`, ...);
   * frame order is left-to-right and is therefore significant. */
  readonly variants: readonly {
    readonly id: string;
    readonly frames: readonly number[];
  }[];
}

export interface UnavailableTilesetTransitionDefinition {
  readonly available: false;
  readonly reason: string;
}

export type TilesetTransitionDefinition =
  | AvailableTilesetTransitionDefinition
  | UnavailableTilesetTransitionDefinition;

export interface TilesetContentDefinition extends DefinitionBase<'tileset', TilesetDefinitionId> {
  readonly ruleCatalogue?: RuleCatalogue;
  readonly engineVersion: number;
  /** Stable runtime terrain-family reference; v1 requires it to equal the id slug. */
  readonly familyId: string;
  readonly projectionStyle: 'raised' | 'interior';
  readonly baseDatum: number;
  readonly fixedPlane?: number;
  readonly projectionRowsPerLevel?: number;
  readonly faceClearanceRows: number;
  readonly surfaceFamily?: string;
  readonly roleFrames: readonly TilesetRoleFrameDefinition[];
  readonly unavailableRoleGroups: readonly TilesetUnavailableRoleGroup[];
  readonly faceProfiles: readonly TilesetFaceProfileDefinition[];
  readonly transitions: Readonly<Record<TilesetTransitionKind, TilesetTransitionDefinition>>;
  /** Complete stable asset manifest. Every role/face/transition asset must be listed. */
  readonly assetIds: readonly string[];
}

export type SupportedContentDefinition =
  | ItemContentDefinition
  | RecipeContentDefinition
  | ProcessContentDefinition
  | ShopContentDefinition
  | TilesetContentDefinition
  | ObjectContentDefinition
  | FrameContentDefinition
  | LootContentDefinition
  | NpcContentDefinition
  | DialogueContentDefinition
  | QuestContentDefinition
  | ProgressionContentDefinition
  | BalanceContentDefinition
  | CropContentDefinition
  | CreatureContentDefinition
  | SpawnContentDefinition
  | SpaceContentDefinition
  | SkillTreeContentDefinition
  | EffectContentDefinition
  | StatisticContentDefinition
  | UpgradeContentDefinition
  | BalanceGroupContentDefinition
  | ResourceContentDefinition
  | LoadoutContentDefinition
  | EnemyContentDefinition
  | EncounterContentDefinition
  | WorldRulesContentDefinition
  | GearContentDefinition
  | MachineContentDefinition
  | SpellContentDefinition
  | SpellTrailContentDefinition
  | WeaponKindContentDefinition
  | PlaceContentDefinition
  | LandRulesContentDefinition
  | GuildContentDefinition
  | TownLawDefinition
  | PrivateAreaDefinition
  | GearSetContentDefinition
  | DyeContentDefinition
  | CombatAbilityContentDefinition
  | ZoneContentDefinition
  | SeaContentDefinition;

/** Canonical durable/wire shape. Parser defaults remain enumerable in the
 * runtime model; only redundant default-equal source bytes are omitted. */
export function contentDefinitionTransportValue(
  definition: SupportedContentDefinition,
): unknown {
  if (definition.kind === 'item' && definition.quality === 'common') {
    const { quality, ...compact } = definition;
    void quality;
    return compact;
  }
  return definition;
}

export function serializeContentDefinitionForTransport(
  definition: SupportedContentDefinition,
): string {
  return JSON.stringify(contentDefinitionTransportValue(definition));
}


const ITEM_QUALITIES = new Set<string>(['common', 'uncommon', 'rare', 'epic', 'legendary']);
const TOOL_SPECIALIZATIONS = new Set<string>(['farming', 'mining', 'fishing', 'woodcutting']);

function fail(code: ContentParseErrorCode, path: string, message: string): never {
  throw new ContentParseError(code, path, message);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('invalid_type', path, 'expected an object');
  }
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) fail('invalid_type', path, 'expected a non-empty string');
  return value;
}

function booleanValue(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail('invalid_type', path, 'expected a boolean');
  return value;
}

function integer(value: unknown, path: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    fail('invalid_type', path, `expected a safe integer from ${minimum} to ${maximum}`);
  }
  return value as number;
}

function optionalInteger(value: unknown, path: string, minimum = 0): number | undefined {
  return value === undefined ? undefined : integer(value, path, minimum);
}

function array(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail('invalid_type', path, 'expected an array');
  return value;
}

function strings(value: unknown, path: string): readonly string[] {
  return array(value, path).map((entry, index) => stringValue(entry, `${path}[${index}]`));
}

function decodedJson(json: string | unknown): unknown {
  if (typeof json !== 'string') return json;
  try {
    return JSON.parse(json) as unknown;
  } catch (error) {
    fail('invalid_json', '$', error instanceof Error ? error.message : 'invalid JSON');
  }
}

function definitionRecord(json: string | unknown, expectedKind: SupportedContentKind): Record<string, unknown> {
  const source = record(decodedJson(json), '$');
  const schemaVersion = integer(source.schemaVersion, '$.schemaVersion', 1);
  switch (schemaVersion) {
    case CONTENT_SCHEMA_VERSION:
      break;
    default:
      fail('unsupported_schema_version', '$.schemaVersion', `unsupported ${expectedKind} schema version ${schemaVersion}`);
  }
  const id = stringValue(source.id, '$.id');
  const match = ID_PATTERN.exec(id);
  if (match === null) fail('invalid_id', '$.id', `invalid definition id ${id}`);
  if (match[1] !== expectedKind) fail('kind_mismatch', '$.id', `expected ${expectedKind}: slug`);
  if (source.kind !== undefined && source.kind !== expectedKind) {
    fail('kind_mismatch', '$.kind', `expected ${expectedKind}`);
  }
  return source;
}

function base<K extends SupportedContentKind>(source: Record<string, unknown>, kind: K): {
  readonly id: `${K}:${string}`;
  readonly kind: K;
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  readonly retired?: boolean;
  readonly replacement?: `${K}:${string}`;
} {
  const id = stringValue(source.id, '$.id') as `${K}:${string}`;
  const retired = source.retired === undefined ? undefined : booleanValue(source.retired, '$.retired');
  const replacement = source.replacement === undefined
    ? undefined
    : definitionId(source.replacement, kind, '$.replacement') as `${K}:${string}`;
  return {
    id,
    kind,
    schemaVersion: CONTENT_SCHEMA_VERSION,
    ...(retired === undefined ? {} : { retired }),
    ...(replacement === undefined ? {} : { replacement }),
  };
}

function definitionId(value: unknown, kind: SupportedContentKind, path: string): ContentDefinitionId {
  const id = stringValue(value, path);
  const match = ID_PATTERN.exec(id);
  if (match === null) fail('invalid_id', path, `invalid definition id ${id}`);
  if (match[1] !== kind) fail('kind_mismatch', path, `expected ${kind}: slug`);
  return id as ContentDefinitionId;
}

function itemId(value: unknown, path: string): ItemDefinitionId {
  return definitionId(value, 'item', path) as ItemDefinitionId;
}

function itemQuantity(value: unknown, path: string): ItemQuantity {
  const source = record(value, path);
  return {
    item: itemId(source.item, `${path}.item`),
    count: integer(source.count, `${path}.count`, 1),
  };
}

function parseModifier(value: unknown, path: string): Modifier {
  const source = record(value, path);
  const target = stringValue(source.target, `${path}.target`) as Modifier['target'];
  const layer = stringValue(source.layer, `${path}.layer`) as Modifier['layer'];
  const modifierSource = stringValue(source.source, `${path}.source`) as Modifier['source'];
  return {
    id: stringValue(source.id, `${path}.id`),
    target,
    layer,
    value: integer(source.value, `${path}.value`, Number.MIN_SAFE_INTEGER),
    ...(source.family === undefined ? {} : { family: stringValue(source.family, `${path}.family`) }),
    source: modifierSource,
  };
}

function parseItemHolds(source: Readonly<Record<string, unknown>>): ItemHolds {
  const takes = source.takes === undefined ? undefined : strings(source.takes, '$.holds.takes');
  const refuses = source.refuses === undefined ? undefined : strings(source.refuses, '$.holds.refuses');
  if (takes?.length === 0) fail('invalid_type', '$.holds.takes', 'a container that takes nothing is of no use');
  if (source.gathers !== undefined && source.gathers !== true) fail('invalid_type', '$.holds.gathers', 'expected true or nothing');
  const parts = source.parts === undefined ? undefined : parseHoldsParts(source.parts);
  if (parts !== undefined) for (const field of ['places', 'columns', 'takes'] as const) {
    if (source[field] !== undefined) fail('invalid_type', `$.holds.${field}`, 'a container with parts says this for each part');
  }
  return {
    ...(source.places === undefined ? {} : { places: integer(source.places, '$.holds.places', 1, MAX_CONTAINER_CAPACITY) }),
    ...(source.columns === undefined ? {} : { columns: integer(source.columns, '$.holds.columns', 1, 10) }),
    ...(source.rows === undefined ? {} : { rows: integer(source.rows, '$.holds.rows', 1, 12) }),
    ...(source.words === undefined ? {} : { words: stringValue(source.words, '$.holds.words') }),
    ...(takes === undefined ? {} : { takes }),
    ...(refuses === undefined ? {} : { refuses }),
    ...(parts === undefined ? {} : { parts }),
    ...(source.gathers === true ? { gathers: true as const } : {}),
  };
}

function parseHoldsParts(value: unknown): readonly ItemHoldsPart[] {
  if (!Array.isArray(value) || value.length < 2) fail('invalid_type', '$.holds.parts', 'expected two parts or more');
  const parts = (value as readonly unknown[]).map((entry, index): ItemHoldsPart => {
    const path = `$.holds.parts[${index}]`, source = record(entry, path);
    const takes = strings(source.takes, `${path}.takes`), refuses = source.refuses === undefined ? undefined : strings(source.refuses, `${path}.refuses`);
    if (takes.length === 0) fail('invalid_type', `${path}.takes`, 'a part that takes nothing is of no use');
    if (source.resting !== undefined && source.resting !== true) fail('invalid_type', `${path}.resting`, 'expected true or nothing');
    return {
      places: integer(source.places, `${path}.places`, 1, MAX_CONTAINER_CAPACITY),
      ...(source.columns === undefined ? {} : { columns: integer(source.columns, `${path}.columns`, 1, 10) }),
      words: stringValue(source.words, `${path}.words`), takes, ...(refuses === undefined ? {} : { refuses }), ...(source.resting === true ? { resting: true as const } : {}),
    };
  });
  if (parts.reduce((sum, { places }) => sum + places, 0) > MAX_CONTAINER_CAPACITY) fail('invalid_type', '$.holds.parts', `more than ${MAX_CONTAINER_CAPACITY} places`);
  return parts;
}

export function parseItemDefinition(json: string | unknown): ItemContentDefinition {
  const source = definitionRecord(json, 'item');
  const icon = record(source.icon, '$.icon');
  const economy = record(source.economy, '$.economy');
  const quality = source.quality === undefined ? 'common' : stringValue(source.quality, '$.quality');
  if (!ITEM_QUALITIES.has(quality)) fail('invalid_type', '$.quality', `unknown item quality ${quality}`);

  const durability = source.durability === undefined ? undefined : record(source.durability, '$.durability');
  const vigour = source.vigour === undefined ? undefined : record(source.vigour, '$.vigour');
  const food = source.food === undefined ? undefined : record(source.food, '$.food');
  const fish = source.fish === undefined ? undefined : record(source.fish, '$.fish'), leastGrams = fish === undefined ? 0 : integer(fish.leastGrams, '$.fish.leastGrams', 1, 1_000_000);
  const fuel = source.fuel === undefined ? undefined : record(source.fuel, '$.fuel');
  const tool = source.tool === undefined ? undefined : record(source.tool, '$.tool');
  const swing = tool?.swing === undefined ? undefined : record(tool.swing, '$.tool.swing');
  const ranged = source.ranged === undefined ? undefined : record(source.ranged, '$.ranged');
  const light = source.light === undefined ? undefined : record(source.light, '$.light');
  const lure = source.lure === undefined ? undefined : itemLure(record(source.lure, '$.lure'));
  if (source.force !== undefined && (tool?.swingTicks === undefined || vigour === undefined || durability === undefined)) fail('invalid_type', '$.force', 'needs tool.swingTicks, vigour and durability');
  const equip = source.equip === undefined ? undefined : record(source.equip, '$.equip');
  const combat = source.combat === undefined ? undefined : record(source.combat, '$.combat');
  if (combat !== undefined) {
    if (combat.attackKind !== 'melee' && combat.attackKind !== 'ranged') fail('invalid_type', '$.combat.attackKind', 'unsupported weapon family');
    const damage = integer(combat.baseDamageCenti, '$.combat.baseDamageCenti', 1);
    if (damage > 100_000 || source.maxStack !== 1) fail('invalid_type', '$.combat', 'weapons require bounded damage and a single-item stack');
    const requiredTag = combat.attackKind === 'melee' ? 'item.melee_weapon' : 'item.ranged_weapon';
    if (!Array.isArray(source.tags) || !source.tags.includes(requiredTag)) fail('invalid_type', '$.combat', 'weapon tag does not match attack family');
  }
  if (equip?.skillNode !== undefined && (!['rare', 'epic', 'legendary'].includes(quality) || source.maxStack !== 1)) {
    fail('invalid_type', '$.equip.skillNode', 'skill gear must be rare or better and nonstackable');
  }
  const purchaseRequirement = economy.purchaseRequirement === undefined
    ? undefined
    : record(economy.purchaseRequirement, '$.economy.purchaseRequirement');
  const purchaseGrant = economy.purchaseGrant === undefined
    ? undefined
    : stringValue(economy.purchaseGrant, '$.economy.purchaseGrant');
  if (purchaseGrant !== undefined && purchaseGrant !== 'homestead_claim') {
    fail('invalid_type', '$.economy.purchaseGrant', `unknown purchase grant ${purchaseGrant}`);
  }
  const salePremium = economy.salePremium === undefined
    ? undefined
    : stringValue(economy.salePremium, '$.economy.salePremium');
  if (salePremium !== undefined && salePremium !== 'estate_vintage') {
    fail('invalid_type', '$.economy.salePremium', `unknown sale premium ${salePremium}`);
  }
  const inventoryCapacity = equip?.inventoryCapacity === undefined
    ? undefined
    : integer(equip.inventoryCapacity, '$.equip.inventoryCapacity', 1, MAX_CONTAINER_CAPACITY);
  if (inventoryCapacity !== undefined && equip?.slot !== 'back') {
    fail('invalid_type', '$.equip.inventoryCapacity', 'inventory capacity requires the back equipment slot');
  }
  const containerSize = source.containerSize === undefined ? undefined : stringValue(source.containerSize, '$.containerSize');
  if (containerSize !== undefined && !isContainerSize(containerSize)) {
    fail('invalid_type', '$.containerSize', `expected one of ${CONTAINER_SIZES.join(', ')}`);
  }
  const holds = source.holds === undefined ? undefined : parseItemHolds(record(source.holds, '$.holds'));
  if (holds !== undefined && containerSize === undefined) fail('invalid_type', '$.holds', 'only a container holds things');
  if (containerSize !== 'small') {
    for (const field of ['places', 'columns', 'rows'] as const) {
      if (holds?.[field] !== undefined) fail('invalid_type', `$.holds.${field}`, 'the places of a container that stands in the world belong to its object');
    }
  }
  const onUse = source.onUse === undefined ? [] : array(source.onUse, '$.onUse')
    .map((entry, index) => parseInteractionDefinition({
      ...record(entry, `$.onUse[${index}]`),
      // Selected-item use is currently raised by the secondary/F input. The
      // authored lifecycle name remains stable if that key binding changes.
      verb: 'secondary',
    }, `$.onUse[${index}]`));
  const color = light === undefined ? undefined : array(light.color, '$.light.color');
  if (color !== undefined && color.length !== 3) fail('invalid_type', '$.light.color', 'expected exactly three channels');
  const specialization = tool?.specialization === undefined
    ? undefined
    : stringValue(tool.specialization, '$.tool.specialization');
  if (specialization !== undefined && !TOOL_SPECIALIZATIONS.has(specialization)) {
    fail('invalid_type', '$.tool.specialization', `unknown specialization ${specialization}`);
  }
  const projectile = ranged === undefined ? undefined : stringValue(ranged.projectile, '$.ranged.projectile');
  if (projectile !== undefined && projectile !== 'arrow') {
    fail('invalid_type', '$.ranged.projectile', `unknown projectile algorithm ${projectile}`);
  }
  const profile = light === undefined ? undefined : stringValue(light.profile, '$.light.profile');
  if (profile !== undefined && profile !== 'steady' && profile !== 'flicker') {
    fail('invalid_type', '$.light.profile', `unknown light profile ${profile}`);
  }

  const definition = {
    ...base(source, 'item'),
    displayName: stringValue(source.displayName, '$.displayName'),
    icon: {
      asset: stringValue(icon.asset, '$.icon.asset'),
      ...(icon.animation === undefined ? {} : { animation: stringValue(icon.animation, '$.icon.animation') }),
    },
    quality: quality as ContentItemQuality,
    maxStack: integer(source.maxStack, '$.maxStack', 1),
    tags: strings(source.tags, '$.tags'),
    ...(combat === undefined ? {} : { combat: { attackKind: combat.attackKind as 'melee' | 'ranged', baseDamageCenti: combat.baseDamageCenti as number,
      ...(combat.kind === undefined ? {} : { kind: stringValue(combat.kind, '$.combat.kind') as WeaponKindDefinitionId }) } }),
    ...(source.shield === undefined ? {} : { shield: { kind: stringValue(record(source.shield, '$.shield').kind, '$.shield.kind') as WeaponKindDefinitionId } }),
    ...(source.modifiers === undefined ? {} : {
      modifiers: array(source.modifiers, '$.modifiers')
        .map((entry, index) => parseModifier(entry, `$.modifiers[${index}]`)),
    }),
    economy: {
      buy: economy.buy === null ? null : integer(economy.buy, '$.economy.buy'),
      sell: integer(economy.sell, '$.economy.sell'),
      ...(purchaseRequirement === undefined ? {} : { purchaseRequirement: {
        skillNode: stringValue(purchaseRequirement.skillNode, '$.economy.purchaseRequirement.skillNode'),
        minimumRank: integer(purchaseRequirement.minimumRank, '$.economy.purchaseRequirement.minimumRank', 1),
      } }),
      ...(purchaseGrant === undefined ? {} : { purchaseGrant: purchaseGrant as ItemPurchaseGrant }),
      ...(salePremium === undefined ? {} : { salePremium: salePremium as ItemSalePremium }),
    },
    ...(containerSize === undefined ? {} : { containerSize }),
    ...(holds === undefined ? {} : { holds }),
    ...(source.droppable === undefined ? {} : { droppable: booleanValue(source.droppable, '$.droppable') }),
    ...(durability === undefined ? {} : { durability: {
      max: integer(durability.max, '$.durability.max', 1),
      repairMaterial: itemId(durability.repairMaterial, '$.durability.repairMaterial'),
      repairCost: integer(durability.repairCost, '$.durability.repairCost', 1),
    } }),
    ...(vigour === undefined ? {} : { vigour: {
      costCenti: integer(vigour.costCenti, '$.vigour.costCenti'),
      minimumSwingTicks: integer(vigour.minimumSwingTicks, '$.vigour.minimumSwingTicks', 1),
    } }),
    ...(fish === undefined ? {} : { fish: { leastGrams, mostGrams: integer(fish.mostGrams, '$.fish.mostGrams', leastGrams, 1_000_000) } }),
    ...(food === undefined ? {} : { food: {
      restoreCenti: integer(food.restoreCenti, '$.food.restoreCenti'),
      ...(food.cookedFrom === undefined ? {} : { cookedFrom: itemId(food.cookedFrom, '$.food.cookedFrom') }),
    } }),
    ...(fuel === undefined ? {} : { fuel: { smelts: integer(fuel.smelts, '$.fuel.smelts', 1) } }),
    ...(tool === undefined ? {} : { tool: {
      ...(specialization === undefined ? {} : { specialization: specialization as ContentToolSpecialization }),
      tier: integer(tool.tier, '$.tool.tier'),
      ...(optionalInteger(tool.reachTiles, '$.tool.reachTiles', 1) === undefined
        ? {} : { reachTiles: integer(tool.reachTiles, '$.tool.reachTiles', 1) }),
      ...(optionalInteger(tool.swingTicks, '$.tool.swingTicks', 1) === undefined
        ? {} : { swingTicks: integer(tool.swingTicks, '$.tool.swingTicks', 1) }),
      ...(swing === undefined ? {} : { swing: {
        rangeFixed: integer(swing.rangeFixed, '$.tool.swing.rangeFixed', 1, 1024),
        arcDegrees: integer(swing.arcDegrees, '$.tool.swing.arcDegrees', 1, 180),
        ...(swing.baseDamageCenti === undefined ? {} : {
          baseDamageCenti: integer(swing.baseDamageCenti, '$.tool.swing.baseDamageCenti', 1, 100_000),
        }),
      } }),
      ...(tool.mineableResources === undefined ? {} : {
        mineableResources: strings(tool.mineableResources, '$.tool.mineableResources'),
      }),
    } }),
    ...(ranged === undefined ? {} : { ranged: {
      ammunition: itemId(ranged.ammunition, '$.ranged.ammunition'),
      projectile: projectile as 'arrow',
    } }),
    ...(light === undefined || color === undefined ? {} : { light: {
      color: color.map((channel, index) => integer(channel, `$.light.color[${index}]`)) as unknown as readonly [number, number, number],
      radiusTiles: integer(light.radiusTiles, '$.light.radiusTiles', 1),
      profile: profile as 'steady' | 'flicker',
      ...(light.offsetY === undefined ? {} : { offsetY: integer(light.offsetY, '$.light.offsetY', Number.MIN_SAFE_INTEGER) }),
    } }),
    ...(lure === undefined ? {} : { lure }),
    ...(source.force === undefined ? {} : { force: lockForces(source.force) }),
    ...(equip === undefined ? {} : { equip: {
      slot: stringValue(equip.slot, '$.equip.slot'),
      ...(equip.itemLevel === undefined ? {} : { itemLevel: integer(equip.itemLevel, '$.equip.itemLevel', 1, MAX_ITEM_LEVEL) }),
      ...(equip.skillNode === undefined ? {} : { skillNode: stringValue(equip.skillNode, '$.equip.skillNode') }),
      ...(equip.avatarAction === undefined ? {} : { avatarAction: stringValue(equip.avatarAction, '$.equip.avatarAction') }),
      ...(equip.avatarActionAsset === undefined ? {} : { avatarActionAsset: stringValue(equip.avatarActionAsset, '$.equip.avatarActionAsset') }),
      ...(inventoryCapacity === undefined ? {} : { inventoryCapacity }),
    } }),
    ...(onUse.length === 0 ? {} : { onUse }),
  };
  if (onUse.length === 0) {
    Object.defineProperty(definition, 'onUse', {
      value: Object.freeze([]),
      enumerable: false,
    });
  }
  return Object.freeze(definition) as ItemContentDefinition;
}

function itemLure(source: Record<string, unknown>): ItemLure {
  const nearestTiles = integer(source['nearestTiles'], '$.lure.nearestTiles', 1, 32), farthestTiles = integer(source['farthestTiles'], '$.lure.farthestTiles', nearestTiles, 32);
  return { nearestTiles, farthestTiles, noiseTiles: integer(source['noiseTiles'], '$.lure.noiseTiles', 1, 32), waitTicks: integer(source['waitTicks'], '$.lure.waitTicks', 1, 1_200) };
}

function blowCounts(value: unknown): BlowCounts {
  const source = record(value, '$.blows'), [draw, flatten, bend, punch] = BLOWS.map((blow) => integer(source[blow], `$.blows.${blow}`, 0));
  const counts = { draw: draw!, flatten: flatten!, bend: bend!, punch: punch! };
  if (blowTotal(counts) === 0) fail('invalid_type', '$.blows', 'a piece that is forged hot needs at least one blow');
  return counts;
}

export function parseRecipeDefinition(json: string | unknown): RecipeContentDefinition {
  const source = definitionRecord(json, 'recipe');
  const skillRequirement = source.skillRequirement === undefined ? undefined
    : record(source.skillRequirement, '$.skillRequirement');
  const recipeKind = stringValue(source.recipeKind, '$.recipeKind');
  const station = source.stationRequirement === undefined
    ? undefined
    : record(source.stationRequirement, '$.stationRequirement');
  const unlock = source.unlockHint === undefined ? undefined : record(source.unlockHint, '$.unlockHint');
  const trade = source.trade === undefined ? undefined : stringValue(source.trade, '$.trade');
  if (trade !== undefined && !(TRADES as readonly string[]).includes(trade)) fail('invalid_type', '$.trade', `unknown trade ${trade}`);
  if (source.experience !== undefined && trade === undefined) fail('invalid_type', '$.experience', 'a recipe with experience needs a trade');
  if ((source.workSeconds !== undefined || source.waitSeconds !== undefined) && station === undefined) fail('invalid_type', '$.workSeconds', 'a recipe that takes time needs a station');
  if (source.tradeRanks !== undefined && trade === undefined) fail('invalid_type', '$.tradeRanks', 'fine work needs a trade');
  if (source.discoverable !== undefined && source.family === undefined) fail('invalid_type', '$.discoverable', 'only a recipe with a family can be discovered');
  const shared = {
    ...base(source, 'recipe'),
    ...(trade === undefined ? {} : { trade: trade as TradeId }),
    ...(source.experience === undefined ? {} : { experience: integer(source.experience, '$.experience', 1) }),
    ...(source.blows === undefined ? {} : { blows: blowCounts(source.blows) }),
    ...(source.workSeconds === undefined ? {} : { workSeconds: integer(source.workSeconds, '$.workSeconds', 1) }),
    ...(source.waitSeconds === undefined ? {} : { waitSeconds: integer(source.waitSeconds, '$.waitSeconds', 1) }),
    ...(source.tradeRanks === undefined ? {} : { tradeRanks: integer(source.tradeRanks, '$.tradeRanks', 1) }),
    ...(source.requiresKnowledge === undefined ? {} : { requiresKnowledge: booleanValue(source.requiresKnowledge, '$.requiresKnowledge') }),
    ...(source.family === undefined ? {} : { family: stringValue(source.family, '$.family') }),
    ...(source.discoverable === undefined ? {} : { discoverable: booleanValue(source.discoverable, '$.discoverable') }),
    output: itemQuantity(source.output, '$.output'),
    ...(skillRequirement === undefined ? {} : { skillRequirement: {
      skillNode: stringValue(skillRequirement.skillNode, '$.skillRequirement.skillNode'),
      minimumRank: integer(skillRequirement.minimumRank, '$.skillRequirement.minimumRank', 1),
    } }),
    ...(station === undefined ? {} : { stationRequirement: {
      objectTag: stringValue(station.objectTag, '$.stationRequirement.objectTag'),
    } }),
    ...(unlock === undefined ? {} : { unlockHint: {
      book: itemId(unlock.book, '$.unlockHint.book'),
    } }),
  };
  if (recipeKind === 'shaped') {
    const pattern = array(source.pattern, '$.pattern').map((row, y) => (
      array(row, `$.pattern[${y}]`).map((entry, x) => (
        entry === null ? null : itemId(entry, `$.pattern[${y}][${x}]`)
      ))
    ));
    if (pattern.length === 0 || pattern.every((row) => row.every((entry) => entry === null))) {
      fail('invalid_type', '$.pattern', 'shaped recipe must contain an item');
    }
    return Object.freeze({ ...shared, recipeKind, pattern });
  }
  if (recipeKind === 'shapeless') {
    const inputs = array(source.inputs, '$.inputs')
      .map((entry, index) => itemQuantity(entry, `$.inputs[${index}]`));
    if (inputs.length === 0) fail('invalid_type', '$.inputs', 'shapeless recipe needs at least one input');
    return Object.freeze({ ...shared, recipeKind, inputs });
  }
  return fail('invalid_type', '$.recipeKind', `unknown recipe kind ${recipeKind}`);
}

export function parseProcessDefinition(json: string | unknown): ProcessContentDefinition {
  const source = definitionRecord(json, 'process');
  const legacyJob = source.legacyJob === undefined ? undefined : record(source.legacyJob, '$.legacyJob');
  if (legacyJob !== undefined && (Object.keys(legacyJob).sort().join(',') !== 'farmingExperiencePerItem,recipeId'
    || typeof legacyJob.recipeId !== 'string' || !/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(legacyJob.recipeId))) {
    fail('invalid_type', '$.legacyJob', 'expected exact historical recipe id and farming experience');
  }
  const fuel = source.fuelPolicy === undefined ? undefined : record(source.fuelPolicy, '$.fuelPolicy');
  const experience = source.experience === undefined ? undefined : record(source.experience, '$.experience');
  const presentation = source.presentation === undefined
    ? undefined : record(source.presentation, '$.presentation');
  const adapter = source.adapter === undefined ? undefined : stringValue(source.adapter, '$.adapter');
  if (adapter !== undefined && !['smelting', 'campfire_cooking', 'press', 'fermentation', 'barrel'].includes(adapter)) {
    fail('invalid_type', '$.adapter', `unknown process adapter ${adapter}`);
  }
  const outputs = array(source.outputs, '$.outputs')
    .map((entry, index) => itemQuantity(entry, `$.outputs[${index}]`));
  if (outputs.length === 0) fail('invalid_type', '$.outputs', 'process needs at least one output');
  const input = itemQuantity(source.input, '$.input');
  const moreInputs = source.moreInputs === undefined ? undefined : array(source.moreInputs, '$.moreInputs')
    .map((entry, index) => itemQuantity(entry, `$.moreInputs[${index}]`));
  if (moreInputs !== undefined && (moreInputs.length === 0
    || new Set([input, ...moreInputs].map(({ item }) => item)).size !== moreInputs.length + 1)) {
    fail('invalid_type', '$.moreInputs', 'expected at least one item, each item once');
  }
  return Object.freeze({
    ...base(source, 'process'),
    ...(legacyJob === undefined ? {} : { legacyJob: {
      recipeId: stringValue(legacyJob.recipeId, '$.legacyJob.recipeId'),
      farmingExperiencePerItem: integer(legacyJob.farmingExperiencePerItem, '$.legacyJob.farmingExperiencePerItem'),
    } }),
    stationTag: stringValue(source.stationTag, '$.stationTag'),
    input,
    ...(moreInputs === undefined ? {} : { moreInputs }),
    outputs,
    ticksPerUnit: integer(source.ticksPerUnit, '$.ticksPerUnit', 1),
    ...(fuel === undefined ? {} : { fuelPolicy: {
      acceptedItems: array(fuel.acceptedItems, '$.fuelPolicy.acceptedItems')
        .map((entry, index) => itemId(entry, `$.fuelPolicy.acceptedItems[${index}]`)),
      unitsPerItem: integer(fuel.unitsPerItem, '$.fuelPolicy.unitsPerItem', 1),
    } }),
    ...(experience === undefined ? {} : { experience: {
      skill: stringValue(experience.skill, '$.experience.skill'),
      amount: integer(experience.amount, '$.experience.amount', 1, 1_000_000),
    } }),
    ...(source.machineExperience === undefined ? {} : {
      machineExperience: integer(source.machineExperience, '$.machineExperience', 1, 1_000_000),
    }),
    ...(source.qualityHook === undefined ? {} : { qualityHook: stringValue(source.qualityHook, '$.qualityHook') }),
    ...(adapter === undefined ? {} : {
      adapter: adapter as Exclude<ProcessContentDefinition['adapter'], undefined>,
    }),
    ...(presentation === undefined ? {} : { presentation: {
      contentsAnimation: stableReference(
        presentation.contentsAnimation,
        '$.presentation.contentsAnimation',
      ),
    } }),
  });
}

/** Everything a process uses up for one go. */
export function processInputs(process: Pick<ProcessContentDefinition, 'input' | 'moreInputs'>): readonly ItemQuantity[] {
  return process.moreInputs === undefined ? [process.input] : [process.input, ...process.moreInputs];
}

export function parseMachineDefinition(json: string | unknown): MachineContentDefinition {
  const source = definitionRecord(json, 'machine');
  return Object.freeze({ ...base(source, 'machine'), ...parseMachineFields(source) }) as MachineContentDefinition;
}

export function parseSpellDefinition(json: string | unknown): SpellContentDefinition {
  const source = definitionRecord(json, 'spell');
  return Object.freeze({ ...base(source, 'spell'), ...parseSpellFields(source) }) as SpellContentDefinition;
}

export function parseSpellTrailDefinition(json: string | unknown): SpellTrailContentDefinition {
  const source = definitionRecord(json, 'spell_trail');
  return Object.freeze({ ...base(source, 'spell_trail'), ...parseSpellTrailFields(source) }) as SpellTrailContentDefinition;
}

export function parseWeaponKindDefinition(json: string | unknown): WeaponKindContentDefinition {
  const source = definitionRecord(json, 'weapon_kind');
  return Object.freeze({ ...base(source, 'weapon_kind'), ...parseWeaponKindFields(source) }) as WeaponKindContentDefinition;
}

export function parsePlaceDefinition(json: string | unknown): PlaceContentDefinition {
  const source = definitionRecord(json, 'place');
  return Object.freeze({ ...base(source, 'place'), ...parsePlaceFields(source) }) as PlaceContentDefinition;
}

export function parseDyeDefinition(json: string | unknown): DyeContentDefinition {
  const source = definitionRecord(json, 'dye');
  return Object.freeze({ ...base(source, 'dye'), ...parseDyeFields(source) }) as DyeContentDefinition;
}

export function parseGearSetDefinition(json: string | unknown): GearSetContentDefinition {
  const source = definitionRecord(json, 'gear_set');
  return Object.freeze({ ...base(source, 'gear_set'), ...parseGearSetFields(source) }) as GearSetContentDefinition;
}

export function parseCombatAbilityDefinition(json: string | unknown): CombatAbilityContentDefinition {
  const source = definitionRecord(json, 'combat_ability');
  return Object.freeze({ ...base(source, 'combat_ability'), ...parseCombatAbilityFields(source) }) as CombatAbilityContentDefinition;
}

export function parseGuildDefinition(json: string | unknown): GuildContentDefinition {
  const source = definitionRecord(json, 'guild');
  return Object.freeze({ ...base(source, 'guild'), ...parseGuildFields(source) }) as GuildContentDefinition;
}

export function parseZoneDefinition(json: string | unknown): ZoneContentDefinition {
  const source = definitionRecord(json, 'zone');
  return Object.freeze({ ...base(source, 'zone'), ...parseZoneFields(source) }) as ZoneContentDefinition;
}

export function parseSeaDefinition(json: string | unknown): SeaContentDefinition {
  const source = definitionRecord(json, 'sea');
  return Object.freeze({ ...base(source, 'sea'), ...parseSeaFields(source) }) as SeaContentDefinition;
}

const guildId = (value: unknown, path: string): `guild:${string}` => {
  const id = stringValue(value, path);
  return id.startsWith('guild:') ? id as `guild:${string}` : fail('invalid_type', path, 'expected a guild');
};

export function parseShopDefinition(json: string | unknown): ShopContentDefinition {
  const source = definitionRecord(json, 'shop');
  const currency = record(source.currency, '$.currency');
  if (currency.kind !== 'bronze') fail('invalid_type', '$.currency.kind', 'only bronze is supported in schema v1');
  return Object.freeze({
    ...base(source, 'shop'),
    offers: array(source.offers, '$.offers').map((offer, index) => {
      const entry = record(offer, `$.offers[${index}]`);
      return {
        item: itemId(entry.item, `$.offers[${index}].item`),
        ...(entry.stock === undefined ? {} : { stock: integer(entry.stock, `$.offers[${index}].stock`) }),
        ...(entry.markupBasisPoints === undefined ? {} : {
          markupBasisPoints: integer(entry.markupBasisPoints, `$.offers[${index}].markupBasisPoints`),
        }),
        ...(entry.membersOf === undefined ? {} : { membersOf: guildId(entry.membersOf, `$.offers[${index}].membersOf`) }),
      };
    }),
    currency: { kind: 'bronze' as const },
  });
}

function parseShopWishFields(value: unknown): ShopWishFields {
  const at = '$.fields', source = record(value, at);
  if (Object.keys(source).some((key) => !['npc', 'choices', 'days', 'limit', 'percent'].includes(key))) fail('invalid_type', at, 'unknown balance field');
  const choices = array(source.choices, `${at}.choices`).map((entry, index) => {
    const path = `${at}.choices[${index}]`, choice = record(entry, path);
    const items = array(choice.items, `${path}.items`).map((item, position) => itemId(item, `${path}.items[${position}]`));
    if (items.length < 1 || (items.length > 1 && choice.name === undefined)) fail('invalid_type', path, 'expected goods, and a name for more than one');
    return Object.freeze({ ...(choice.name === undefined ? {} : { name: stringValue(choice.name, `${path}.name`) }), items: Object.freeze(items) });
  });
  if (choices.length < 1) fail('invalid_type', `${at}.choices`, 'expected at least one choice');
  const npc = stringValue(source.npc, `${at}.npc`);
  if (!npc.startsWith('npc:')) fail('invalid_type', `${at}.npc`, 'expected an npc');
  return Object.freeze({
    npc: npc as ShopWishFields['npc'], choices: Object.freeze(choices), days: integer(source.days, `${at}.days`, 1, 28),
    limit: integer(source.limit, `${at}.limit`, 1, 1_000), percent: integer(source.percent, `${at}.percent`, 101, 1_000),
  });
}

function parseFarmStarsFields(value: unknown): FarmStarsFields {
  const at = '$.fields', source = record(value, at);
  const known = ['tags', 'steps', 'crop', 'tree', 'vine', 'pruneYears', 'pressMostStars', 'fullSkillLevel', 'dryGraceTicks', 'ripeTicks', 'treeFoodTicks', 'loves', 'fruitStarsInBottle', 'prices', 'hungerPercents', 'effects'];
  if (Object.keys(source).some((key) => !known.includes(key))) fail('invalid_type', at, 'unknown balance field');
  const texts = (entry: unknown, path: string) => {
    const values = array(entry, path).map((text, index) => stringValue(text, `${path}[${index}]`));
    if (values.length < 1) fail('invalid_type', path, 'expected at least one name');
    return Object.freeze(values);
  };
  // One number for each star, never less for more stars.
  const ladder = (entry: unknown, path: string, count: number, minimum: number, maximum: number) => {
    const values = array(entry, path).map((number, index) => integer(number, `${path}[${index}]`, minimum, maximum));
    if (values.length !== count || values.some((number, index) => index > 0 && number < values[index - 1]!)) fail('invalid_type', path, `expected ${count} rising numbers`);
    return Object.freeze(values);
  };
  const points = <Key extends string>(name: string, keys: readonly Key[]) => {
    const row = record(source[name], `${at}.${name}`);
    if (Object.keys(row).some((key) => !(keys as readonly string[]).includes(key))) fail('invalid_type', `${at}.${name}`, 'unknown points');
    const values = Object.fromEntries(keys.map((key) => [key, integer(row[key], `${at}.${name}.${key}`, 0, 100)])) as Record<Key, number>;
    if ((Object.values(values) as number[]).reduce((sum, number) => sum + number, 0) !== 100) fail('invalid_type', `${at}.${name}`, 'the points must be 100 together');
    return Object.freeze(values);
  };
  const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
  return Object.freeze({
    tags: texts(source.tags, `${at}.tags`), steps: ladder(source.steps, `${at}.steps`, 5, 1, 100),
    crop: points('crop', ['soil', 'season', 'water', 'ripe', 'food', 'skill']), tree: points('tree', ['soil', 'season', 'food', 'prune', 'skill']),
    vine: points('vine', ['soil', 'slope', 'season', 'food', 'prune', 'skill']), pruneYears: integer(source.pruneYears, `${at}.pruneYears`, 1, 10),
    pressMostStars: integer(source.pressMostStars, `${at}.pressMostStars`, 1, 5),
    fullSkillLevel: integer(source.fullSkillLevel, `${at}.fullSkillLevel`, 1, 1_000),
    dryGraceTicks: integer(source.dryGraceTicks, `${at}.dryGraceTicks`, 0, 10_000_000),
    ripeTicks: integer(source.ripeTicks, `${at}.ripeTicks`, 0, 100_000_000),
    treeFoodTicks: integer(source.treeFoodTicks, `${at}.treeFoodTicks`, 1, 100_000_000),
    loves: Object.freeze(array(source.loves, `${at}.loves`).map((entry, index) => {
      const path = `${at}.loves[${index}]`, row = record(entry, path), season = seasons.find((name) => name === row.season);
      if (season === undefined) return fail('invalid_type', `${path}.season`, 'expected a season');
      return Object.freeze({ item: itemId(row.item, `${path}.item`), season, lands: texts(row.lands, `${path}.lands`) });
    })),
    fruitStarsInBottle: ladder(source.fruitStarsInBottle, `${at}.fruitStarsInBottle`, 6, 0, 5),
    prices: Object.freeze(array(source.prices, `${at}.prices`).map((entry, index) => {
      const path = `${at}.prices[${index}]`, row = record(entry, path);
      return Object.freeze({ tags: texts(row.tags, `${path}.tags`), percents: ladder(row.percents, `${path}.percents`, 5, 100, 10_000) });
    })),
    hungerPercents: ladder(source.hungerPercents, `${at}.hungerPercents`, 5, 100, 1_000),
    effects: Object.freeze(array(source.effects, `${at}.effects`).map((entry, index) => {
      const path = `${at}.effects[${index}]`, row = record(entry, path), stars = texts(row.stars, `${path}.stars`);
      if (stars.length !== 5 || stars.some((id) => !id.startsWith('effect:'))) fail('invalid_type', `${path}.stars`, 'expected five effects');
      return Object.freeze({ item: itemId(row.item, `${path}.item`), stars: stars as readonly `effect:${string}`[] });
    })),
  });
}

function parseFarmersUnionFields(value: unknown): FarmersUnionFields {
  const at = '$.fields', source = record(value, at), whole = (key: string, least: number, most: number) => integer(source[key], `${at}.${key}`, least, most);
  const words = (key: string) => Object.freeze(array(source[key], `${at}.${key}`).map((entry, index) => stringValue(entry, `${at}.${key}[${index}]`)));
  const guild = stringValue(source.guild, `${at}.guild`), vendors = words('vendors');
  if (!guild.startsWith('guild:')) fail('invalid_type', `${at}.guild`, 'expected a guild');
  if (vendors.length === 0 || vendors.some((id) => !id.startsWith('npc:'))) fail('invalid_type', `${at}.vendors`, 'expected people');
  const ranks = (key: string, least: number, most: number) => {
    const five = Object.freeze(array(source[key], `${at}.${key}`).map((entry, index) => integer(entry, `${at}.${key}[${index}]`, least, most)));
    return five.length === 5 && five.every((value, index) => value >= (five[index - 1] ?? 0)) ? five : fail('invalid_type', `${at}.${key}`, 'expected five numbers that never fall');
  };
  const fields: FarmersUnionFields = { guild: guild as `guild:${string}`, duesDays: whole('duesDays', 1, 60), mostPeriods: whole('mostPeriods', 1, 26), duesByRank: ranks('duesByRank', 1, 1_000_000),
    remindDays: whole('remindDays', 0, 30), graceDays: whole('graceDays', 0, 60), discountPercent: whole('discountPercent', 0, 50), discountTags: words('discountTags'),
    bonusByRank: ranks('bonusByRank', 0, 50), bonusTags: words('bonusTags'), vendors: vendors as readonly `npc:${string}`[], dutyGoods: whole('dutyGoods', 1, 10_000), dutyStanding: whole('dutyStanding', 0, 100) };
  if (Object.keys(source).some((key) => !(key in fields))) fail('invalid_type', at, 'unknown balance field');
  return Object.freeze(fields);
}

function parseMarketStallsFields(value: unknown): MarketStallsFields {
  const at = '$.fields', source = record(value, at), whole = (key: string, least: number, most: number) => integer(source[key], `${at}.${key}`, least, most);
  const guild = stringValue(source.guild, `${at}.guild`), space = stringValue(source.space, `${at}.space`);
  if (!guild.startsWith('guild:')) fail('invalid_type', `${at}.guild`, 'expected a guild');
  if (!space.startsWith('space:')) fail('invalid_type', `${at}.space`, 'expected a space');
  const stalls = Object.freeze(array(source.stalls, `${at}.stalls`).map((entry, index) => {
    const here = `${at}.stalls[${index}]`, row = record(entry, here);
    if (Object.keys(row).some((key) => !['id', 'name', 'tileX', 'tileY'].includes(key))) fail('invalid_type', here, 'unknown field of a stall');
    return Object.freeze({ id: stringValue(row.id, `${here}.id`), name: stringValue(row.name, `${here}.name`), tileX: integer(row.tileX, `${here}.tileX`, 0, 65_535), tileY: integer(row.tileY, `${here}.tileY`, 0, 65_535) });
  }));
  const fields: MarketStallsFields = { guild: guild as `guild:${string}`, space: space as `space:${string}`, reachTiles: whole('reachTiles', 1, 4), rentBronze: whole('rentBronze', 0, 1_000_000),
    mostDays: whole('mostDays', 1, 60), mostGoods: whole('mostGoods', 1, 24), mostPriceBronze: whole('mostPriceBronze', 1, 100_000_000), stalls };
  if (stalls.length === 0 || new Set(stalls.map(({ id }) => id)).size !== stalls.length) fail('invalid_type', `${at}.stalls`, 'expected stalls with an id of their own');
  // Somebody who stands between two stalls must know which one they are served at.
  if (stalls.some((one, index) => stalls.slice(index + 1).some((other) => Math.max(Math.abs(one.tileX - other.tileX), Math.abs(one.tileY - other.tileY)) <= fields.reachTiles))) fail('invalid_type', `${at}.stalls`, 'expected stalls out of reach of each other');
  if (Object.keys(source).some((key) => !(key in fields))) fail('invalid_type', at, 'unknown balance field');
  return Object.freeze(fields);
}

function parseFarmVisitsFields(value: unknown): FarmVisitsFields {
  const at = '$.fields', source = record(value, at), whole = (key: string) => integer(source[key], `${at}.${key}`, 20, 1_000_000);
  const { firstWay, knocking, heardEverywhere } = source;
  if (firstWay !== 'mine' && firstWay !== 'friends' && firstWay !== 'everybody') return fail('invalid_type', `${at}.firstWay`, 'expected mine, friends or everybody');
  if (typeof knocking !== 'boolean') return fail('invalid_type', `${at}.knocking`, 'expected true or false');
  if (typeof heardEverywhere !== 'boolean') return fail('invalid_type', `${at}.heardEverywhere`, 'expected true or false');
  const fields: FarmVisitsFields = { firstWay, knocking, heardEverywhere, heardTicks: whole('heardTicks'), visitTicks: whole('visitTicks'), refusedTicks: whole('refusedTicks') };
  if (Object.keys(source).some((key) => !(key in fields))) fail('invalid_type', at, 'unknown balance field');
  return Object.freeze(fields);
}

function parseFarmhandsFields(value: unknown): FarmhandsFields {
  const at = '$.fields', source = record(value, at), whole = (key: string, least: number, most: number) => integer(source[key], `${at}.${key}`, least, most);
  const fields = {
    wagePerHour: whole('wagePerHour', 1, 10_000), mostDays: whole('mostDays', 1, 62), fromHour: whole('fromHour', 0, 22), untilHour: whole('untilHour', 1, 24),
    mostHands: whole('mostHands', 1, 16), workTiles: whole('workTiles', 1, 64), chestTiles: whole('chestTiles', 1, 32), speedFixed: whole('speedFixed', 1, 64),
    workTicks: whole('workTicks', 1, 1_200), lookTicks: whole('lookTicks', 1, 1_200), lostTicks: whole('lostTicks', 20, 12_000),
    basket: whole('basket', 1, 99), mostStars: whole('mostStars', 0, 4),
  };
  if (Object.keys(source).some((key) => !(key in fields))) fail('invalid_type', at, 'unknown balance field');
  if (fields.untilHour <= fields.fromHour) fail('invalid_type', `${at}.untilHour`, 'the day ends after it begins');
  return Object.freeze(fields);
}

function parseFarmLivestockFields(value: unknown): FarmLivestockFields {
  const at = '$.fields', source = record(value, at), bees = record(source.bees, `${at}.bees`);
  const whole = (key: string, least: number, most: number) => integer(source[key], `${at}.${key}`, least, most);
  const fields = {
    startCare: whole('startCare', 0, 100), leastCare: whole('leastCare', 0, 100), contentCare: whole('contentCare', 0, 100), plentyCare: whole('plentyCare', 0, 100),
    careFed: whole('careFed', 0, 100), careHungry: whole('careHungry', 0, 100), careStroked: whole('careStroked', 0, 100), careForgotten: whole('careForgotten', 0, 100),
    skillPoints: whole('skillPoints', 0, 100), catchUpDays: whole('catchUpDays', 1, 100), mostAnimals: whole('mostAnimals', 1, 100),
    outAtHour: whole('outAtHour', 0, 23), inAtHour: whole('inAtHour', 1, 24), roamTiles: whole('roamTiles', 1, 32), speedFixed: whole('speedFixed', 1, 64),
    bees: Object.freeze({
      reachTiles: integer(bees.reachTiles, `${at}.bees.reachTiles`, 1, 32), percentEach: integer(bees.percentEach, `${at}.bees.percentEach`, 0, 100),
      percentSort: integer(bees.percentSort, `${at}.bees.percentSort`, 0, 100), mostPercent: integer(bees.mostPercent, `${at}.bees.mostPercent`, 0, 500),
    }),
  };
  if (Object.keys(source).some((key) => !(key in fields)) || Object.keys(bees).some((key) => !(key in fields.bees))) fail('invalid_type', at, 'unknown balance field');
  if (fields.outAtHour >= fields.inAtHour) fail('invalid_type', `${at}.inAtHour`, 'the animals go out before they come in');
  return Object.freeze(fields);
}

function onlyKeys(source: Readonly<Record<string, unknown>>, at: string, keys: readonly string[]): void {
  if (Object.keys(source).some((key) => !keys.includes(key))) fail('invalid_type', at, 'unknown balance field');
}

function parseVillageBoardFields(value: unknown): VillageBoardFields {
  const at = '$.fields', source = record(value, at);
  onlyKeys(source, at, ['space', 'tileX', 'tileY', 'reachTiles', 'lists', 'gifts', 'thanks', 'leastGiftBronze', 'post']);
  const lists = array(source.lists, `${at}.lists`).map((entry, index): BoardListFields => {
    const path = `${at}.lists[${index}]`, list = record(entry, path);
    onlyKeys(list, path, ['id', 'npc', 'reason', 'days', 'posted', 'leastPercent', 'mostPercent', 'fullOrders', 'usedOrders', 'choices']);
    const id = stringValue(list.id, `${path}.id`), npc = stringValue(list.npc, `${path}.npc`);
    if (!/^[a-z][a-z0-9_]{0,31}$/u.test(id)) fail('invalid_type', `${path}.id`, 'expected a short id');
    if (!npc.startsWith('npc:')) fail('invalid_type', `${path}.npc`, 'expected an npc');
    const choices = array(list.choices, `${path}.choices`).map((option, position) => {
      const here = `${path}.choices[${position}]`, choice = record(option, here);
      onlyKeys(choice, here, ['item', 'quantity', 'bonusBronze']);
      return Object.freeze({ item: itemId(choice.item, `${here}.item`), quantity: integer(choice.quantity, `${here}.quantity`, 1, 999),
        bonusBronze: integer(choice.bonusBronze, `${here}.bonusBronze`, 0, 1_000_000) });
    });
    const posted = integer(list.posted, `${path}.posted`, 1, 8);
    if (choices.length < posted || new Set(choices.map(({ item }) => item)).size !== choices.length) {
      fail('invalid_type', `${path}.choices`, 'expected enough different goods');
    }
    const leastPercent = integer(list.leastPercent, `${path}.leastPercent`, 100, 1_000);
    return Object.freeze({
      id, npc: npc as BoardListFields['npc'], reason: stringValue(list.reason, `${path}.reason`),
      days: integer(list.days, `${path}.days`, 1, 28), posted, leastPercent,
      mostPercent: integer(list.mostPercent, `${path}.mostPercent`, leastPercent, 1_000),
      fullOrders: integer(list.fullOrders, `${path}.fullOrders`, 1, 1_000), usedOrders: integer(list.usedOrders, `${path}.usedOrders`, 1, 1_000),
      choices: Object.freeze(choices),
    });
  });
  if (lists.length < 1 || new Set(lists.map(({ id }) => id)).size !== lists.length) fail('invalid_type', `${at}.lists`, 'expected lists with ids of their own');
  const gifts = array(source.gifts ?? [], `${at}.gifts`).map((entry, index): BoardGiftFields => {
    const path = `${at}.gifts[${index}]`, gift = record(entry, path), id = stringValue(gift.id, `${path}.id`);
    onlyKeys(gift, path, ['id', 'name', 'reason', 'costBronze', 'things']);
    if (!/^[a-z][a-z0-9_]{0,31}$/u.test(id)) fail('invalid_type', `${path}.id`, 'expected a short id');
    const things = array(gift.things, `${path}.things`).map((thing, position) => {
      const here = `${path}.things[${position}]`, placed = record(thing, here), object = stringValue(placed.object, `${here}.object`);
      onlyKeys(placed, here, ['object', 'tileX', 'tileY']);
      if (!object.startsWith('object:')) fail('invalid_type', `${here}.object`, 'expected an object');
      return Object.freeze({ object: object as `object:${string}`, tileX: integer(placed.tileX, `${here}.tileX`, 0, 32_767), tileY: integer(placed.tileY, `${here}.tileY`, 0, 32_767) });
    });
    if (things.length < 1 || things.length > 16) fail('invalid_type', `${path}.things`, 'expected 1 to 16 things');
    return Object.freeze({ id, name: stringValue(gift.name, `${path}.name`), reason: stringValue(gift.reason, `${path}.reason`),
      costBronze: integer(gift.costBronze, `${path}.costBronze`, 1), things: Object.freeze(things) });
  });
  if (new Set(gifts.map(({ id }) => id)).size !== gifts.length) fail('invalid_type', `${at}.gifts`, 'expected gifts with ids of their own');
  const thanks = array(source.thanks ?? [], `${at}.thanks`).map((entry, index): BoardThanksFields => {
    const path = `${at}.thanks[${index}]`, title = record(entry, path);
    onlyKeys(title, path, ['title', 'givenBronze']);
    return Object.freeze({ title: stringValue(title.title, `${path}.title`), givenBronze: integer(title.givenBronze, `${path}.givenBronze`, 1) });
  });
  if (thanks.length > 32 || thanks.some(({ givenBronze }, index) => index > 0 && givenBronze <= thanks[index - 1]!.givenBronze)) fail('invalid_type', `${at}.thanks`, 'expected titles from the smallest gift to the largest');
  const space = stringValue(source.space, `${at}.space`);
  if (!space.startsWith('space:')) fail('invalid_type', `${at}.space`, 'expected a space');
  const post = source.post === undefined ? undefined : record(source.post, `${at}.post`);
  if (post !== undefined) onlyKeys(post, `${at}.post`, ['postageBronze', 'travelMinutes', 'mostWaiting']);
  const letters: BoardPostFields | undefined = post === undefined ? undefined : Object.freeze({
    postageBronze: integer(post.postageBronze, `${at}.post.postageBronze`, 0, 1_000_000), travelMinutes: integer(post.travelMinutes, `${at}.post.travelMinutes`, 0, 1_440),
    mostWaiting: integer(post.mostWaiting, `${at}.post.mostWaiting`, 1, 100) });
  return Object.freeze({ ...(letters === undefined ? {} : { post: letters }), gifts: Object.freeze(gifts), thanks: Object.freeze(thanks), leastGiftBronze: integer(source.leastGiftBronze ?? 100, `${at}.leastGiftBronze`, 1),
    space: space as VillageBoardFields['space'], tileX: integer(source.tileX, `${at}.tileX`, 0, 1_000_000),
    tileY: integer(source.tileY, `${at}.tileY`, 0, 1_000_000), reachTiles: integer(source.reachTiles, `${at}.reachTiles`, 1, 16), lists: Object.freeze(lists) });
}

function parseMailFields(value: unknown): MailFields {
  const at = '$.fields', source = record(value, at);
  onlyKeys(source, at, ['stampBronze', 'minutes', 'expressBronze', 'expressMinutes', 'mostPerDay', 'mostUnread', 'mostKept', 'mostCharacters', 'reachTiles', 'boxes', 'letters']);
  const number = (key: string, least: number, most: number) => integer(source[key], `${at}.${key}`, least, most);
  const named = <Id extends string>(entry: unknown, path: string, ...kinds: readonly string[]) => {
    const id = stringValue(entry, path);
    if (!kinds.some((kind) => id.startsWith(`${kind}:`))) fail('invalid_type', path, `expected the id of ${kinds.join(' or ')}`);
    return id as Id;
  };
  const boxes = array(source.boxes, `${at}.boxes`).map((entry, index): MailFields['boxes'][number] => {
    const path = `${at}.boxes[${index}]`, box = record(entry, path);
    onlyKeys(box, path, ['object', 'space', 'tileX', 'tileY']);
    return Object.freeze({ object: named<`object:${string}`>(box.object, `${path}.object`, 'object'), space: named<`space:${string}`>(box.space, `${path}.space`, 'space'),
      tileX: integer(box.tileX, `${path}.tileX`, 0, 1_000_000), tileY: integer(box.tileY, `${path}.tileY`, 0, 1_000_000) });
  });
  const letters = array(source.letters, `${at}.letters`).map((entry, index): MailFields['letters'][number] => {
    const path = `${at}.letters[${index}]`, letter = record(entry, path);
    onlyKeys(letter, path, ['id', 'from', 'title', 'text']);
    const id = stringValue(letter.id, `${path}.id`);
    if (!/^[a-z][a-z0-9_]*$/u.test(id)) fail('invalid_type', `${path}.id`, 'expected a plain id');
    return Object.freeze({ id, from: named<`npc:${string}`>(letter.from, `${path}.from`, 'npc', 'guild'), title: stringValue(letter.title, `${path}.title`), text: stringValue(letter.text, `${path}.text`) });
  });
  if (new Set(letters.map(({ id }) => id)).size !== letters.length) fail('invalid_type', `${at}.letters`, 'expected letters with ids of their own');
  const fields = { stampBronze: number('stampBronze', 0, 1_000_000), minutes: number('minutes', 0, 1_440), expressBronze: number('expressBronze', 1, 1_000_000), expressMinutes: number('expressMinutes', 0, 1_440),
    mostPerDay: number('mostPerDay', 1, 1_000), mostUnread: number('mostUnread', 1, 100), mostKept: number('mostKept', 1, 500), mostCharacters: number('mostCharacters', 1, 2_000), reachTiles: number('reachTiles', 1, 16),
    boxes: Object.freeze(boxes), letters: Object.freeze(letters) };
  if (fields.expressMinutes >= fields.minutes) fail('invalid_type', `${at}.expressMinutes`, 'express has to be sooner');
  return Object.freeze(fields);
}

function parseShopAppetiteFields(value: unknown): ShopAppetiteFields {
  const at = '$.fields', source = record(value, at);
  const known = ['tags', 'together', 'countBy', 'step', 'percents', 'restPercent', 'hours', 'sparedItem'];
  if (Object.keys(source).some((key) => !known.includes(key))) fail('invalid_type', at, 'unknown balance field');
  const numbers = (key: string, limit: number, maximum: number) => {
    const values = array(source[key], `${at}.${key}`).map((entry, index) => integer(entry, `${at}.${key}[${index}]`, 1, maximum));
    if (values.length < 1 || values.length > limit) fail('invalid_type', `${at}.${key}`, `expected 1 to ${limit} numbers`);
    return Object.freeze(values);
  };
  const percents = numbers('percents', 8, 100), restPercent = integer(source.restPercent, `${at}.restPercent`, 0, 100);
  if ([...percents, restPercent].some((percent, index, all) => index > 0 && percent > all[index - 1]!)) {
    fail('invalid_type', `${at}.percents`, 'a fuller shop never pays more');
  }
  const countBy = stringValue(source.countBy, `${at}.countBy`);
  if (countBy !== 'items' && countBy !== 'bronze') fail('invalid_type', `${at}.countBy`, `unknown count ${countBy}`);
  return Object.freeze({
    tags: Object.freeze(array(source.tags, `${at}.tags`).map((tag, index) => stringValue(tag, `${at}.tags[${index}]`))),
    together: booleanValue(source.together, `${at}.together`),
    countBy: countBy as ShopAppetiteFields['countBy'],
    step: numbers('step', 8, 1_000_000_000), percents, restPercent,
    hours: integer(source.hours, `${at}.hours`, 1, 24 * 7),
    ...(source.sparedItem === undefined ? {} : { sparedItem: itemId(source.sparedItem, `${at}.sparedItem`) }),
  });
}

export function parseBalanceDefinition(json: string | unknown): BalanceContentDefinition {
  const source = definitionRecord(json, 'balance');
  const group = stringValue(source.group, '$.group');
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)*$/u.test(group)) {
    fail('invalid_type', '$.group', `invalid balance group ${group}`);
  }
  const description = stringValue(source.description, '$.description');
  if (source.profile !== undefined) {
    const profile = stringValue(source.profile, '$.profile');
    if (profile === 'shop_wish') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseShopWishFields(source.fields),
      });
    }
    if (profile === 'farm_stars') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseFarmStarsFields(source.fields),
      });
    }
    if (profile === 'farm_livestock') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseFarmLivestockFields(source.fields),
      });
    }
    if (profile === 'farmers_union') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseFarmersUnionFields(source.fields),
      });
    }
    if (profile === 'market_stalls') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseMarketStallsFields(source.fields),
      });
    }
    if (profile === 'farm_visits') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseFarmVisitsFields(source.fields),
      });
    }
    if (profile === 'farmhands') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseFarmhandsFields(source.fields),
      });
    }
    if (profile === 'village_board') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseVillageBoardFields(source.fields),
      });
    }
    if (profile === 'mail') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseMailFields(source.fields),
      });
    }
    if (profile === 'shop_appetite') {
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile, fields: parseShopAppetiteFields(source.fields),
      });
    }
    if (profile !== 'character_combat' && profile !== 'world_policy' && profile !== 'residence_construction') {
      fail('invalid_type', '$.profile', `unknown balance profile ${profile}`);
    }
    if (source.fields !== undefined && source.values !== undefined) {
      fail('invalid_type', '$.fields', 'provide named fields or legacy values, never both');
    }
    const fieldNames: readonly string[] = BALANCE_FIELD_METADATA[profile].map(({ name }) => name);
    const fields = source.fields === undefined ? undefined : record(source.fields, '$.fields');
    if (fields !== undefined && Object.keys(fields).some((key) => !fieldNames.includes(key))) {
      fail('invalid_type', '$.fields', 'unknown balance field');
    }
    const rawValues = fields === undefined ? array(source.values, '$.values')
      : fieldNames.map((name) => fields[name]);
    const profilePath = fields === undefined ? '$.values' : '$.fields';
    const valuePath = (index: number) => fields === undefined ? `$.values[${index}]` : `$.fields.${fieldNames[index]}`;
    if (profile === 'residence_construction') {
      if (rawValues.length !== 12) {
        fail('invalid_type', profilePath, 'residence_construction profile requires 12 values');
      }
      const values = [
        integer(rawValues[0], valuePath(0), 1, 65_535),
        itemId(rawValues[1], valuePath(1)), itemId(rawValues[2], valuePath(2)),
        itemId(rawValues[3], valuePath(3)),
        ...rawValues.slice(4).map((value, index) => integer(value, valuePath(index + 4), 1, 8_192)),
      ] as unknown as ResidenceConstructionBalanceTuple;
      if (new Set(values.slice(1, 4)).size !== 3) {
        fail('invalid_type', profilePath, 'residence construction material items must be distinct');
      }
      return Object.freeze({
        ...base(source, 'balance'), group, description, profile,
        fields: balanceTupleFields(profile, values),
      }) as unknown as BalanceContentDefinition;
    }
    const values = rawValues.map((value, index) => (
      integer(value, valuePath(index))
    ));
    const expectedLength = profile === 'character_combat' ? 18 : 11;
    if (values.length !== expectedLength || values.some((value) => value <= 0)) {
      fail('invalid_type', profilePath, `${profile} profile requires ${expectedLength} positive integers`);
    }
    if (profile === 'world_policy') {
      const maximums = [100, 64, 10_000_000, 32_000, 1_024, 1_000_000,
        1_024, 1_024, 255, 255, 1_000_000] as const;
      if (values.some((value, index) => value > maximums[index]!)) {
        fail('invalid_type', profilePath, 'world policy value exceeds its supported bound');
      }
      if (values[5]! % values[4]! !== 0 || values[7]! > values[6]!) {
        fail('invalid_type', profilePath, 'world policy extent or generation radii are inconsistent');
      }
    }
    if (profile === 'character_combat' && (values[1]! > values[0]! || values[0]! > values[2]!)) {
      fail('invalid_type', profilePath, 'attribute minimum, base, and maximum are inconsistent');
    }
    return Object.freeze({
      ...base(source, 'balance'), group, description, profile,
      fields: balanceTupleFields(profile, values),
    }) as unknown as BalanceContentDefinition;
  }
  const unit = stringValue(source.unit, '$.unit');
  if (unit !== 'count' && unit !== 'bronze' && unit !== 'tiles') {
    fail('invalid_type', '$.unit', `unknown balance unit ${unit}`);
  }
  const supportCap = source.supportCap === undefined
    ? undefined : stringValue(source.supportCap, '$.supportCap');
  if (supportCap !== undefined && ![
    'itemsPerMutation', 'mutationsPerHour', 'teleportDistanceTiles',
    'skillPointsPerMutation', 'statDeltaPerMutation', 'walletDeltaBronzePerMutation',
  ].includes(supportCap)) fail('invalid_type', '$.supportCap', `unknown support cap ${supportCap}`);
  return Object.freeze({
    ...base(source, 'balance'),
    group,
    value: integer(source.value, '$.value'),
    unit: unit as BalanceUnit,
    description,
    ...(supportCap === undefined ? {} : { supportCap: supportCap as SupportCapCapability }),
  });
}

const STABLE_REFERENCE_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const STABLE_VARIANT_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

function stableReference(value: unknown, path: string): string {
  const reference = stringValue(value, path);
  if (!STABLE_REFERENCE_PATTERN.test(reference)) {
    fail('invalid_type', path, `invalid stable reference ${reference}`);
  }
  return reference;
}

function lootScalar(value: unknown, path: string): LootScalar {
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  return fail('invalid_type', path, 'expected a string, boolean, or safe integer');
}

function lootContextKey(value: unknown, path: string): string {
  const key = stringValue(value, path);
  if (!/^[A-Za-z][A-Za-z0-9_.]*$/.test(key)) fail('invalid_type', path, `invalid loot context key ${key}`);
  return key;
}

function parseLootCondition(value: unknown, path: string): LootCondition {
  const source = record(value, path);
  const arms = ['context', 'toolTierAtLeast', 'skillRank', 'rareRoll']
    .filter((key) => source[key] !== undefined);
  if (arms.length !== 1) fail('invalid_type', path, 'expected exactly one loot condition');
  if (source.context !== undefined) {
    const condition = record(source.context, `${path}.context`);
    const operator = stringValue(condition.operator, `${path}.context.operator`);
    if (operator !== 'eq' && operator !== 'gte' && operator !== 'lte') {
      fail('invalid_type', `${path}.context.operator`, `unknown comparison ${operator}`);
    }
    return { context: {
      key: lootContextKey(condition.key, `${path}.context.key`),
      operator,
      value: lootScalar(condition.value, `${path}.context.value`),
    } };
  }
  if (source.toolTierAtLeast !== undefined) {
    return { toolTierAtLeast: integer(source.toolTierAtLeast, `${path}.toolTierAtLeast`) };
  }
  if (source.skillRank !== undefined) {
    const condition = record(source.skillRank, `${path}.skillRank`);
    return { skillRank: {
      skill: stableReference(condition.skill, `${path}.skillRank.skill`),
      minimum: integer(condition.minimum, `${path}.skillRank.minimum`),
    } };
  }
  const condition = record(source.rareRoll, `${path}.rareRoll`);
  const comparison = stringValue(condition.comparison, `${path}.rareRoll.comparison`);
  if (comparison !== 'lt' && comparison !== 'gte') {
    fail('invalid_type', `${path}.rareRoll.comparison`, `unknown comparison ${comparison}`);
  }
  return { rareRoll: {
    seedTag: stringValue(condition.seedTag, `${path}.rareRoll.seedTag`),
    comparison,
    threshold: integer(condition.threshold, `${path}.rareRoll.threshold`),
    outOf: integer(condition.outOf, `${path}.rareRoll.outOf`, 1),
    ...(condition.rankKey === undefined ? {} : {
      rankKey: stableReference(condition.rankKey, `${path}.rareRoll.rankKey`),
    }),
    ...(condition.perRank === undefined ? {} : {
      perRank: integer(condition.perRank, `${path}.rareRoll.perRank`, Number.MIN_SAFE_INTEGER),
    }),
  } };
}

function parseLootEntry(value: unknown, path: string): LootEntryDefinition {
  const source = record(value, path);
  const target = record(source.target, `${path}.target`);
  const hasItem = target.item !== undefined;
  const hasLoot = target.loot !== undefined;
  if (hasItem === hasLoot) fail('invalid_type', `${path}.target`, 'expected exactly one item or loot target');
  return {
    id: stableReference(source.id, `${path}.id`),
    weight: integer(source.weight, `${path}.weight`, 1),
    ...(source.priority === undefined ? {} : {
      priority: integer(source.priority, `${path}.priority`, Number.MIN_SAFE_INTEGER),
    }),
    ...(source.conditions === undefined ? {} : {
      conditions: array(source.conditions, `${path}.conditions`)
        .map((condition, index) => parseLootCondition(condition, `${path}.conditions[${index}]`)),
    }),
    ...(source.flags === undefined ? {} : { flags: strings(source.flags, `${path}.flags`) }),
    target: hasItem ? {
      item: itemId(target.item, `${path}.target.item`),
      ...(target.recipe === undefined ? {} : { recipe: definitionId(target.recipe, 'recipe', `${path}.target.recipe`) as `recipe:${string}` }),
      min: integer(target.min, `${path}.target.min`, 1),
      max: integer(target.max, `${path}.target.max`, 1),
    } : {
      loot: definitionId(target.loot, 'loot', `${path}.target.loot`) as LootDefinitionId,
    },
  };
}

export function parseLootDefinition(json: string | unknown): LootContentDefinition {
  const source = definitionRecord(json, 'loot');
  const groups = array(source.groups, '$.groups').map((value, groupIndex) => {
    const path = `$.groups[${groupIndex}]`;
    const group = record(value, path);
    const entries = array(group.entries, `${path}.entries`)
      .map((entry, entryIndex) => parseLootEntry(entry, `${path}.entries[${entryIndex}]`));
    if (entries.length === 0) fail('invalid_type', `${path}.entries`, 'loot group needs at least one entry');
    return {
      id: stableReference(group.id, `${path}.id`),
      ...(group.rollTag === undefined ? {} : { rollTag: stringValue(group.rollTag, `${path}.rollTag`) }),
      ...(group.conditions === undefined ? {} : {
        conditions: array(group.conditions, `${path}.conditions`)
          .map((condition, index) => parseLootCondition(condition, `${path}.conditions[${index}]`)),
      }),
      entries,
    };
  });
  if (groups.length === 0) fail('invalid_type', '$.groups', 'loot definition needs at least one group');
  return Object.freeze({ ...base(source, 'loot'), groups });
}

function frameTuple(value: unknown, path: string): readonly [number, number, number] {
  const frames = array(value, path);
  if (frames.length !== 3) fail('invalid_type', path, 'expected left, middle, and right frames');
  return frames.map((frame, index) => integer(frame, `${path}[${index}]`)) as unknown as readonly [number, number, number];
}

function parseTilesetFaceRow(value: unknown, path: string): TilesetFaceRowDefinition {
  const source = record(value, path);
  return {
    id: stableReference(source.id, `${path}.id`),
    assetId: stableReference(source.assetId, `${path}.assetId`),
    frames: frameTuple(source.frames, `${path}.frames`),
    blocksMovement: booleanValue(source.blocksMovement, `${path}.blocksMovement`),
    blocksLight: booleanValue(source.blocksLight, `${path}.blocksLight`),
    ...(source.contributesHeight === undefined ? {} : {
      contributesHeight: booleanValue(source.contributesHeight, `${path}.contributesHeight`),
    }),
    ...(source.middleVariants === undefined ? {} : {
      middleVariants: array(source.middleVariants, `${path}.middleVariants`)
        .map((frame, index) => integer(frame, `${path}.middleVariants[${index}]`)),
    }),
  };
}

function parseTilesetTransition(value: unknown, path: string): TilesetTransitionDefinition {
  const source = record(value, path);
  const available = booleanValue(source.available, `${path}.available`);
  if (!available) {
    return { available: false, reason: stringValue(source.reason, `${path}.reason`) };
  }
  return {
    available: true,
    assetId: stableReference(source.assetId, `${path}.assetId`),
    variants: array(source.variants, `${path}.variants`).map((variant, index) => {
      const variantPath = `${path}.variants[${index}]`;
      const variantSource = record(variant, variantPath);
      const id = stringValue(variantSource.id, `${variantPath}.id`);
      if (!STABLE_VARIANT_PATTERN.test(id)) fail('invalid_type', `${variantPath}.id`, `invalid variant id ${id}`);
      return {
        id,
        frames: array(variantSource.frames, `${variantPath}.frames`)
          .map((frame, frameIndex) => integer(frame, `${variantPath}.frames[${frameIndex}]`)),
      };
    }).sort((left, right) => left.id.localeCompare(right.id)),
  };
}

export function parseTilesetDefinition(json: string | unknown): TilesetContentDefinition {
  const source = definitionRecord(json, 'tileset');
  const projectionStyle = stringValue(source.projectionStyle, '$.projectionStyle');
  if (projectionStyle !== 'raised' && projectionStyle !== 'interior') {
    fail('invalid_type', '$.projectionStyle', `unknown projection style ${projectionStyle}`);
  }
  const transitions = record(source.transitions, '$.transitions');
  const roleFrames = array(source.roleFrames, '$.roleFrames').map((entry, index) => {
    const path = `$.roleFrames[${index}]`;
    const frame = record(entry, path);
    const group = stringValue(frame.group, `${path}.group`);
    if (!(TILESET_ROLE_GROUPS as readonly string[]).includes(group)) {
      fail('invalid_type', `${path}.group`, `unknown tileset role group ${group}`);
    }
    return {
      group: group as TilesetRoleGroup,
      role: stableReference(frame.role, `${path}.role`),
      assetId: stableReference(frame.assetId, `${path}.assetId`),
      frame: integer(frame.frame, `${path}.frame`),
    };
  }).sort((left, right) => `${left.group}:${left.role}`.localeCompare(`${right.group}:${right.role}`));
  const unavailableRoleGroups = array(source.unavailableRoleGroups, '$.unavailableRoleGroups')
    .map((entry, index) => {
      const path = `$.unavailableRoleGroups[${index}]`;
      const unavailable = record(entry, path);
      const group = stringValue(unavailable.group, `${path}.group`);
      if (group !== 'inset' && group !== 'ledge_edge' && group !== 'ledge_inset') {
        fail('invalid_type', `${path}.group`, `role group ${group} cannot be unavailable`);
      }
      return {
        group: group as TilesetUnavailableRoleGroup['group'],
        reason: stringValue(unavailable.reason, `${path}.reason`),
      };
    }).sort((left, right) => left.group.localeCompare(right.group));
  const faceProfiles = array(source.faceProfiles, '$.faceProfiles').map((entry, index) => {
    const path = `$.faceProfiles[${index}]`;
    const profile = record(entry, path);
    return {
      id: stableReference(profile.id, `${path}.id`),
      rows: array(profile.rows, `${path}.rows`)
        .map((row, rowIndex) => parseTilesetFaceRow(row, `${path}.rows[${rowIndex}]`)),
      repeatRows: array(profile.repeatRows, `${path}.repeatRows`)
        .map((row, rowIndex) => parseTilesetFaceRow(row, `${path}.repeatRows[${rowIndex}]`)),
    };
  }).sort((left, right) => left.id.localeCompare(right.id));
  return Object.freeze({
    ...base(source, 'tileset'),
    ...(source.ruleCatalogue === undefined ? {} : { ruleCatalogue: parseRuleCatalogue(source.ruleCatalogue) }),
    engineVersion: integer(source.engineVersion, '$.engineVersion', 1),
    familyId: stableReference(source.familyId, '$.familyId'),
    projectionStyle,
    baseDatum: integer(source.baseDatum, '$.baseDatum', Number.MIN_SAFE_INTEGER),
    ...(source.fixedPlane === undefined ? {} : {
      fixedPlane: integer(source.fixedPlane, '$.fixedPlane', Number.MIN_SAFE_INTEGER),
    }),
    ...(source.projectionRowsPerLevel === undefined ? {} : {
      projectionRowsPerLevel: integer(source.projectionRowsPerLevel, '$.projectionRowsPerLevel'),
    }),
    faceClearanceRows: integer(source.faceClearanceRows, '$.faceClearanceRows'),
    ...(source.surfaceFamily === undefined ? {} : {
      surfaceFamily: stableReference(source.surfaceFamily, '$.surfaceFamily'),
    }),
    roleFrames,
    unavailableRoleGroups,
    faceProfiles,
    transitions: {
      ramp: parseTilesetTransition(transitions.ramp, '$.transitions.ramp'),
      stair: parseTilesetTransition(transitions.stair, '$.transitions.stair'),
      ladder: parseTilesetTransition(transitions.ladder, '$.transitions.ladder'),
    },
    assetIds: strings(source.assetIds, '$.assetIds')
      .map((assetId, index) => stableReference(assetId, `$.assetIds[${index}]`))
      .sort((left, right) => left.localeCompare(right)),
  });
}

export function parseContentDefinition(kind: string, json: string | unknown): SupportedContentDefinition {
  switch (kind) {
    case 'item': return parseItemDefinition(json);
    case 'recipe': return parseRecipeDefinition(json);
    case 'process': return parseProcessDefinition(json);
    case 'shop': return parseShopDefinition(json);
    case 'tileset': return parseTilesetDefinition(json);
    case 'object': return parseObjectDefinition(json);
    case 'frame': return parseFrameDefinition(json);
    case 'loot': return parseLootDefinition(json);
    case 'npc': return parseNpcDefinition(json);
    case 'dialogue': return parseDialogueDefinition(json);
    case 'quest': return parseQuestDefinition(json);
    case 'progression': return parseProgressionDefinition(json);
    case 'balance': return parseBalanceDefinition(json);
    case 'crop': return parseCropDefinition(json);
    case 'creature': return parseCreatureDefinition(json);
    case 'spawn': return parseSpawnDefinition(json);
    case 'space': return parseSpaceContentDefinition(json);
    case 'skill_tree': return parseSkillTreeDefinition(json);
    case 'effect': return parseEffectContentDefinition(json);
    case 'statistic': return parseStatisticDefinition(json);
    case 'upgrade': return parseUpgradeDefinition(json);
    case 'balance_group': return parseBalanceGroupDefinition(json);
    case 'resource': return parseResourceDefinition(json);
    case 'loadout': return parseLoadoutDefinition(json);
    case 'enemy': return parseEnemyDefinition(json);
    case 'encounter': return parseEncounterDefinition(json);
    case 'world_rules': return parseWorldRulesDefinition(json);
    case 'gear': return parseGearDefinition(json);
    case 'machine': return parseMachineDefinition(json);
    case 'spell': return parseSpellDefinition(json);
    case 'spell_trail': return parseSpellTrailDefinition(json);
    case 'weapon_kind': return parseWeaponKindDefinition(json);
    case 'place': return parsePlaceDefinition(json);
    case 'land_rules': return parseLandRulesDefinition(json);
    case 'town_law': return parseTownLawDefinition(json);
    case 'private_area': return parsePrivateAreaDefinition(json);
    case 'guild': return parseGuildDefinition(json);
    case 'gear_set': return parseGearSetDefinition(json);
    case 'dye': return parseDyeDefinition(json);
    case 'combat_ability': return parseCombatAbilityDefinition(json);
    case 'zone': return parseZoneDefinition(json);
    case 'sea': return parseSeaDefinition(json);
    default: return fail('kind_mismatch', '$.kind', `unsupported definition kind ${kind}`);
  }
}



export {
  parseObjectDefinition,
  type ObjectContentDefinition,
  type ObjectDefinitionId,
} from './object-definition.js';

export {
  parseLoadoutDefinition,
  type LoadoutContentDefinition,
  type LoadoutDefinitionId,
  type LoadoutEntryDefinition,
  type LoadoutRole,
  type PlayerAppearanceCatalogDefinition,
  type SprintAbilityContentDefinition,
} from './loadout-definition.js';
export {
  parseEncounterDefinition,
  parseEnemyDefinition,
  type EncounterContentDefinition,
  type EncounterDefinitionId,
  type EncounterRewardContentDefinition,
  type EnemyBehaviorEngine,
  type EnemyContentDefinition,
  type EnemyDefinitionId,
} from './outdoor-encounter-definition.js';
export {
  parseFrameDefinition,
  frameEntitySlotIndexes,
  type FrameContentDefinition,
  type FrameDefinitionId,
} from './frame-definition.js';
export type {
  LootCondition,
  LootContentDefinition,
  LootDefinitionId,
  LootDrop,
  LootEntryDefinition,
  LootGroupDefinition,
  LootRollContext,
  LootRollRequest,
  LootRollResult,
} from './loot-definition.js';
export {
  parseResourceDefinition,
  type ResourceContentDefinition,
  type ResourceDefinitionId,
  type ResourceDiscoveryKind,
  type ResourceFootprintDefinition,
  type ResourceInteractionMode,
  type ResourceVisualKind,
} from './resource-definition.js';
export {
  parseDialogueDefinition,
  parseNpcDefinition,
  parseQuestDefinition,
  type DialogueContentDefinition,
  type DialogueDefinitionId,
  type NpcContentDefinition,
  type NpcDefinitionId,
  type QuestContentDefinition,
  type QuestDefinitionId,
} from './npc-definition.js';
export {
  type BalanceContentDefinition,
  type BalanceDefinitionId,
  type BalanceUnit,
  type CharacterCombatBalanceContentDefinition,
  type CharacterCombatBalanceTuple,
  type ScalarBalanceContentDefinition,
  type FarmStarsContentDefinition,
  type ShopAppetiteContentDefinition,
  type ShopWishContentDefinition,
  type SupportCapCapability,
  type WorldPolicyBalanceContentDefinition,
  type WorldPolicyBalanceTuple,
} from './balance-definition.js';
export {
  compiledCropProjection,
  compiledStatisticProjection,
  parseBalanceGroupDefinition,
  parseCreatureDefinition,
  parseCropDefinition,
  parseEffectContentDefinition,
  parseSkillTreeDefinition,
  parseSpaceContentDefinition,
  parseSpawnDefinition,
  parseStatisticDefinition,
  parseUpgradeDefinition,
  type BalanceGroupContentDefinition,
  type BalanceGroupDefinitionId,
  type CreatureContentDefinition,
  type CreatureDefinitionId,
  type CropContentDefinition,
  type CropDefinitionId,
  type EffectContentDefinition,
  type EffectContentDefinitionId,
  type SkillTreeContentDefinition,
  type SkillTreeDefinitionId,
  type SpaceContentDefinition,
  type SpaceContentDefinitionId,
  type SpawnContentDefinition,
  type SpawnDefinitionId,
  type StatisticContentDefinition,
  type StatisticDefinitionId,
  type UpgradeContentDefinition,
  type UpgradeDefinitionId,
  type WorldContentDefinition,
} from './world-definition.js';

export {
  type GuildContentDefinition,
  type GuildDefinitionId,
  type GuildRankDefinition,
  type GuildReentryPriceKind,
  type GuildReentryRule,
} from './guild-definition.js';
export type { CombatAbilityContentDefinition, CombatAbilityDefinitionId } from './combat-ability-definition.js';

// Authoring schemas derive from the types parsed by this module.
export * from './field-schema.js';
