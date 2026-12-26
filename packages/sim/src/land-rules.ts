import type { HomesteadEffectiveRole } from './homestead-access.js';
import { TOPSIDE_SPACE_ID, type SpaceGenerator } from './spaces.js';
import type { ContentRegistry } from './content/registry.js';
import {
  LAND_ROLES,
  type LandAction,
  type LandActionRuleRow,
  type LandKind,
  type LandPermission,
  type LandRole,
  type LandRulesContentDefinition,
} from './content/land-rules-definition.js';

export type LandRulesSource =
  | Pick<ContentRegistry, 'landRules'>
  | LandRulesContentDefinition
  | null
  | undefined;

export interface LandClassificationInput {
  readonly spaceId: number;
  readonly generator?: SpaceGenerator | string | undefined;
  /** Non-null when the space belongs to a player's homestead (farm, residence, or cellar). */
  readonly home?: { readonly spaceId: number; readonly residenceSpaceId?: number | undefined } | null;
  /** True when the tile lies in a protected settlement such as Willowharbour. */
  readonly isProtected?: boolean;
}

export interface LandActionQuery {
  readonly land: LandKind;
  readonly role: LandRole;
  readonly action: LandAction;
  readonly outsideIsland?: boolean;
  /** Launches keep the normal build permission and have their own limit afloat. */
  readonly boatLaunch?: boolean | undefined;
  /** Admin space flag (`space_admin_flag.buildAllowed`). When false, modification is refused. */
  readonly buildAllowed?: boolean | undefined;
  /** True when the tile lies inside the player's own camp (prepared for Step 3 / 6 / 7). */
  readonly inCamp?: boolean | undefined;
  /** True when the tile is a rented bed (prepared for Step 4 / 7). */
  readonly inRentedBed?: boolean | undefined;
  /** True when the farm is a terrain-backed farm land that supports cliff stairs. */
  readonly farmLand?: boolean | undefined;
}

export type LandActionDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      /** Legacy authority error code, kept unchanged for existing callers and tests. */
      readonly code: string;
      /** Plain player-readable reason why the action is refused here. */
      readonly reason: string;
    };

const ROLE_ORDER: Readonly<Record<LandRole, number>> = Object.freeze({
  visitor: 0,
  guest: 1,
  worker: 2,
  builder: 3,
  owner: 4,
});

const WORLD_MOD_ROW: LandActionRuleRow = Object.freeze({
  open_island: 'any',
  village: 'any',
  farm: 'worker',
  farm_house: 'worker',
  farm_cellar: 'worker',
  cave: 'none',
  interior: 'none',
});

const FARM_SOIL_ROW: LandActionRuleRow = Object.freeze({
  open_island: 'any',
  village: 'any',
  farm: 'worker',
  farm_house: 'none',
  farm_cellar: 'worker',
  cave: 'none',
  interior: 'none',
});

const DEFAULT_REASONS: Readonly<Record<string, string>> = Object.freeze({
  homestead_owner_required: "You cannot do that on someone else's land",
  homestead_builder_required: 'Ask the farm owner for the builder role to build here',
  space_build_disabled: 'Building is turned off here',
  furniture_requires_residence: 'Furniture goes inside your home',
  farm_stair_needs_farm: 'Only on a farm with cliffs',
  cellar_only: 'This can only be done in a cellar',
  rope_outdoors_only: 'There is no wall for a rope in here',
  homestead_topside_only: 'A farm can only be founded on the island',
  homestead_private: 'The owner has closed this farm',
  homestead_gate_owner_only: 'Only the farm owner can open or close the gate',
  protected_place: 'No fighting or harmful magic here',
  island_placement_camp_only: 'This belongs in your camp or on your farm',
  island_crops_camp_only: 'Plant in your camp, a rented bed or your farm',
  starting_island_deeds_closed: 'New farms are founded on the homeland',
  action_not_allowed_here: 'You cannot do that here',
});

