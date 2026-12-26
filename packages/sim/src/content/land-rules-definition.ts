import { ContentParseError } from './parse-contract.js';

export type LandRulesDefinitionId = `land_rules:${string}`;

export const LAND_RULESETS = ['friends', 'open'] as const;
export type LandRuleset = (typeof LAND_RULESETS)[number];

/** Kinds of land recognized by the rules table. */
export const LAND_KINDS = [
  'open_island',
  'village',
  'farm',
  'farm_house',
  'farm_cellar',
  'cave',
  'interior',
] as const;
export type LandKind = (typeof LAND_KINDS)[number];

/** Ordered roles on a piece of land. On land without an owner, every player is a `visitor`. */
export const LAND_ROLES = ['visitor', 'guest', 'worker', 'builder', 'owner'] as const;
export type LandRole = (typeof LAND_ROLES)[number];

/** Least role that may perform an action on a land, or `none` when nobody may. */
export const LAND_PERMISSIONS = ['any', 'guest', 'worker', 'builder', 'owner', 'none'] as const;
export type LandPermission = (typeof LAND_PERMISSIONS)[number];

/** Every player action governed by land ownership and place rules. */
export const LAND_ACTIONS = [
  'place',
  'build',
  'build_stair',
  'furnish',
  'take_down',
  'dig',
  'excavate',
  'till',
  'water',
  'plant',
  'harvest',
  'pick',
  'fell',
  'mine',
  'fish',
  'hunt',
  'fight',
  'use',
  'light_fire',
  'sit_indoor',
  'hang_rope',
  'found_farm',
  'enter_closed_farm',
  'manage_farm',
] as const;
export type LandAction = (typeof LAND_ACTIONS)[number];

export type LandActionRuleRow = Readonly<Record<LandKind, LandPermission>>;

/** Switches that turn on later steps without a new build; all start false today. */
export interface LandRulesSwitches {
  /** Step 3: allow each character to set up one camp on the island. */
  readonly campEnabled: boolean;
  /** Step 4: enable public village stations and rented beds. */
  readonly publicVillageStations: boolean;
  /** Step 6: refuse placing objects on the open island outside a character's camp. */
  readonly islandPlacementCampOnly: boolean;
  /** Step 7: refuse tilling and planting on the open island outside a camp or rented bed. */
  readonly islandCropsCampOnly: boolean;
  /** Step 8: pack unattended island objects into parcels after notice. */
  readonly islandCleanupEnabled: boolean;
  /** Step 9: pack long-absent players' farms into deeds on open worlds. */
  readonly inactiveFarmPackingEnabled: boolean;
  /** Step 10: close new farm deeds on the starting island once the homeland opens. */
  readonly startingIslandDeedsClosed: boolean;
}

export interface LandRulesContentDefinition {
  readonly id: LandRulesDefinitionId;
  readonly kind: 'land_rules';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: LandRulesDefinitionId;
  /** Which kind of world this table describes: a friends' world or an open world. */
  readonly ruleset: LandRuleset;
  /** At most one non-retired land_rules row is active for a world. */
  readonly active: boolean;
  /** Plain description shown in Studio. */
  readonly description: string;
  /** Switches for future steps; all start false so nothing changes for players yet. */
  readonly switches: LandRulesSwitches;
  /** Minimum role allowed for each action on each kind of land. */
  readonly rules: Readonly<Record<LandAction, LandActionRuleRow>>;
  /** Plain player-readable refusal text, keyed by refusal code. */
  readonly reasons: Readonly<Record<string, string>>;
}

const ID_PATTERN = /^land_rules:[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const CODE_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const TOP_KEYS = [
  'id', 'kind', 'schemaVersion', 'retired', 'replacement',
  'ruleset', 'active', 'description', 'switches', 'rules', 'reasons',
] as const;
const SWITCH_KEYS: readonly (keyof LandRulesSwitches)[] = [
  'campEnabled',
  'publicVillageStations',
  'islandPlacementCampOnly',
  'islandCropsCampOnly',
  'islandCleanupEnabled',
  'inactiveFarmPackingEnabled',
  'startingIslandDeedsClosed',
];

function expectRecord(value: unknown, path: string, allowedKeys?: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ContentParseError('invalid_type', path, 'expected object');
  }
  const record = value as Record<string, unknown>;
  if (allowedKeys !== undefined) {
    for (const key of Object.keys(record)) {
      if (!allowedKeys.includes(key)) {
        throw new ContentParseError('invalid_type', `${path}.${key}`, 'unknown field');
      }
    }
  }
  return record;
}

function expectBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new ContentParseError('invalid_type', path, 'expected boolean');
  return value;
}

function expectText(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new ContentParseError('invalid_type', path, `expected non-empty string up to ${maxLength} characters`);
  }
  return value;
}

