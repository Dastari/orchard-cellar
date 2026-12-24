import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';

const sourceText = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const sourceFile = ts.createSourceFile('index.ts', sourceText, ts.ScriptTarget.Latest, true);

function fnSource(name: string): string {
  const node = sourceFile.statements.find(
    (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (node === undefined) throw new Error(`missing function ${name}`);
  return node.getText(sourceFile);
}

function registryWithLandRules(
  edit: (rules: sim.LandRulesContentDefinition) => sim.LandRulesContentDefinition,
): sim.ContentRegistry {
  const rows = sim.bootstrapContentRows().map((row) => (
    row.id === 'land_rules:friends'
      ? { ...row, json: edit((typeof row.json === 'string' ? JSON.parse(row.json) : row.json) as sim.LandRulesContentDefinition) }
      : row
  ));
  return sim.buildContentRegistry(rows).registry;
}

const FARM_SPACE = sim.FIRST_HOMESTEAD_SPACE_ID;
const HOUSE_SPACE = 30_001;
const CELLAR_SPACE = 30_002;
const CAVE_SPACE = 1;
const INTERIOR_SPACE = sim.MARLOW_TENT_SPACE_ID;

const SPACES: Readonly<Record<number, { readonly generator: sim.SpaceGenerator; readonly sizeTiles: number }>> = {
  [sim.TOPSIDE_SPACE_ID]: { generator: 'island', sizeTiles: 1024 },
  [FARM_SPACE]: { generator: 'homestead', sizeTiles: 128 },
  [HOUSE_SPACE]: { generator: 'residence', sizeTiles: 16 },
  [CELLAR_SPACE]: { generator: 'cellar', sizeTiles: 1024 },
  [CAVE_SPACE]: { generator: 'mine', sizeTiles: 64 },
  [INTERIOR_SPACE]: { generator: 'marlow_tent', sizeTiles: 16 },
};

function buildWorldAuthority(options: {
  readonly registry?: sim.ContentRegistry;
  readonly role?: sim.HomesteadEffectiveRole | null;
  readonly buildAllowed?: boolean;
  readonly farmLand?: boolean;
} = {}) {
  const registry = options.registry ?? sim.bootstrapContentRegistry();
  const home = { spaceId: FARM_SPACE, residenceSpaceId: HOUSE_SPACE, sizeTier: options.farmLand ? sim.FARM_LAND_TIER : 0 };
  const isHomeSpace = (spaceId: number) => spaceId === FARM_SPACE || spaceId === HOUSE_SPACE || spaceId === CELLAR_SPACE;

  const code = [
    'mutableFarmTileAuthorized',
    'fireAuthorized',
    'requireWorldModificationReady',
    'requireWorldModificationAuthorized',
    'requireFurnitureBuilder',
    'requireFarmStairBuilder',
  ].map(fnSource).join('\n');

  const deps: Record<string, unknown> = {
    ...sim,
    SenderError: Error,
    contentRegistry: () => registry,
    accountOf: (id: unknown) => id,
    requireAuthorizedSender: () => {},
    requirePersistentInventoryAvailable: () => {},
    requireCombatActionReady: () => {},
    effectiveSpaceAdminBoolean: () => options.buildAllowed,
    homesteadForSpace: (_ctx: unknown, spaceId: number) => (isHomeSpace(spaceId) ? home : null),
    homesteadRoleFor: () => options.role ?? null,
    activeSpaceDefinition: (_ctx: unknown, spaceId: number) => SPACES[spaceId],
    activeWildlifeFeedReservedAt: () => false,
    farmPlotAt: () => false,
    mountedNpcFor: () => null,
    handsOccupiedFor: () => false,
    farmGround: () => ({}),
  };

  const api = new Function(
    ...Object.keys(deps),
    `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}
     return { mutableFarmTileAuthorized, fireAuthorized, requireWorldModificationAuthorized, requireFurnitureBuilder, requireFarmStairBuilder };`,
  )(...Object.values(deps)) as {
    mutableFarmTileAuthorized: (ctx: unknown, pos: unknown, tileX: number, tileY: number, action?: sim.LandAction) => boolean;
    fireAuthorized: (ctx: unknown, pos: unknown, tileX: number, tileY: number) => boolean;
    requireWorldModificationAuthorized: (ctx: unknown, pos: unknown) => void;
    requireFurnitureBuilder: (ctx: unknown) => unknown;
    requireFarmStairBuilder: (ctx: unknown) => unknown;
  };

  const positionIn = (spaceId: number, tileX = 50, tileY = 50) => ({
    identity: 'player-1',
    spaceId,
    x: (tileX + 0.5) * sim.TILE_SIZE_FIXED,
    y: (tileY + 0.5) * sim.TILE_SIZE_FIXED,
  });

  const ctxFor = (spaceId: number, tileX = 50, tileY = 50) => ({
    sender: 'player-1',
    senderAuth: { jwt: null },
    db: {
      membership: { identity: { find: () => ({ role: 'friend' }) } },
      player_position: { identity: { find: () => positionIn(spaceId, tileX, tileY) } },
      player_stats: { identity: { find: () => ({ healthCenti: 100 }) } },
      world_clock: { id: { find: () => ({ authorityTick: 10n }) } },
    },
  });

  return { api, positionIn, ctxFor };
}

describe('world server authority wired to the land_rules table', () => {
  it('matches legacy requireWorldModificationAuthorized, mutableFarmTileAuthorized, and fireAuthorized over all lands and roles', () => {
    const roles: readonly (sim.HomesteadEffectiveRole | null)[] = ['owner', 'builder', 'worker', 'guest', null];
    const spaces = [sim.TOPSIDE_SPACE_ID, FARM_SPACE, HOUSE_SPACE, CELLAR_SPACE, CAVE_SPACE, INTERIOR_SPACE] as const;

    for (const role of roles) {
      const { api, positionIn, ctxFor } = buildWorldAuthority({ role });
      const workerOrAbove = role === 'owner' || role === 'builder' || role === 'worker';
      for (const spaceId of spaces) {
        const tileX = spaceId === CELLAR_SPACE ? 520 : 50;
        const tileY = spaceId === CELLAR_SPACE ? 499 : 50;
        const pos = positionIn(spaceId, tileX, tileY);
        const ctx = ctxFor(spaceId, tileX, tileY);
        const isFarmSpace = spaceId === FARM_SPACE || spaceId === HOUSE_SPACE || spaceId === CELLAR_SPACE;
        const expectedWorldMod = spaceId === sim.TOPSIDE_SPACE_ID || (isFarmSpace && workerOrAbove);
        if (expectedWorldMod) {
          expect(() => api.requireWorldModificationAuthorized(ctx, pos)).not.toThrow();
        } else {
          expect(() => api.requireWorldModificationAuthorized(ctx, pos)).toThrow('homestead_owner_required');
        }
        const expectedSoil = spaceId === sim.TOPSIDE_SPACE_ID || ((spaceId === FARM_SPACE || spaceId === CELLAR_SPACE) && workerOrAbove);
        expect(api.mutableFarmTileAuthorized(ctx, pos, tileX, tileY)).toBe(expectedSoil);
        const expectedFire = spaceId === sim.TOPSIDE_SPACE_ID || (isFarmSpace && workerOrAbove);
        expect(api.fireAuthorized(ctx, pos, tileX, tileY)).toBe(expectedFire);
      }
    }
  });

  it('preserves exact legacy error codes in requireFurnitureBuilder and requireFarmStairBuilder', () => {
    // Owner in residence may furnish; worker gets homestead_builder_required; visitor gets homestead_owner_required.
    expect(() => buildWorldAuthority({ role: 'owner' }).api.requireFurnitureBuilder(buildWorldAuthority({ role: 'owner' }).ctxFor(HOUSE_SPACE))).not.toThrow();
    expect(() => buildWorldAuthority({ role: 'builder' }).api.requireFurnitureBuilder(buildWorldAuthority({ role: 'builder' }).ctxFor(HOUSE_SPACE))).not.toThrow();
    expect(() => buildWorldAuthority({ role: 'worker' }).api.requireFurnitureBuilder(buildWorldAuthority({ role: 'worker' }).ctxFor(HOUSE_SPACE))).toThrow('homestead_builder_required');
    expect(() => buildWorldAuthority({ role: null }).api.requireFurnitureBuilder(buildWorldAuthority({ role: null }).ctxFor(HOUSE_SPACE))).toThrow('homestead_owner_required');
    expect(() => buildWorldAuthority({ role: 'owner' }).api.requireFurnitureBuilder(buildWorldAuthority({ role: 'owner' }).ctxFor(FARM_SPACE))).toThrow('furniture_requires_residence');
    expect(() => buildWorldAuthority({ role: 'owner' }).api.requireFurnitureBuilder(buildWorldAuthority({ role: 'owner' }).ctxFor(sim.TOPSIDE_SPACE_ID))).toThrow('furniture_requires_residence');

    // Farm stairs: builder+ on farmLand allowed, worker gets homestead_builder_required, legacy flat farm gets farm_stair_needs_farm.
    expect(() => buildWorldAuthority({ role: 'builder', farmLand: true }).api.requireFarmStairBuilder(buildWorldAuthority({ role: 'builder', farmLand: true }).ctxFor(FARM_SPACE))).not.toThrow();
    expect(() => buildWorldAuthority({ role: 'worker', farmLand: true }).api.requireFarmStairBuilder(buildWorldAuthority({ role: 'worker', farmLand: true }).ctxFor(FARM_SPACE))).toThrow('homestead_builder_required');
    expect(() => buildWorldAuthority({ role: 'owner', farmLand: false }).api.requireFarmStairBuilder(buildWorldAuthority({ role: 'owner', farmLand: false }).ctxFor(FARM_SPACE))).toThrow('farm_stair_needs_farm');
    expect(() => buildWorldAuthority({ role: 'owner', farmLand: true }).api.requireFarmStairBuilder(buildWorldAuthority({ role: 'owner', farmLand: true }).ctxFor(HOUSE_SPACE))).toThrow('farm_stair_needs_farm');
  });

  it('reacts immediately when the active land_rules row is changed in content', () => {
    const step7Registry = registryWithLandRules((rules) => ({
      ...rules,
      switches: { ...rules.switches, islandCropsCampOnly: true },
    }));
    const { api, positionIn, ctxFor } = buildWorldAuthority({ registry: step7Registry, role: null });
    const pos = positionIn(sim.TOPSIDE_SPACE_ID, 400, 400);
    const ctx = ctxFor(sim.TOPSIDE_SPACE_ID, 400, 400);
    // Tilling and planting stop on the open island, while watering, harvesting, and digging keep working.
    expect(api.mutableFarmTileAuthorized(ctx, pos, 400, 400, 'till')).toBe(false);
    expect(api.mutableFarmTileAuthorized(ctx, pos, 400, 400, 'plant')).toBe(false);
    expect(api.mutableFarmTileAuthorized(ctx, pos, 400, 400, 'water')).toBe(true);
    expect(api.mutableFarmTileAuthorized(ctx, pos, 400, 400, 'harvest')).toBe(true);
    expect(api.mutableFarmTileAuthorized(ctx, pos, 400, 400, 'dig')).toBe(true);
  });
});
