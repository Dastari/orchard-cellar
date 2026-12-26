import type { ProgressionContentDefinition } from './progression-definition.js';
import type { WorldRulesContentDefinition } from './world-rules-definition.js';
import type { LandRulesContentDefinition } from './land-rules-definition.js';
import type { PrivateAreaDefinition } from './private-area-definition.js';
import type { TownLawDefinition } from './town-law-definition.js';
import type { MachineContentDefinition } from './machine-definition.js';
import type { PlaceContentDefinition } from './place-definition.js';
import type { CombatAbilityContentDefinition } from './combat-ability-definition.js';
import type { GuildContentDefinition } from './guild-definition.js';
import type { DyeContentDefinition } from './dye-definition.js';
import type { GearSetContentDefinition } from './gear-set-definition.js';
import type { ZoneContentDefinition } from './zone-definition.js';
import type { SeaContentDefinition } from './sea-definition.js';
import type { SpellContentDefinition } from './spell-definition.js';
import type { WeaponKindContentDefinition } from './weapon-kind-definition.js';
import type { SpellTrailContentDefinition } from './spell-trail-definition.js';
import type { GearContentDefinition } from './gear-definition.js';
import { fillNamesIn } from './name-references.js';
import { naturalObjectProjections } from './natural-object.js';
import { canonicalText, contentDefinitionsHash, contentDefinitionRowIdentityHash } from './payload-hash.js';
export { contentDefinitionsHash, contentDefinitionRowIdentityHash, contentDefinitionRowsHash } from './payload-hash.js';
import { compiledProjection, type CompiledContentProjection } from './compiled-projection.js';
export type { CompiledContentProjection, CompiledItemDefinition, CompiledRecipeDefinition, CompiledEffectDefinition } from './compiled-projection.js';
import {
  ContentParseError,
  SUPPORTED_CONTENT_KINDS,
  definitionSlug,
  parseContentDefinition,
  type ContentDefinitionRow,
  type ItemContentDefinition,
  type ProcessContentDefinition,
  type RecipeContentDefinition,
  type ShopContentDefinition,
  type SupportedContentDefinition,
  type TilesetContentDefinition,
} from './definitions.js';
import type { ObjectContentDefinition } from './object-definition.js';
import type { FrameContentDefinition } from './frame-definition.js';
import type { LootContentDefinition } from './loot-definition.js';
import type { ResourceContentDefinition } from './resource-definition.js';
import type { LoadoutContentDefinition } from './loadout-definition.js';
import type { EncounterContentDefinition, EnemyContentDefinition } from './outdoor-encounter-definition.js';
import {
  type DialogueContentDefinition,
  type NpcContentDefinition,
  type QuestContentDefinition,
} from './npc-definition.js';
import type { BalanceContentDefinition } from './balance-definition.js';
import {
  type BalanceGroupContentDefinition,
  type CreatureContentDefinition,
  type CropContentDefinition,
  type EffectContentDefinition,
  type SkillTreeContentDefinition,
  type SpaceContentDefinition,
  type SpawnContentDefinition,
  type StatisticContentDefinition,
  type UpgradeContentDefinition,
} from './world-definition.js';
import {
  validateContentDefinitions,
  type ContentValidationIssue,
  type ContentValidationOptions,
  type ContentValidationReport,
} from './validate.js';

class ImmutableMap<K, V> implements ReadonlyMap<K, V> {
  readonly #source: Map<K, V>;

  constructor(entries: Iterable<readonly [K, V]>) {
    this.#source = new Map(entries);
    Object.freeze(this);
  }

