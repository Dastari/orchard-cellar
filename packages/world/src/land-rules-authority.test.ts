import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { applyBehaviourEffects, createBehaviourEffectWriter, rejectingBehaviourEffectAdapters, type BehaviourEffectWriter } from './behaviour/applier.js';
import { placementObjectForSelectedItem } from './content/object-runtime.js';
import { playerCellDependencies } from './player-cells.fixture.js';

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
    row.id === 'land_rules:open'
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
    campSoilAllowed: () => true,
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

interface WriterFixtureOptions {
  readonly registry?: sim.ContentRegistry;
  readonly spaceId: number;
  readonly tileX?: number;
  readonly tileY?: number;
  readonly role?: sim.HomesteadEffectiveRole | null;
  readonly itemKind: string;
  readonly mounted?: boolean;
  readonly handsOccupied?: boolean;
  readonly wildlifeReserved?: boolean;
  readonly onFarmPlot?: boolean;
  readonly tilled?: boolean;
  readonly buildAllowed?: boolean;
}

function buildBehaviourWriterHarness(options: WriterFixtureOptions) {
  const registry = options.registry ?? sim.bootstrapContentRegistry();
  const sender = { toHexString: () => 'player-1' };
  const tileX = options.tileX ?? (options.spaceId === CELLAR_SPACE ? 520 : 50);
  const tileY = options.tileY ?? (options.spaceId === CELLAR_SPACE ? 499 : 50);
  const home = { spaceId: FARM_SPACE, residenceSpaceId: HOUSE_SPACE, owner: sender, sizeTier: 0 };
  const isHomeSpace = (spaceId: number) => spaceId === FARM_SPACE || spaceId === HOUSE_SPACE || spaceId === CELLAR_SPACE;
  const position = {
    identity: sender,
    spaceId: options.spaceId,
    x: (tileX + 0.5) * sim.TILE_SIZE_FIXED,
    y: (tileY + 0.5) * sim.TILE_SIZE_FIXED,
  };
  let selectedCell = {
    id: 'player-1:hotbar:0',
    identity: sender,
    container: 'hotbar',
    index: 0,
    itemKind: options.itemKind,
    quantity: 2,
    durability: 0,
    lit: true,
  };
  const writes: string[] = [];

  const code = [
    'worldSoilId',
    'selectedInventorySlot',
    'mutableFarmTileAuthorized',
    'requireWorldModificationReady',
    'requireWorldModificationAuthorized',
    'worldBehaviourEffectWriter',
  ].map(fnSource).join('\n');

  const deps: Record<string, unknown> = {
    ...sim,
    campSoilAllowed: () => true,
    ...playerCellDependencies,
    SenderError: Error,
    createBehaviourEffectWriter,
    rejectingBehaviourEffectAdapters,
    placementObjectForSelectedItem,
    contentRegistry: () => registry,
    accountOf: (id: unknown) => id,
    requireCombatActionReady: () => {},
    effectiveSpaceAdminBoolean: () => options.buildAllowed,
    homesteadForSpace: (_ctx: unknown, spaceId: number) => (isHomeSpace(spaceId) ? home : null),
    instanceForSpace: (_ctx: unknown, spaceId: number) => (isHomeSpace(spaceId) ? home : undefined),
    homesteadRoleFor: () => options.role ?? null,
    activeSpaceDefinition: (_ctx: unknown, spaceId: number) => SPACES[spaceId],
    activeWildlifeFeedReservedAt: () => options.wildlifeReserved ?? false,
    farmPlotAt: () => options.onFarmPlot ?? false,
    mountedNpcFor: () => (options.mounted ? { id: 99n } : null),
    handsOccupiedFor: () => options.handsOccupied ?? false,
    requireChestPlacementTile: () => {},
    requireHomesteadBuildPlacement: () => {},
    requirePlaceablePlacementTile: () => {},
    carriedCombatTargetFor: () => null,
    carriedPlaceableFor: () => ({ kind: 'chest' }),
    carriedChestFor: () => null,
    validateBoatLaunch: () => ({ id: 77n, tileX: 5, tileY: 5 }),
    validateFruitSeedPlacement: () => {},
    genericChest: () => false,
    insertWorldPlaceable: (_ctx: unknown, _pos: unknown, definitionId: string) => {
      writes.push(`insertWorldPlaceable:${definitionId}`);
      return { id: 1n, kind: definitionId.slice('object:'.length) };
    },
    launchBoatAt: (_ctx: unknown, _pos: unknown, boatId: bigint, tileX: number, tileY: number) => {
      writes.push(`launchBoatAt:${boatId.toString()}:${tileX},${tileY}`);
    },
    writeInventorySlot: (_ctx: unknown, next: typeof selectedCell) => {
      selectedCell = next;
      writes.push(`writeInventorySlot:${next.itemKind}:${next.quantity}`);
    },
    updateEquippedForIdentity: () => {},
    recordPlayerStatistic: (_ctx: unknown, _who: unknown, kind: string) => {
      writes.push(`recordPlayerStatistic:${kind}`);
    },
    grantSkillExperience: (_ctx: unknown, _who: unknown, track: string) => {
      writes.push(`grantSkillExperience:${track}`);
    },
  };

  const compiled = new Function(
    ...Object.keys(deps),
    `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}
     return { worldBehaviourEffectWriter, worldSoilId };`,
  )(...Object.values(deps)) as {
    worldBehaviourEffectWriter: (
      ctx: unknown,
      target: undefined,
      actorIsSender: boolean,
      subjectItem?: sim.ItemRef,
    ) => BehaviourEffectWriter;
    worldSoilId: (spaceId: number, tileX: number, tileY: number) => string;
  };
  const makeWriter = compiled.worldBehaviourEffectWriter;

  const soilId = compiled.worldSoilId(options.spaceId, tileX, tileY);
  const ctx = {
    sender,
    senderAuth: { jwt: null },
    db: {
      player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
      player_position: { identity: { find: () => position } },
      player_container_cell: { id: { find: (id: string) => (id === selectedCell.id ? selectedCell : null) } },
      world_clock: { id: { find: () => ({ authorityTick: 100n }) } },
      world_soil: {
        id: {
          find: (id: string) => (options.tilled !== false && id === soilId ? { id } : null),
          delete: (id: string) => { writes.push(`world_soil.delete:${id}`); },
        },
      },
      world_crop: {
        id: { find: () => null },
        insert: (row: { cropKind: string }) => { writes.push(`world_crop.insert:${row.cropKind}`); },
      },
      world_resource: {
        insert: (row: { kind: string }) => { writes.push(`world_resource.insert:${row.kind}`); },
      },
    },
  };

  const subjectItem: sim.ItemRef = {
    kind: options.itemKind,
    instanceId: selectedCell.id,
    containerId: 'hotbar',
    slot: 0,
  };

  const apply = (effects: readonly sim.Effect[]) => {
    applyBehaviourEffects(
      effects,
      makeWriter(ctx, undefined, true, subjectItem),
      (message) => new Error(message),
    );
  };

  return {
    apply,
    writes,
    tile: { spaceId: String(options.spaceId), x: tileX, y: tileY },
    selectedQuantity: () => selectedCell.quantity,
  };
}