/** Compatibility fallback matching today's rules when a minimal synthetic registry omits `land_rules`. */
export const TODAY_LAND_RULES: LandRulesContentDefinition = Object.freeze({
  id: 'land_rules:friends',
  kind: 'land_rules',
  schemaVersion: 1,
  ruleset: 'friends',
  active: true,
  description: "Today's rules: nothing changes for a player.",
  switches: Object.freeze({
    campEnabled: false,
    publicVillageStations: false,
    islandPlacementCampOnly: false,
    islandCropsCampOnly: false,
    islandCleanupEnabled: false,
    inactiveFarmPackingEnabled: false,
    startingIslandDeedsClosed: false,
  }),
  rules: Object.freeze({
    place: Object.freeze({
      open_island: 'any',
      village: 'any',
      farm: 'builder',
      farm_house: 'builder',
      farm_cellar: 'builder',
      cave: 'none',
      interior: 'none',
    }),
    build: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'builder',
      farm_house: 'builder',
      farm_cellar: 'builder',
      cave: 'none',
      interior: 'none',
    }),
    build_stair: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'builder',
      farm_house: 'none',
      farm_cellar: 'none',
      cave: 'none',
      interior: 'none',
    }),
    furnish: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'none',
      farm_house: 'builder',
      farm_cellar: 'none',
      cave: 'none',
      interior: 'none',
    }),
    take_down: WORLD_MOD_ROW,
    dig: FARM_SOIL_ROW,
    excavate: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'none',
      farm_house: 'none',
      farm_cellar: 'worker',
      cave: 'none',
      interior: 'none',
    }),
    till: FARM_SOIL_ROW,
    water: FARM_SOIL_ROW,
    plant: FARM_SOIL_ROW,
    harvest: FARM_SOIL_ROW,
    pick: WORLD_MOD_ROW,
    fell: WORLD_MOD_ROW,
    mine: WORLD_MOD_ROW,
    fish: WORLD_MOD_ROW,
    hunt: Object.freeze({
      open_island: 'any',
      village: 'any',
      farm: 'any',
      farm_house: 'any',
      farm_cellar: 'any',
      cave: 'any',
      interior: 'any',
    }),
    fight: Object.freeze({
      open_island: 'any',
      village: 'none',
      farm: 'any',
      farm_house: 'any',
      farm_cellar: 'any',
      cave: 'any',
      interior: 'none',
    }),
    use: WORLD_MOD_ROW,
    light_fire: WORLD_MOD_ROW,
    sit_indoor: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'none',
      farm_house: 'guest',
      farm_cellar: 'none',
      cave: 'none',
      interior: 'none',
    }),
    hang_rope: Object.freeze({
      open_island: 'any',
      village: 'any',
      farm: 'none',
      farm_house: 'none',
      farm_cellar: 'none',
      cave: 'none',
      interior: 'none',
    }),
    found_farm: Object.freeze({
      open_island: 'any',
      village: 'any',
      farm: 'none',
      farm_house: 'none',
      farm_cellar: 'none',
      cave: 'none',
      interior: 'none',
    }),
    enter_closed_farm: Object.freeze({
      open_island: 'any',
      village: 'any',
      farm: 'guest',
      farm_house: 'guest',
      farm_cellar: 'guest',
      cave: 'any',
      interior: 'any',
    }),
    manage_farm: Object.freeze({
      open_island: 'none',
      village: 'none',
      farm: 'owner',
      farm_house: 'owner',
      farm_cellar: 'owner',
      cave: 'none',
      interior: 'none',
    }),
  }),
  reasons: DEFAULT_REASONS,
});

/** Maps a homestead role (or null for no role) to the ordered land role. */
export function landRoleFromHomestead(role: HomesteadEffectiveRole | null | undefined): LandRole {
  return role === null || role === undefined ? 'visitor' : role;
}

/** Classifies a space and tile into one of the seven lands of the rules table. */
export function classifyLandKind(input: LandClassificationInput): LandKind {
  const { spaceId, generator, home, isProtected } = input;
  if (spaceId === TOPSIDE_SPACE_ID || generator === 'island' || generator === 'land') {
    return isProtected ? 'village' : 'open_island';
  }
  if (home !== null && home !== undefined) {
    if (generator === 'residence' || home.residenceSpaceId === spaceId) return 'farm_house';
    if (generator === 'cellar' || (home.residenceSpaceId !== undefined && home.residenceSpaceId + 1 === spaceId)) {
      return 'farm_cellar';
    }
    if (generator === 'homestead' || home.spaceId === spaceId) return 'farm';
  }
  if (generator === 'mine' || generator === 'roguelike' || generator === 'delve_lobby' || generator === 'cellar') {
    return 'cave';
  }
  return 'interior';
}

/** Resolves the active authored land rules from a registry, or null if absent. */
export function runtimeLandRules(
  registry: Pick<ContentRegistry, 'landRules'>,
): LandRulesContentDefinition | null {
  const active = [...registry.landRules.values()].filter(row => row.retired !== true && row.active);
  if (active.length > 1) throw new Error('ambiguous_land_rules');
  return active[0] ?? null;
}

function resolveRules(source: LandRulesSource): LandRulesContentDefinition {
  if (source === null || source === undefined) return TODAY_LAND_RULES;
  if ('landRules' in source) return source.landRules === undefined ? TODAY_LAND_RULES : runtimeLandRules(source) ?? TODAY_LAND_RULES;
  return 'rules' in source ? source : TODAY_LAND_RULES;
}

export function permissionAllowsRole(permission: LandPermission, role: LandRole): boolean {
  if (permission === 'any') return true;
  if (permission === 'none') return false;
  return ROLE_ORDER[role] >= ROLE_ORDER[permission];
}

/** Player-readable refusal text for a code, read from the active table with a safe fallback. */
export function landRuleReason(source: LandRulesSource, code: string): string {
  const rules = resolveRules(source);
  return rules.reasons[code] ?? DEFAULT_REASONS[code] ?? DEFAULT_REASONS['action_not_allowed_here']!;
}

function deny(rules: LandRulesContentDefinition, code: string): LandActionDecision {
  return { allowed: false, code, reason: landRuleReason(rules, code) };
}

