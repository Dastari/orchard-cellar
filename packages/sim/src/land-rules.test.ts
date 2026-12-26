import { describe, expect, it } from 'vitest';
import {
  LAND_ACTIONS,
  LAND_KINDS,
  LAND_ROLES,
  parseLandRulesDefinition,
  type LandAction,
  type LandKind,
  type LandRole,
  type LandRulesContentDefinition,
} from './content/land-rules-definition.js';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';
import { homesteadRoleAtLeast, type HomesteadEffectiveRole } from './homestead-access.js';
import {
  checkLandAction,
  checkSpaceLandAction,
  classifyLandKind,
  landRoleFromHomestead,
  landRuleReason,
  runtimeLandRules,
  TODAY_LAND_RULES,
} from './land-rules.js';

type LegacyAnswer = { readonly allowed: true } | { readonly allowed: false; readonly code: string };

const ALLOW: LegacyAnswer = { allowed: true };
const deny = (code: string): LegacyAnswer => ({ allowed: false, code });

function roleAsHomestead(role: LandRole): HomesteadEffectiveRole | null {
  return role === 'visitor' ? null : role;
}

function isFarmLandKind(land: LandKind): boolean {
  return land === 'farm' || land === 'farm_house' || land === 'farm_cellar';
}

function isTopside(land: LandKind): boolean {
  return land === 'open_island' || land === 'village';
}

/** Exact pre-table reference answers for every action across all 7 lands and all 5 roles. */
function legacyAnswer(action: LandAction, land: LandKind, role: LandRole, farmLand = true): LegacyAnswer {
  const hr = roleAsHomestead(role);
  const worldMod = isTopside(land) || (isFarmLandKind(land) && homesteadRoleAtLeast(hr, 'worker'));
  const mutableSoil = isTopside(land)
    || ((land === 'farm' || land === 'farm_cellar') && homesteadRoleAtLeast(hr, 'worker'));

  switch (action) {
    case 'use':
    case 'take_down':
    case 'pick':
    case 'fell':
    case 'mine':
    case 'fish':
    case 'light_fire':
      return worldMod ? ALLOW : deny('homestead_owner_required');
    case 'dig':
    case 'till':
    case 'water':
    case 'plant':
    case 'harvest':
      return mutableSoil ? ALLOW : deny('homestead_owner_required');
    case 'place':
      if (!worldMod) return deny('homestead_owner_required');
      if (isFarmLandKind(land) && !homesteadRoleAtLeast(hr, 'builder')) return deny('homestead_builder_required');
      return ALLOW;
    case 'build':
      return isFarmLandKind(land) && homesteadRoleAtLeast(hr, 'builder') ? ALLOW : deny('homestead_builder_required');
    case 'build_stair':
      if (!worldMod) return deny('homestead_owner_required');
      if (land !== 'farm' || !farmLand) return deny('farm_stair_needs_farm');
      return homesteadRoleAtLeast(hr, 'builder') ? ALLOW : deny('homestead_builder_required');
    case 'furnish':
      if (!worldMod) return deny('homestead_owner_required');
      if (land !== 'farm_house') return deny('furniture_requires_residence');
      return homesteadRoleAtLeast(hr, 'builder') ? ALLOW : deny('homestead_builder_required');
    case 'excavate':
      if (land !== 'farm_cellar') return deny('cellar_only');
      return worldMod ? ALLOW : deny('homestead_owner_required');
    case 'hunt':
      return ALLOW;
    case 'fight':
      return land === 'village' || land === 'interior' ? deny('protected_place') : ALLOW;
    case 'sit_indoor':
      return land === 'farm_house' && hr !== null ? ALLOW : deny('furniture_requires_residence');
    case 'hang_rope':
      return isTopside(land) ? ALLOW : deny('rope_outdoors_only');
    case 'found_farm':
      if (!worldMod) return deny('homestead_owner_required');
      return isTopside(land) ? ALLOW : deny('homestead_topside_only');
    case 'enter_closed_farm':
      return !isFarmLandKind(land) || hr !== null ? ALLOW : deny('homestead_private');
    case 'manage_farm':
      return isFarmLandKind(land) && role === 'owner' ? ALLOW : deny('homestead_owner_required');
  }
}