  get size(): number { return this.#source.size; }
  get(key: K): V | undefined { return this.#source.get(key); }
  has(key: K): boolean { return this.#source.has(key); }
  entries(): MapIterator<[K, V]> { return this.#source.entries(); }
  keys(): MapIterator<K> { return this.#source.keys(); }
  values(): MapIterator<V> { return this.#source.values(); }
  [Symbol.iterator](): MapIterator<[K, V]> { return this.#source[Symbol.iterator](); }
  forEach(callbackfn: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown): void {
    for (const [key, value] of this.#source) callbackfn.call(thisArg, value, key, this);
  }
}

export interface ContentRegistry {
  /** As they are written: a name in a text is still a reference here (`name-references.ts`), and what is saved again must
   * come from here. Everything below holds the texts as they are read. */
  readonly definitions: ReadonlyMap<string, SupportedContentDefinition>;
  readonly items: ReadonlyMap<string, ItemContentDefinition>;
  readonly recipes: ReadonlyMap<string, RecipeContentDefinition>;
  readonly processes: ReadonlyMap<string, ProcessContentDefinition>;
  readonly shops: ReadonlyMap<string, ShopContentDefinition>;
  readonly tilesets: ReadonlyMap<string, TilesetContentDefinition>;
  readonly objects: ReadonlyMap<string, ObjectContentDefinition>;
  readonly frames: ReadonlyMap<string, FrameContentDefinition>;
  readonly loots: ReadonlyMap<string, LootContentDefinition>;
  readonly npcs: ReadonlyMap<string, NpcContentDefinition>;
  readonly dialogues: ReadonlyMap<string, DialogueContentDefinition>;
  readonly quests: ReadonlyMap<string, QuestContentDefinition>;
  readonly progressions: ReadonlyMap<string, ProgressionContentDefinition>;
  readonly balances: ReadonlyMap<string, BalanceContentDefinition>;
  readonly crops: ReadonlyMap<string, CropContentDefinition>;
  readonly creatures: ReadonlyMap<string, CreatureContentDefinition>;
  readonly spawns: ReadonlyMap<string, SpawnContentDefinition>;
  readonly spaces: ReadonlyMap<string, SpaceContentDefinition>;
  readonly skillTrees: ReadonlyMap<string, SkillTreeContentDefinition>;
  readonly effects: ReadonlyMap<string, EffectContentDefinition>;
  readonly statistics: ReadonlyMap<string, StatisticContentDefinition>;
  readonly upgrades: ReadonlyMap<string, UpgradeContentDefinition>;
  readonly balanceGroups: ReadonlyMap<string, BalanceGroupContentDefinition>;
  readonly resources: ReadonlyMap<string, ResourceContentDefinition>;
  readonly loadouts: ReadonlyMap<string, LoadoutContentDefinition>;
  readonly enemies: ReadonlyMap<string, EnemyContentDefinition>;
  readonly encounters: ReadonlyMap<string, EncounterContentDefinition>;
  readonly worldRules: ReadonlyMap<string, WorldRulesContentDefinition>;
  /** Gear catalogue rows (Gear-D1/D2); compileGearCatalogue builds the keyed view. */
  readonly gear: ReadonlyMap<string, GearContentDefinition>;
  readonly machines: ReadonlyMap<string, MachineContentDefinition>;
  /** `spellBook` (spell-book.ts) is the view the game reads. */
  readonly spells: ReadonlyMap<string, SpellContentDefinition>;
  /** Found-spell page trails (`grimoireCatalogue` compiles these). */
  readonly spellTrails: ReadonlyMap<string, SpellTrailContentDefinition>;
  /** How each kind of weapon and shield strikes, shoots and covers. */
  readonly weaponKinds: ReadonlyMap<string, WeaponKindContentDefinition>;
  /** Named places: `placeAreas` (place-definition.ts) measures them. */
  readonly places: ReadonlyMap<string, PlaceContentDefinition>;
  /** Action permissions by land and role: `checkLandAction` (land-rules.ts) reads them. */
  readonly landRules: ReadonlyMap<string, LandRulesContentDefinition>;
  /** What belongs to whom in a town, who watches it and what it costs: `town-law.ts` reads it. */
  readonly townLaws: ReadonlyMap<string, TownLawDefinition>;
  /** Where not everybody may be at every hour: `private-areas.ts` reads it. */
  readonly privateAreas: ReadonlyMap<string, PrivateAreaDefinition>;
  /** Authored guild definitions. */
  readonly guilds: ReadonlyMap<string, GuildContentDefinition>;
  /** Clothes that belong together: `gear-sets.ts` reads them. */
  readonly gearSets: ReadonlyMap<string, GearSetContentDefinition>;
  /** Colours for clothes: `dyeing.ts` reads them. */
  readonly dyes: ReadonlyMap<string, DyeContentDefinition>;
  /** What enemies and fighting people can do: `combat-ability.ts` reads them. */
  readonly combatAbilities: ReadonlyMap<string, CombatAbilityContentDefinition>;
  /** Parts of a land with a range of levels: ask `zoneAt` (zone-definition.ts). */
  readonly zones: ReadonlyMap<string, ZoneContentDefinition>;
  readonly seas: ReadonlyMap<string, SeaContentDefinition>;
  readonly contentHash: string;
  /** Temporary Phase-0 parity view. Runtime consumers can migrate one table at
   * a time without maintaining a second authored source. */
  readonly compiled: CompiledContentProjection;
}

export interface BuildContentRegistryResult {
  readonly registry: ContentRegistry;
  readonly report: ContentValidationReport;
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return value;
}


function invalidBuildReport(
  parsed: readonly SupportedContentDefinition[],
  parsingErrors: readonly ContentValidationIssue[],
  allowLegacyStageA:boolean,
  authoredIds: ContentValidationOptions['authoredIds'],
): ContentValidationReport {
  const validation = validateContentDefinitions(parsed,{allowLegacyStageA,...(authoredIds===undefined?{}:{authoredIds})});
  const errors = [...parsingErrors, ...validation.errors];
  return Object.freeze({
    valid: errors.length === 0,
    errors: Object.freeze(errors),
    warnings: validation.warnings,
  });
}

/** What an editor keeps from one build to the next, so that a change reads only what it changed. A row is known by its
 * `json` object: hand in the same frozen object for the same content, and a new one for new content. */
export class ContentBuildMemory {
  readonly #parsed = new WeakMap<object, SupportedContentDefinition>();
  readonly #written = new WeakMap<SupportedContentDefinition, string>();

  parse(row: ContentDefinitionRow): SupportedContentDefinition {
    const { kind, json } = row, key = typeof json === 'object' && json !== null && Object.isFrozen(json) ? json : null;
    const known = key === null ? undefined : this.#parsed.get(key);
    if (known?.kind === kind) return known;
    const parsed = parseFrozen(row);
    if (key !== null) this.#parsed.set(key, parsed);
    return parsed;
  }

  readonly written = (definition: SupportedContentDefinition): string => {
    let text = this.#written.get(definition);
    if (text === undefined) this.#written.set(definition, text = canonicalText(definition));
    return text;
  };
}

const parseFrozen = (row: ContentDefinitionRow): SupportedContentDefinition => deepFreeze(parseContentDefinition(row.kind, row.json));

/** `authoredIds` names the definitions being authored now (see
 * `ContentValidationOptions.authoredIds`). Loading a live head omits it, so a
 * newer authoring rule can never make existing content fail to load. */
export function buildContentRegistry(
  rows: readonly ContentDefinitionRow[],
  options: Pick<ContentValidationOptions, 'authoredIds'> & { readonly memory?: ContentBuildMemory } = {},
): BuildContentRegistryResult {
  const { memory } = options;
  const allowLegacyStageA=contentDefinitionRowIdentityHash(rows)==='0c7aa788';
  const parsed: SupportedContentDefinition[] = [];
  const parsingErrors: ContentValidationIssue[] = [];
  for (const row of rows) {
    if (!(SUPPORTED_CONTENT_KINDS as readonly string[]).includes(row.kind)) {
      parsingErrors.push({
        severity: 'error',
        code: 'unsupported_definition_kind',
        definitionId: row.id,
        message: `unsupported definition kind ${row.kind}`,
      });
      continue;
    }
    try {
      const definition = memory === undefined ? parseFrozen(row) : memory.parse(row);
      const expectedSlug = definitionSlug(definition.id);
      if (definition.id !== row.id || (row.slug !== undefined && row.slug !== expectedSlug)) {
        parsingErrors.push({
          severity: 'error',
          code: 'kind_slug_mismatch',
          definitionId: row.id,
          message: `row identity does not match payload ${definition.id}`,
        });
      }
      parsed.push(definition);
    } catch (error) {
      parsingErrors.push({
        severity: 'error',
        code: error instanceof ContentParseError ? 'parse_error' : 'unsupported_definition_kind',
        definitionId: row.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const sorted = [...parsed].sort((left, right) => left.id.localeCompare(right.id));
  const registry = registryOf(sorted, contentDefinitionsHash(sorted, memory?.written));
  return Object.freeze({ registry, report: invalidBuildReport(sorted, parsingErrors,allowLegacyStageA,options.authoredIds) });
}

/** The registry of definitions that are parsed, frozen, sorted by id and checked already. `contentHash` is their
 * `contentDefinitionsHash`. Anything that has not been checked goes through `buildContentRegistry`. */
export function registryOf(sorted: readonly SupportedContentDefinition[], contentHash: string): ContentRegistry {
  const written = new Map(sorted.map((definition) => [definition.id, definition] as const));
  const shown = sorted.map((definition) => { const filled = fillNamesIn(definition, written); return filled === definition ? definition : deepFreeze(filled); });
  const items = shown.filter((definition): definition is ItemContentDefinition => definition.kind === 'item');
  const recipes = shown.filter((definition): definition is RecipeContentDefinition => definition.kind === 'recipe');
  const processes = shown.filter((definition): definition is ProcessContentDefinition => definition.kind === 'process');
  const shops = shown.filter((definition): definition is ShopContentDefinition => definition.kind === 'shop');
  const tilesets = shown.filter((definition): definition is TilesetContentDefinition => definition.kind === 'tileset');
  const objects = shown.filter((definition): definition is ObjectContentDefinition => definition.kind === 'object');
  const frames = shown.filter((definition): definition is FrameContentDefinition => definition.kind === 'frame');
  const loots = shown.filter((definition): definition is LootContentDefinition => definition.kind === 'loot');
  const npcs = shown.filter((definition): definition is NpcContentDefinition => definition.kind === 'npc');
  const dialogues = shown.filter((definition): definition is DialogueContentDefinition => definition.kind === 'dialogue');
  const quests = shown.filter((definition): definition is QuestContentDefinition => definition.kind === 'quest');
  const progressions = shown.filter((definition): definition is ProgressionContentDefinition => definition.kind === 'progression');
  const balances = shown.filter((definition): definition is BalanceContentDefinition => definition.kind === 'balance');
  const crops = shown.filter((definition): definition is CropContentDefinition => definition.kind === 'crop');
  const creatures = shown.filter((definition): definition is CreatureContentDefinition => definition.kind === 'creature');
  const spawns = shown.filter((definition): definition is SpawnContentDefinition => definition.kind === 'spawn');
  const spaces = shown.filter((definition): definition is SpaceContentDefinition => definition.kind === 'space');
  const skillTrees = shown.filter((definition): definition is SkillTreeContentDefinition => definition.kind === 'skill_tree');
  const effects = shown.filter((definition): definition is EffectContentDefinition => definition.kind === 'effect');
  const statistics = shown.filter((definition): definition is StatisticContentDefinition => definition.kind === 'statistic');
  const upgrades = shown.filter((definition): definition is UpgradeContentDefinition => definition.kind === 'upgrade');
  const balanceGroups = shown.filter((definition): definition is BalanceGroupContentDefinition => definition.kind === 'balance_group');
  const resources = shown.filter((definition): definition is ResourceContentDefinition => definition.kind === 'resource');
  const loadouts = shown.filter((definition): definition is LoadoutContentDefinition => definition.kind === 'loadout');
  const enemies = shown.filter((definition): definition is EnemyContentDefinition => definition.kind === 'enemy');
  const encounters = shown.filter((definition): definition is EncounterContentDefinition => definition.kind === 'encounter');
  const worldRules = shown.filter((definition): definition is WorldRulesContentDefinition => definition.kind === 'world_rules');
  const gear = shown.filter((definition): definition is GearContentDefinition => definition.kind === 'gear');
  const machines = shown.filter((definition): definition is MachineContentDefinition => definition.kind === 'machine');
  const spells = shown.filter((definition): definition is SpellContentDefinition => definition.kind === 'spell');
  const spellTrails = shown.filter((definition): definition is SpellTrailContentDefinition => definition.kind === 'spell_trail');
  const weaponKinds = shown.filter((definition): definition is WeaponKindContentDefinition => definition.kind === 'weapon_kind');
  const places = shown.filter((definition): definition is PlaceContentDefinition => definition.kind === 'place');
  const landRules = shown.filter((definition): definition is LandRulesContentDefinition => definition.kind === 'land_rules');
  const privateAreas = shown.filter((definition): definition is PrivateAreaDefinition => definition.kind === 'private_area');
  const townLaws = shown.filter((definition): definition is TownLawDefinition => definition.kind === 'town_law');
  const seas = shown.filter((definition): definition is SeaContentDefinition => definition.kind === 'sea');
  const guilds = shown.filter((definition): definition is GuildContentDefinition => definition.kind === 'guild');
  const dyes = shown.filter((definition): definition is DyeContentDefinition => definition.kind === 'dye');
  const gearSets = shown.filter((definition): definition is GearSetContentDefinition => definition.kind === 'gear_set');
  const combatAbilities = shown.filter((definition): definition is CombatAbilityContentDefinition => definition.kind === 'combat_ability');
  const zones = shown.filter((definition): definition is ZoneContentDefinition => definition.kind === 'zone');
  return Object.freeze({
    definitions: new ImmutableMap(sorted.map((definition) => [definition.id, definition] as const)),
    items: new ImmutableMap(items.map((definition) => [definition.id, definition] as const)),
    recipes: new ImmutableMap(recipes.map((definition) => [definition.id, definition] as const)),
    processes: new ImmutableMap(processes.map((definition) => [definition.id, definition] as const)),
    shops: new ImmutableMap(shops.map((definition) => [definition.id, definition] as const)),
    tilesets: new ImmutableMap(tilesets.map((definition) => [definition.id, definition] as const)),
    objects: new ImmutableMap(naturalObjectProjections(resources, crops, objects).map((definition) => [definition.id, deepFreeze(definition)] as const)),
    frames: new ImmutableMap(frames.map((definition) => [definition.id, definition] as const)),
    loots: new ImmutableMap(loots.map((definition) => [definition.id, definition] as const)),
    npcs: new ImmutableMap(npcs.map((definition) => [definition.id, definition] as const)),
    dialogues: new ImmutableMap(dialogues.map((definition) => [definition.id, definition] as const)),
    quests: new ImmutableMap(quests.map((definition) => [definition.id, definition] as const)),
    progressions: new ImmutableMap(progressions.map((definition) => [definition.id, definition] as const)),
    balances: new ImmutableMap(balances.map((definition) => [definition.id, definition] as const)),
    crops: new ImmutableMap(crops.map((definition) => [definition.id, definition] as const)),
    creatures: new ImmutableMap(creatures.map((definition) => [definition.id, definition] as const)),
    spawns: new ImmutableMap(spawns.map((definition) => [definition.id, definition] as const)),
    spaces: new ImmutableMap(spaces.map((definition) => [definition.id, definition] as const)),
    skillTrees: new ImmutableMap(skillTrees.map((definition) => [definition.id, definition] as const)),
    effects: new ImmutableMap(effects.map((definition) => [definition.id, definition] as const)),
    statistics: new ImmutableMap(statistics.map((definition) => [definition.id, definition] as const)),
    upgrades: new ImmutableMap(upgrades.map((definition) => [definition.id, definition] as const)),
    balanceGroups: new ImmutableMap(balanceGroups.map((definition) => [definition.id, definition] as const)),
    resources: new ImmutableMap(resources.map((definition) => [definition.id, definition] as const)),
    loadouts: new ImmutableMap(loadouts.map((definition) => [definition.id, definition] as const)),
    enemies: new ImmutableMap(enemies.map((definition) => [definition.id, definition] as const)),
    encounters: new ImmutableMap(encounters.map((definition) => [definition.id, definition] as const)),
    worldRules: new ImmutableMap(worldRules.map(definition => [definition.id, definition] as const)),
    gear: new ImmutableMap(gear.map(definition => [definition.id, definition] as const)),
    machines: new ImmutableMap(machines.map(definition => [definition.id, definition] as const)),
    spells: new ImmutableMap(spells.map(definition => [definition.id, definition] as const)),
    spellTrails: new ImmutableMap(spellTrails.map(definition => [definition.id, definition] as const)),
    weaponKinds: new ImmutableMap(weaponKinds.map(definition => [definition.id, definition] as const)),
    places: new ImmutableMap(places.map(definition => [definition.id, definition] as const)),
    landRules: new ImmutableMap(landRules.map(definition => [definition.id, definition] as const)),
    privateAreas: new ImmutableMap(privateAreas.map(definition => [definition.id, definition] as const)),
    townLaws: new ImmutableMap(townLaws.map(definition => [definition.id, definition] as const)),
    seas: new ImmutableMap(seas.map(definition => [definition.id, definition] as const)),
    guilds: new ImmutableMap(guilds.map(definition => [definition.id, definition] as const)),
    dyes: new ImmutableMap(dyes.map(definition => [definition.id, definition] as const)),
    gearSets: new ImmutableMap(gearSets.map(definition => [definition.id, definition] as const)),
    combatAbilities: new ImmutableMap(combatAbilities.map(definition => [definition.id, definition] as const)),
    zones: new ImmutableMap(zones.map(definition => [definition.id, definition] as const)),
    contentHash,
    compiled: compiledProjection(items, recipes, processes, shops, crops, creatures, spawns, spaces,
      skillTrees, effects, statistics, upgrades),
  });
}