function refusalCodeFor(
  rules: LandRulesContentDefinition,
  action: LandAction,
  land: LandKind,
  role: LandRole,
  permission: LandPermission,
): string {
  const baseUseAllowed = permissionAllowsRole(rules.rules.use[land], role);
  switch (action) {
    case 'excavate':
      return permission === 'none' ? 'cellar_only' : 'homestead_owner_required';
    case 'hang_rope':
      return 'rope_outdoors_only';
    case 'enter_closed_farm':
      return 'homestead_private';
    case 'sit_indoor':
      return 'furniture_requires_residence';
    case 'build':
      return 'homestead_builder_required';
    case 'fight':
      return 'protected_place';
    case 'hunt':
      return 'action_not_allowed_here';
    case 'found_farm':
      return !baseUseAllowed ? 'homestead_owner_required' : 'homestead_topside_only';
    case 'furnish':
      if (!baseUseAllowed) return 'homestead_owner_required';
      return land === 'farm_house' ? 'homestead_builder_required' : 'furniture_requires_residence';
    case 'build_stair':
      if (!baseUseAllowed) return 'homestead_owner_required';
      return land === 'farm' ? 'homestead_builder_required' : 'farm_stair_needs_farm';
    case 'place':
      if (!baseUseAllowed) return 'homestead_owner_required';
      if (permission === 'builder') return 'homestead_builder_required';
      return 'action_not_allowed_here';
    case 'manage_farm':
      return 'homestead_owner_required';
    default:
      if (land === 'open_island' || land === 'village') return 'action_not_allowed_here';
      return 'homestead_owner_required';
  }
}

/**
 * Single shared rules query for both the authoritative world and the client.
 * Returns `{ allowed: true }` or `{ allowed: false, code, reason }` using the active `land_rules` content table.
 */
export function checkLandAction(source: LandRulesSource, query: LandActionQuery): LandActionDecision {
  const rules = resolveRules(source);
  const { land, role, action, buildAllowed, inCamp, inRentedBed, farmLand } = query;

  if (buildAllowed === false) return deny(rules, 'space_build_disabled');


  if (action === 'place' && rules.switches.islandPlacementCampOnly && !query.outsideIsland && !query.boatLaunch
    && (land === 'village' || land === 'open_island' && !inCamp)) {
    return deny(rules, 'island_placement_camp_only');
  }
  if ((action === 'till' || action === 'plant') && land === 'open_island'
    && !inCamp && !inRentedBed && rules.switches.islandCropsCampOnly) {
    return deny(rules, 'island_crops_camp_only');
  }
  if (action === 'found_farm' && (land === 'open_island' || land === 'village')
    && rules.switches.startingIslandDeedsClosed) {
    return deny(rules, 'starting_island_deeds_closed');
  }

  // Legacy flat farms (sizeTier !== FARM_LAND_TIER) have no cliffs for stairs; preserve farm_stair_needs_farm.
  if (action === 'build_stair' && land === 'farm' && farmLand === false) {
    if (!permissionAllowsRole(rules.rules.use[land], role)) return deny(rules, 'homestead_owner_required');
    return deny(rules, 'farm_stair_needs_farm');
  }

  const permission = rules.rules[action][land];
  if (permissionAllowsRole(permission, role)) return { allowed: true };

  return deny(rules, refusalCodeFor(rules, action, land, role, permission));
}

export interface SpaceLandActionInput extends LandClassificationInput {
  readonly role: HomesteadEffectiveRole | LandRole | null | undefined;
  readonly action: LandAction;
  readonly boatLaunch?: boolean | undefined;
  readonly buildAllowed?: boolean | undefined;
  readonly inCamp?: boolean | undefined;
  readonly inRentedBed?: boolean | undefined;
  readonly farmLand?: boolean | undefined;
}

/** A land beside the island is open ground like it, also where the caller only knows the number of the space. */
function onLand(source: LandRulesSource, spaceId: number): boolean {
  const { spaces } = (source ?? {}) as Partial<Pick<ContentRegistry, 'spaces'>>;
  if (spaceId === TOPSIDE_SPACE_ID || spaces === undefined) return false;
  for (const space of spaces.values()) if (space.spaceId === spaceId) return space.generator === 'land';
  return false;
}

/** Classifies the space and evaluates the action in one call, shared by server and client. */
export function checkSpaceLandAction(
  source: LandRulesSource,
  input: SpaceLandActionInput,
): LandActionDecision {
  return checkLandAction(source, {
    land: classifyLandKind(input.generator === undefined && !input.home && onLand(source, input.spaceId) ? { ...input, generator: 'land' } : input),
    role: input.role === 'visitor' ? 'visitor' : landRoleFromHomestead(input.role),
    action: input.action,
    outsideIsland: input.spaceId !== TOPSIDE_SPACE_ID,
    boatLaunch: input.boatLaunch,
    buildAllowed: input.buildAllowed,
    inCamp: input.inCamp,
    inRentedBed: input.inRentedBed,
    farmLand: input.farmLand,
  });
}

export { LAND_ROLES };