describe('land rules content table and parser', () => {
  it('loads both friends and open rulesets from bootstrap content with open active', () => {
    const registry = bootstrapContentRegistry();
    expect([...registry.landRules.keys()].sort()).toEqual(['land_rules:friends', 'land_rules:open']);
    const active = runtimeLandRules(registry);
    expect(active?.id).toBe('land_rules:open');
    expect(active?.ruleset).toBe('open');
    expect(registry.landRules.get('land_rules:friends')?.active).toBe(false);
    expect(active?.switches).toMatchObject({ campEnabled: true, publicVillageStations: true,
      islandPlacementCampOnly: true, islandCleanupEnabled: false, islandCropsCampOnly: false });
  });

  it('rejects malformed land_rules payloads and multiple active rulesets', () => {
    const valid = bootstrapContentRegistry().landRules.get('land_rules:friends')!;
    expect(parseLandRulesDefinition(JSON.stringify(valid))).toEqual(valid);
    for (const bad of [
      null,
      '{',
      { ...valid, id: 'bad:id' },
      { ...valid, kind: 'world_rules' },
      { ...valid, schemaVersion: 2 },
      { ...valid, ruleset: 'custom' },
      { ...valid, active: 'yes' },
      { ...valid, extra: 1 },
      { ...valid, switches: { ...valid.switches, campEnabled: 'no' } },
      { ...valid, rules: { ...valid.rules, place: { ...valid.rules.place, farm: 'admin' } } },
      { ...valid, reasons: { 'Bad-Code': 'nope' } },
      { ...valid, reasons: { homestead_private: '   ' } },
    ]) {
      expect(() => parseLandRulesDefinition(bad)).toThrow();
    }

    const rows = bootstrapContentRows().map(row => (
      row.id === 'land_rules:friends'
        ? { ...row, json: { ...(typeof row.json === 'string' ? JSON.parse(row.json) : row.json) as Record<string, unknown>, active: true } }
        : row
    ));
    const built = buildContentRegistry(rows);
    expect(built.report.valid).toBe(false);
    expect(built.report.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'invalid_world_definition', path: 'active' }),
    ]));
    expect(() => runtimeLandRules(built.registry)).toThrow('ambiguous_land_rules');
  });
});

describe('old vs new parity across all 7 lands, 5 roles, and every action kind', () => {
  const registry = bootstrapContentRegistry();
  const friends = registry.landRules.get('land_rules:friends')!;
  const open = registry.landRules.get('land_rules:open')!;

  it.each(LAND_ACTIONS)('checks permission and exact error code for %s on both rulesets', (action) => {
    for (const rules of [friends, open, TODAY_LAND_RULES]) {
      for (const land of LAND_KINDS) {
        for (const role of LAND_ROLES) {
          const expected = action === 'place' && isTopside(land) && rules === open ? deny('island_placement_camp_only') : legacyAnswer(action, land, role);
          const actual = checkLandAction(rules, { land, role, action });
          expect(actual.allowed, `${rules.id} ${action} ${land} ${role}`).toBe(expected.allowed);
          if (!expected.allowed) {
            expect(actual.allowed).toBe(false);
            if (!actual.allowed) {
              expect(actual.code, `${rules.id} ${action} ${land} ${role}`).toBe(expected.code);
              expect(actual.reason.trim().length, `${rules.id} ${action} ${land} ${role}`).toBeGreaterThan(0);
              expect(actual.reason.length, `${rules.id} ${action} ${land} ${role}`).toBeLessThanOrEqual(80);
            }
          }
        }
      }
    }
  });

  it('preserves farm_stair_needs_farm on legacy flat farms (farmLand=false) while keeping guest/visitor error codes', () => {
    for (const role of LAND_ROLES) {
      const expected = legacyAnswer('build_stair', 'farm', role, false);
      const actual = checkLandAction(registry, { land: 'farm', role, action: 'build_stair', farmLand: false });
      expect(actual.allowed).toBe(expected.allowed);
      if (!expected.allowed && !actual.allowed) {
        expect(actual.code).toBe(expected.code);
      }
    }
  });

  it('enforces space_build_disabled across every land, role, and action', () => {
    for (const land of LAND_KINDS) {
      for (const role of LAND_ROLES) {
        const decision = checkLandAction(registry, { land, role, action: 'use', buildAllowed: false });
        expect(decision).toEqual({
          allowed: false,
          code: 'space_build_disabled',
          reason: landRuleReason(registry, 'space_build_disabled'),
        });
      }
    }
  });
});