describe('worldBehaviourEffectWriter preflight parity and zero-write guarantee', () => {
  const roles: readonly (sim.HomesteadEffectiveRole | null)[] = ['owner', 'builder', 'worker', 'guest', null];
  const spaces = [sim.TOPSIDE_SPACE_ID, FARM_SPACE, HOUSE_SPACE, CELLAR_SPACE, CAVE_SPACE, INTERIOR_SPACE] as const;

  it('refuses spawnObject outside farms under the open rules with zero writes even when consumeSelected precedes it', () => {
    const registry = sim.bootstrapContentRegistry();
    const placeableObject = [...registry.objects.values()].find((obj) => (
      obj.retired !== true
      && obj.components.placement?.item !== undefined
      && sim.hearthFurnitureShapeForPlaceable(registry, { kind: obj.id.slice('object:'.length), definitionId: obj.id }) === null
    ));
    expect(placeableObject).toBeDefined();
    const itemKind = placeableObject!.components.placement!.item.slice('item:'.length);

    for (const role of roles) {
      for (const spaceId of spaces) {
        const isFarmSpace = spaceId === FARM_SPACE || spaceId === HOUSE_SPACE || spaceId === CELLAR_SPACE;
        const expectedError = spaceId === sim.TOPSIDE_SPACE_ID
          ? 'island_placement_camp_only'
          : !isFarmSpace
            ? 'homestead_owner_required'
            : role === 'owner' || role === 'builder'
              ? null
              : role === 'worker'
                ? 'homestead_builder_required'
                : 'homestead_owner_required';

        const h = buildBehaviourWriterHarness({ spaceId, role, itemKind });
        const batch: readonly sim.Effect[] = [
          { consumeSelected: 1 },
          { spawnObject: { definitionId: placeableObject!.id, at: h.tile } },
        ];
        if (expectedError === null) {
          expect(() => h.apply(batch), `spawnObject ${spaceId}/${String(role)}`).not.toThrow();
          expect(h.writes.length).toBeGreaterThan(0);
          expect(h.selectedQuantity()).toBe(1);
        } else {
          expect(() => h.apply(batch), `spawnObject ${spaceId}/${String(role)}`).toThrow(expectedError);
          expect(h.writes, `no writes on refused spawnObject ${spaceId}/${String(role)}`).toEqual([]);
          expect(h.selectedQuantity()).toBe(2);
        }
      }
    }

    // Mounted precedence matches legacy: owner/worker see mounted_action_forbidden; visitor still hits homestead_owner_required first.
    const mountedWorker = buildBehaviourWriterHarness({ spaceId: FARM_SPACE, role: 'worker', itemKind, mounted: true });
    expect(() => mountedWorker.apply([{ consumeSelected: 1 }, { spawnObject: { definitionId: placeableObject!.id, at: mountedWorker.tile } }]))
      .toThrow('mounted_action_forbidden');
    expect(mountedWorker.writes).toEqual([]);

    const mountedGuest = buildBehaviourWriterHarness({ spaceId: FARM_SPACE, role: 'guest', itemKind, mounted: true });
    expect(() => mountedGuest.apply([{ consumeSelected: 1 }, { spawnObject: { definitionId: placeableObject!.id, at: mountedGuest.tile } }]))
      .toThrow('homestead_owner_required');
    expect(mountedGuest.writes).toEqual([]);

    // Step 6 switch refuses open-island placement before any write.
    const step6 = registryWithLandRules((rules) => ({
      ...rules,
      switches: { ...rules.switches, islandPlacementCampOnly: true },
    }));
    const openBlocked = buildBehaviourWriterHarness({ registry: step6, spaceId: sim.TOPSIDE_SPACE_ID, tileX: 400, tileY: 400, role: null, itemKind });
    expect(() => openBlocked.apply([{ consumeSelected: 1 }, { spawnObject: { definitionId: placeableObject!.id, at: openBlocked.tile } }]))
      .toThrow('island_placement_camp_only');
    expect(openBlocked.writes).toEqual([]);
  });

  it('also refuses a full chest brought ashore in the hands', () => {
    const h = buildBehaviourWriterHarness({ spaceId: sim.TOPSIDE_SPACE_ID, itemKind: 'chest' });
    expect(() => h.apply([{ placeCarried: { at: h.tile } }])).toThrow('island_placement_camp_only');
    expect(h.writes).toEqual([]);
  });

  it('counts only the caller’s boats afloat on this island and refuses a fourth before writing', () => {
    const registry = sim.bootstrapContentRegistry();
    const deps = { ...sim, SenderError: Error, contentRegistry: () => registry, requireBoatPlacementTile: () => ({ tileX: 8, tileY: 6 }), nextBoatNpcId: () => 9n };
    const code = ts.transpileModule(fnSource('validateBoatLaunch'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const launch = new Function(...Object.keys(deps), code + '\nreturn validateBoatLaunch;')(...Object.values(deps));
    const holds = [{ boatId: 1n }, { boatId: 2n }, { boatId: 3n }];
    const ctx = { sender: 'me', db: {
      ship_hold: { by_owner: { filter: (who: string) => who === 'me' ? holds : [] } },
      world_npc: { id: { find: (id: bigint) => ({ spaceId: id === 3n ? 8 : 0 }) } },
    } };
    expect(launch(ctx, { spaceId: 0 })).toEqual({ id: 9n, tileX: 8, tileY: 6 });
    holds.push({ boatId: 4n });
    expect(() => launch(ctx, { spaceId: 0 })).toThrow('boats_afloat');
  });

  it('refuses spawnNpc (boat launch) in the exact legacy cases with zero writes', () => {
    const registry = sim.bootstrapContentRegistry();
    const boatNpc = [...registry.npcs.values()].find((npc) => (
      npc.retired !== true && npc.spawnPolicy === 'dynamic' && npc.mount?.adapter === 'boat'
    ));
    expect(boatNpc).toBeDefined();

    for (const role of roles) {
      for (const spaceId of spaces) {
        const isFarmSpace = spaceId === FARM_SPACE || spaceId === HOUSE_SPACE || spaceId === CELLAR_SPACE;
        const expectedError = spaceId === sim.TOPSIDE_SPACE_ID
          ? null
          : !isFarmSpace
            ? 'homestead_owner_required'
            : role === 'owner' || role === 'builder'
              ? null
              : role === 'worker'
                ? 'homestead_builder_required'
                : 'homestead_owner_required';

        const h = buildBehaviourWriterHarness({ spaceId, role, itemKind: 'boat' });
        const batch: readonly sim.Effect[] = [
          { consumeSelected: 1 },
          { spawnNpc: { definitionId: boatNpc!.id, at: h.tile } },
        ];
        if (expectedError === null) {
          expect(() => h.apply(batch), `spawnNpc ${spaceId}/${String(role)}`).not.toThrow();
          expect(h.writes).toContain('launchBoatAt:77:5,5');
          expect(h.selectedQuantity()).toBe(1);
        } else {
          expect(() => h.apply(batch), `spawnNpc ${spaceId}/${String(role)}`).toThrow(expectedError);
          expect(h.writes, `no writes on refused spawnNpc ${spaceId}/${String(role)}`).toEqual([]);
          expect(h.selectedQuantity()).toBe(2);
        }
      }
    }
  });

  it('refuses plantSeed in the exact legacy cases with zero writes before any crop or inventory row changes', () => {
    const registry = sim.bootstrapContentRegistry();
    const outdoorSeed = registry.compiled.crops.find((crop) => sim.cropPlantingRefusal(crop, false) === null);
    const cellarSeed = registry.compiled.crops.find((crop) => sim.cropPlantingRefusal(crop, true) === null);
    expect(outdoorSeed).toBeDefined();
    expect(cellarSeed).toBeDefined();

    for (const role of roles) {
      for (const spaceId of spaces) {
        const workerOrAbove = role === 'owner' || role === 'builder' || role === 'worker';
        const allowed = spaceId === sim.TOPSIDE_SPACE_ID
          || ((spaceId === FARM_SPACE || spaceId === CELLAR_SPACE) && workerOrAbove);
        const seedKind = spaceId === CELLAR_SPACE ? cellarSeed!.seedItemKind : outdoorSeed!.seedItemKind;
        const h = buildBehaviourWriterHarness({ spaceId, role, itemKind: seedKind });
        const batch: readonly sim.Effect[] = [
          { consumeSelected: 1 },
          { plantSeed: h.tile },
        ];
        if (allowed) {
          expect(() => h.apply(batch), `plantSeed ${spaceId}/${String(role)}`).not.toThrow();
          expect(h.writes.some((entry) => entry.startsWith('world_crop.insert:'))).toBe(true);
          expect(h.selectedQuantity()).toBe(1);
        } else {
          expect(() => h.apply(batch), `plantSeed ${spaceId}/${String(role)}`).toThrow('homestead_owner_required');
          expect(h.writes, `no writes on refused plantSeed ${spaceId}/${String(role)}`).toEqual([]);
          expect(h.selectedQuantity()).toBe(2);
        }
      }
    }

    // Tile-level exclusions (reserved wildlife feed, farm plot, cellar ladder foot, outside playable farm) refuse with zero writes.
    const reserved = buildBehaviourWriterHarness({ spaceId: sim.TOPSIDE_SPACE_ID, role: null, itemKind: outdoorSeed!.seedItemKind, wildlifeReserved: true });
    expect(() => reserved.apply([{ consumeSelected: 1 }, { plantSeed: reserved.tile }])).toThrow('homestead_owner_required');
    expect(reserved.writes).toEqual([]);

    const onPlot = buildBehaviourWriterHarness({ spaceId: sim.TOPSIDE_SPACE_ID, role: null, itemKind: outdoorSeed!.seedItemKind, onFarmPlot: true });
    expect(() => onPlot.apply([{ consumeSelected: 1 }, { plantSeed: onPlot.tile }])).toThrow('homestead_owner_required');
    expect(onPlot.writes).toEqual([]);

    const ladderFoot = buildBehaviourWriterHarness({
      spaceId: CELLAR_SPACE,
      tileX: sim.CELLAR_ENTRY_TILE.tileX,
      tileY: sim.CELLAR_ENTRY_TILE.tileY,
      role: 'owner',
      itemKind: cellarSeed!.seedItemKind,
    });
    expect(() => ladderFoot.apply([{ consumeSelected: 1 }, { plantSeed: ladderFoot.tile }])).toThrow('homestead_owner_required');
    expect(ladderFoot.writes).toEqual([]);

    // Step 7 switch refuses open-island planting before any write.
    const step7 = registryWithLandRules((rules) => ({
      ...rules,
      switches: { ...rules.switches, islandCropsCampOnly: true },
    }));
    const openPlantBlocked = buildBehaviourWriterHarness({
      registry: step7,
      spaceId: sim.TOPSIDE_SPACE_ID,
      tileX: 400,
      tileY: 400,
      role: null,
      itemKind: outdoorSeed!.seedItemKind,
    });
    expect(() => openPlantBlocked.apply([{ consumeSelected: 1 }, { plantSeed: openPlantBlocked.tile }]))
      .toThrow('island_crops_camp_only');
    expect(openPlantBlocked.writes).toEqual([]);
  });
});