function parseSwitches(value: unknown): LandRulesSwitches {
  const source = expectRecord(value, '$.switches', SWITCH_KEYS);
  return Object.freeze({
    campEnabled: expectBoolean(source['campEnabled'], '$.switches.campEnabled'),
    publicVillageStations: expectBoolean(source['publicVillageStations'], '$.switches.publicVillageStations'),
    islandPlacementCampOnly: expectBoolean(source['islandPlacementCampOnly'], '$.switches.islandPlacementCampOnly'),
    islandCropsCampOnly: expectBoolean(source['islandCropsCampOnly'], '$.switches.islandCropsCampOnly'),
    islandCleanupEnabled: expectBoolean(source['islandCleanupEnabled'], '$.switches.islandCleanupEnabled'),
    inactiveFarmPackingEnabled: expectBoolean(source['inactiveFarmPackingEnabled'], '$.switches.inactiveFarmPackingEnabled'),
    startingIslandDeedsClosed: expectBoolean(source['startingIslandDeedsClosed'], '$.switches.startingIslandDeedsClosed'),
  });
}

function parseRules(value: unknown): Readonly<Record<LandAction, LandActionRuleRow>> {
  const source = expectRecord(value, '$.rules', LAND_ACTIONS);
  const parsed = {} as Record<LandAction, LandActionRuleRow>;
  for (const action of LAND_ACTIONS) {
    const row = expectRecord(source[action], `$.rules.${action}`, LAND_KINDS);
    const parsedRow = {} as Record<LandKind, LandPermission>;
    for (const land of LAND_KINDS) {
      const permission = row[land];
      if (typeof permission !== 'string' || !(LAND_PERMISSIONS as readonly string[]).includes(permission)) {
        throw new ContentParseError(
          'invalid_type',
          `$.rules.${action}.${land}`,
          `expected one of ${LAND_PERMISSIONS.join(', ')}`,
        );
      }
      parsedRow[land] = permission as LandPermission;
    }
    parsed[action] = Object.freeze(parsedRow);
  }
  return Object.freeze(parsed);
}

function parseReasons(value: unknown): Readonly<Record<string, string>> {
  const source = expectRecord(value, '$.reasons');
  const parsed: Record<string, string> = {};
  for (const [code, text] of Object.entries(source)) {
    if (!CODE_PATTERN.test(code)) {
      throw new ContentParseError('invalid_type', `$.reasons.${code}`, 'expected snake_case refusal code');
    }
    parsed[code] = expectText(text, `$.reasons.${code}`, 120);
  }
  return Object.freeze(parsed);
}

export function parseLandRulesDefinition(value: string | unknown): LandRulesContentDefinition {
  let source: unknown = value;
  if (typeof source === 'string') {
    try { source = JSON.parse(source) as unknown; }
    catch { throw new ContentParseError('invalid_json', '$', 'invalid land rules JSON'); }
  }
  const row = expectRecord(source, '$', TOP_KEYS);
  if (row['kind'] !== 'land_rules') throw new ContentParseError('kind_mismatch', '$.kind', 'expected land_rules');
  if (row['schemaVersion'] !== 1) throw new ContentParseError('unsupported_schema_version', '$.schemaVersion', 'expected schema 1');
  if (typeof row['id'] !== 'string' || !ID_PATTERN.test(row['id'])) {
    throw new ContentParseError('invalid_id', '$.id', 'expected land_rules identifier');
  }
  if (typeof row['ruleset'] !== 'string' || !(LAND_RULESETS as readonly string[]).includes(row['ruleset'])) {
    throw new ContentParseError('invalid_type', '$.ruleset', `expected ${LAND_RULESETS.join(' or ')}`);
  }
  if (row['retired'] !== undefined && typeof row['retired'] !== 'boolean') {
    throw new ContentParseError('invalid_type', '$.retired', 'expected boolean');
  }
  if (row['replacement'] !== undefined && (typeof row['replacement'] !== 'string' || !ID_PATTERN.test(row['replacement']))) {
    throw new ContentParseError('invalid_id', '$.replacement', 'expected land_rules identifier');
  }
  return Object.freeze({
    id: row['id'] as LandRulesDefinitionId,
    kind: 'land_rules',
    schemaVersion: 1,
    ...(row['retired'] === undefined ? {} : { retired: row['retired'] as boolean }),
    ...(row['replacement'] === undefined ? {} : { replacement: row['replacement'] as LandRulesDefinitionId }),
    ruleset: row['ruleset'] as LandRuleset,
    active: expectBoolean(row['active'], '$.active'),
    description: expectText(row['description'], '$.description', 200),
    switches: parseSwitches(row['switches']),
    rules: parseRules(row['rules']),
    reasons: parseReasons(row['reasons']),
  });
}