describe('space classification and prepared future-step switches', () => {
  it('classifies every space generator and role consistently for server and client', () => {
    expect(classifyLandKind({ spaceId: 0, generator: 'island', isProtected: false })).toBe('open_island');
    expect(classifyLandKind({ spaceId: 0, generator: 'island', isProtected: true })).toBe('village');
    expect(classifyLandKind({ spaceId: 10_000, generator: 'homestead', home: { spaceId: 10_000, residenceSpaceId: 30_001 } })).toBe('farm');
    expect(classifyLandKind({ spaceId: 30_001, generator: 'residence', home: { spaceId: 10_000, residenceSpaceId: 30_001 } })).toBe('farm_house');
    expect(classifyLandKind({ spaceId: 30_002, generator: 'cellar', home: { spaceId: 10_000, residenceSpaceId: 30_001 } })).toBe('farm_cellar');
    expect(classifyLandKind({ spaceId: 1, generator: 'mine', home: null })).toBe('cave');
    expect(classifyLandKind({ spaceId: 50_000, generator: 'roguelike', home: null })).toBe('cave');
    expect(classifyLandKind({ spaceId: 20, generator: 'delve_lobby', home: null })).toBe('cave');
    expect(classifyLandKind({ spaceId: 5, generator: 'village_interior', home: null })).toBe('interior');
    expect(classifyLandKind({ spaceId: 65_533, generator: 'marlow_tent', home: null })).toBe('interior');
    expect(landRoleFromHomestead(null)).toBe('visitor');
    expect(landRoleFromHomestead('builder')).toBe('builder');
    expect(checkSpaceLandAction(null, { spaceId: 30_001, home: { spaceId: 10_000, residenceSpaceId: 30_001 }, role: 'owner', action: 'furnish' })).toEqual({ allowed: true });
  });

  it('activates Step 6, Step 7, and Step 10 switches without code changes', () => {
    const base = bootstrapContentRegistry().landRules.get('land_rules:open')!;
    const step6: LandRulesContentDefinition = {
      ...base,
      active: true,
      switches: { ...base.switches, islandPlacementCampOnly: true },
    };
    expect(checkLandAction(step6, { land: 'open_island', role: 'visitor', action: 'place' })).toEqual({
      allowed: false,
      code: 'island_placement_camp_only',
      reason: 'This belongs in your camp or on your farm',
    });
    expect(checkLandAction(step6, { land: 'open_island', role: 'visitor', action: 'place', inCamp: true })).toEqual({ allowed: true });
    // Existing island objects stay usable and removable in Step 6.
    expect(checkLandAction(step6, { land: 'open_island', role: 'visitor', action: 'use' })).toEqual({ allowed: true });
    expect(checkLandAction(step6, { land: 'open_island', role: 'visitor', action: 'take_down' })).toEqual({ allowed: true });
    expect(checkLandAction(step6, { land: 'farm', role: 'owner', action: 'place' })).toEqual({ allowed: true });

    const step7: LandRulesContentDefinition = {
      ...step6,
      switches: { ...step6.switches, islandCropsCampOnly: true },
    };
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'till' })).toMatchObject({
      allowed: false,
      code: 'island_crops_camp_only',
    });
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'plant' })).toMatchObject({
      allowed: false,
      code: 'island_crops_camp_only',
    });
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'till', inCamp: true })).toEqual({ allowed: true });
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'plant', inRentedBed: true })).toEqual({ allowed: true });
    // Existing beds can still be watered and harvested, and beaches/rivers can still be dug.
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'water' })).toEqual({ allowed: true });
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'harvest' })).toEqual({ allowed: true });
    expect(checkLandAction(step7, { land: 'open_island', role: 'visitor', action: 'dig' })).toEqual({ allowed: true });

    const step10: LandRulesContentDefinition = {
      ...base,
      active: true,
      switches: { ...base.switches, startingIslandDeedsClosed: true },
    };
    expect(checkLandAction(step10, { land: 'open_island', role: 'visitor', action: 'found_farm' })).toMatchObject({
      allowed: false,
      code: 'starting_island_deeds_closed',
    });
  });

  it('enforces table edits immediately when a land cell changes in Studio', () => {
    const base = bootstrapContentRegistry().landRules.get('land_rules:friends')!;
    const strictVillage: LandRulesContentDefinition = {
      ...base,
      rules: {
        ...base.rules,
        fell: { ...base.rules.fell, village: 'none' },
      },
    };
    expect(checkLandAction(strictVillage, { land: 'village', role: 'visitor', action: 'fell' })).toMatchObject({
      allowed: false,
      code: 'action_not_allowed_here',
    });
    expect(checkLandAction(strictVillage, { land: 'open_island', role: 'visitor', action: 'fell' })).toEqual({ allowed: true });
  });
});
