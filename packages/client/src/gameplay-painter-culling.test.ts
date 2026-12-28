import { bootstrapContentRegistry, fenceJoinMask, FIXED_UNITS_PER_PIXEL, SURVIVAL_BIOMES, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { LoadedAsset } from '@orchard/ui';
import { describe, expect, it, vi } from 'vitest';
import { createGameplayPainter, sortGameplayWorldDepthItems } from './gameplay-painter.js';
import { enqueueGameplayDecorations } from './gameplay-painter-decorations.js';
import { enqueueGameplayNpcs } from './gameplay-painter-npcs.js';
import { enqueueGameplayPlaceables } from './gameplay-painter-placeables.js';
import { enqueueGameplayPlayers } from './gameplay-painter-players.js';
import { enqueueGameplayProjectiles } from './gameplay-painter-projectiles.js';
import { LocalProjectileTracker } from './local-projectile-flight.js';
import { enqueueGameplayResources } from './gameplay-painter-resources.js';

vi.mock('@orchard/engine/overworld-art', async (original) => ({
  ...await original<typeof import('@orchard/engine/overworld-art')>(),
  authoredWildlifeWorldBounds: () => ({ left: 0, top: 0, right: 16, bottom: 16 }),
  authoredWildlifeShadowBody: () => undefined,
  horseWorldBounds: () => ({ left: 0, top: 0, right: 16, bottom: 16 }),
  horseShadowBody: () => undefined,
}));

const registry = bootstrapContentRegistry();

describe('gameplay painter culling, edge equivalence and work counts', () => {
  it('culls static items failing visibleAtProjection before identity registration while retaining moving shadow casters', () => {
    const terrain = {
      spaceId: 0, seed: 1, version: 1, width: 4, height: 4,
      biomes: new Uint8Array(16).fill(4), blocked: new Uint8Array(16),
      horseJumpableTerrain: new Uint8Array(16), elevations: new Int16Array(16),
      dirtCliffRoles: new Uint8Array(16), dirtTerraces: new Uint8Array(16),
    };
    const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn() } as unknown as CanvasRenderingContext2D;
    const draw = vi.fn();
    const painter = createGameplayPainter({
      terrain, context, scale: 2, seasonalDynamic: true,
      projectionAt: () => 0,
      projectionFromElevation: () => 0,
      drawWorldReceiver: (_x, _y, paint) => paint(),
    });
    // Offscreen static item: culled before pushing to worldDepthItems.
    painter.enqueueWorldDepth(8, 32, { footY: 32, tie: 'live-map:00:object:offscreen:body', visibleAtProjection: () => false, draw });
    // Onscreen static item: enqueued normally.
    painter.enqueueWorldDepth(24, 32, { footY: 32, tie: 'live-map:00:object:onscreen:body', visibleAtProjection: () => true, draw });
    // Offscreen moving player with visibleAtProjection=false: still registers moving celestial caster!
    painter.enqueueWorldDepth(8, 32, { footY: 32, tie: 'player:offscreen', visibleAtProjection: () => false, draw });

    const items = sortGameplayWorldDepthItems(painter.worldDepthItems);
    expect(items.map((item) => item.debugTie)).toEqual(['live-map:00:object:onscreen:body', 'player:offscreen']);
    expect(painter.movingCelestialCasters).toHaveLength(1);
    for (const item of items) item.draw();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it.each([0, 1, 4])('keeps a gate in front of its row at elevation %i (BUG-247)', elevation => {
    const terrain = {
      spaceId: 0, seed: 1, version: 1, width: 4, height: 4,
      biomes: new Uint8Array(16).fill(4), blocked: new Uint8Array(16),
      horseJumpableTerrain: new Uint8Array(16), elevations: new Int16Array(16).fill(elevation),
      dirtCliffRoles: new Uint8Array(16), dirtTerraces: new Uint8Array(16),
    };
    const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn() } as unknown as CanvasRenderingContext2D;
    const painter = createGameplayPainter({ terrain, context, scale: 2, seasonalDynamic: false, projectionAt: () => 0, projectionFromElevation: () => 0, drawWorldReceiver: (_x, _y, paint) => paint() });
    painter.enqueueWorldDepth(8, 32, { footY: 32, depthOffset: 0.5, tie: 'live-map:00:object:gate:body', draw: vi.fn() });
    painter.enqueueWorldDepth(8, 32, { footY: 32, tie: 'live-map:00:object:wall:body', draw: vi.fn() });
    expect(sortGameplayWorldDepthItems(painter.worldDepthItems).map((item) => item.debugTie)).toEqual(['live-map:00:object:wall:body', 'live-map:00:object:gate:body']);
  });

  it('lights ground pieces as ground and standing pieces as standing', () => {
    const terrain = {
      spaceId: 0, seed: 1, version: 1, width: 4, height: 4,
      biomes: new Uint8Array(16).fill(4), blocked: new Uint8Array(16),
      horseJumpableTerrain: new Uint8Array(16), elevations: new Int16Array(16),
      dirtCliffRoles: new Uint8Array(16), dirtTerraces: new Uint8Array(16),
    };
    const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn() } as unknown as CanvasRenderingContext2D;
    const faces: Record<string, string | undefined> = {};
    let current = '';
    const painter = createGameplayPainter({
      terrain, context, scale: 2, seasonalDynamic: true, projectionAt: () => 0, projectionFromElevation: () => 0,
      drawWorldReceiver: (_x, _y, paint, face) => { paint(); faces[current] = face; },
    });
    painter.enqueueWorldDepth(8, 32, { footY: 32, depthPhase: 'surface', tie: 'live-map:00:object:paving:body', draw: () => { current = 'paving'; } });
    painter.enqueueWorldDepth(24, 32, { footY: 32, depthPhase: 'entity', tie: 'live-map:01:object:barrel:body', draw: () => { current = 'barrel'; } });
    for (const item of sortGameplayWorldDepthItems(painter.worldDepthItems)) item.draw();
    expect(faces).toEqual({ paving: 'flat', barrel: 'south' });
  });

  it('preserves NPC interpolation across screen edges while culling distant NPCs before expensive lookups', () => {
    const visible = { left: 100, top: 100, right: 200, bottom: 200 };
    const crossingNpc = {
      id: 1n, kind: 'sheep', displayName: 'Crossing',
      x: 96 * FIXED_UNITS_PER_PIXEL, y: 150 * FIXED_UNITS_PER_PIXEL,
      facing: 'right', moving: true, rider: undefined, wanderDirection: 'walk', authorityTick: 10n, health: 10,
    };
    const distantNpcs = Array.from({ length: 120 }, (_, i) => ({
      id: BigInt(i + 100), kind: 'sheep', displayName: `Far ${i}`,
      x: (500 + i * 16) * FIXED_UNITS_PER_PIXEL, y: 500 * FIXED_UNITS_PER_PIXEL,
      facing: 'down', moving: false, rider: undefined, wanderDirection: 'idle', authorityTick: 10n, health: 10,
    }));
    const previous = { x: 96 * FIXED_UNITS_PER_PIXEL, y: 150 * FIXED_UNITS_PER_PIXEL };
    const current = { x: 104 * FIXED_UNITS_PER_PIXEL, y: 150 * FIXED_UNITS_PER_PIXEL };
    const terrain = {
      spaceId: 0, seed: 0, version: 0, width: 1, height: 1,
      biomes: new Uint8Array([SURVIVAL_BIOMES.indexOf('plains')]),
      blocked: new Uint8Array(1), horseJumpableTerrain: new Uint8Array(1),
      elevations: new Int16Array(1), dirtCliffRoles: new Uint8Array(1), dirtTerraces: new Uint8Array(1),
    };

    for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
      const hitGets = vi.fn(() => undefined);
      const questChecks = vi.fn(() => null);
      const queued: WorldDepthItem[] = [];
      enqueueGameplayNpcs({
        debugEntitiesHidden: false,
        snapshot: {
          content: { registry },
          npcs: [crossingNpc, ...distantNpcs],
          merchants: new Map(),
          rogueEnemyProfiles: new Map(),
          outdoorEnemyProfiles: new Map(),
          clock: { authorityTick: 10n },
        },
        npcDisplay: new Map([[crossingNpc.id, current]]),
        previousNpcDisplay: new Map([[crossingNpc.id, previous]]),
        alpha,
        renderStarted: 1_000,
        npcHitFeedback: { get: hitGets } as unknown as Map<bigint, number>,
        NPC_HIT_HOP_MS: 100,
        reducedMotionPreference: { matches: true },
        visible,
        questMarkerForNpc: questChecks,
        questMarkerAnchors: [],
        projectedWorldY: (_x: number, y: number) => y,
        targetableEntities: [], shownFeet: new Map(),
        projectTargetable: (target: unknown) => target,
        enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queued.push(item),
        context: {},
        art: {},
        horseAnimationFrame: 0,
        cameraX: 0, cameraY: 0, scale: 1,
        targetableFromVisualBounds: (target: unknown) => target,
        nameplates: [],
        frameLightingModel: 'classic',
        drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
        wildlifeProfile: () => ({ species: 'sheep', variant: 0 }),
        NPC_HIT_FLASH_MS: 100,
        terrain,
      } as unknown as Parameters<typeof enqueueGameplayNpcs>[0]);

      // Interpolated x = 96 + 8 * alpha: enters visible.left (100) at alpha >= 0.5!
      expect(queued.map((item) => item.tie)).toEqual(alpha >= 0.5 ? ['npc:1'] : []);
      // Distant NPCs never even hit npcHitFeedback or questMarkerForNpc!
      expect(hitGets).toHaveBeenCalledTimes(1);
      expect(questChecks).toHaveBeenCalledTimes(alpha >= 0.5 ? 1 : 0);
    }
  });

  it('culls offscreen combat targets, surfaces and placeables before presentation resolution while keeping 1-tile fence joins intact', () => {
    const resolve = vi.fn(() => ({
      definitionId: 'object:fence', authored: true, stateJsonValid: true, state: {},
      sprite: { assetName: 'fence', asset: { name: 'fence' } as unknown as LoadedAsset, animation: 'base', scale: 1 },
      light: null, collision: { blocksMovement: true, occludesLight: false },
    }));
    const clientProcessorRuntime = vi.fn(() => null);
    // Visible window covers tiles 10..12 (world x in [160, 208], y in [160, 208]).
    // Place a visible fence at (12, 11), an offscreen neighbour at (13, 11) (1 tile outside!), and 100 distant fences.
    const rows = [
      { id: 1n, kind: 'fence', definitionId: 'object:fence', stateJson: '{}', spaceId: 0, tileX: 12, tileY: 11, open: false, lit: false },
      { id: 2n, kind: 'fence', definitionId: 'object:fence', stateJson: '{}', spaceId: 0, tileX: 13, tileY: 11, open: false, lit: false },
      ...Array.from({ length: 100 }, (_, i) => ({
        id: BigInt(10 + i), kind: 'furnace', definitionId: 'object:furnace', stateJson: '{}',
        spaceId: 0, tileX: 80 + i, tileY: 80, open: false, lit: false,
      })),
    ];
    const placeables = Object.assign(rows, { get: (id: bigint) => rows.find((row) => row.id === id) });
    const combatTargets = [
      { id: 99n, kind: 'archery_target', definitionId: 'object:archery_target', x: 2000 * FIXED_UNITS_PER_PIXEL, y: 2000 * FIXED_UNITS_PER_PIXEL },
    ];
    const queue: WorldDepthItem[] = [];
    enqueueGameplayPlaceables({
      terrain: { width: 200, height: 200, elevations: new Int16Array(200 * 200), defaultCliffFamily: 'stone_1' },
      snapshot: {
        content: { registry },
        placeables,
        players: [{ actionKind: 'none' }],
        chests: [],
        combatTargets,
        surfaces: [{ id: 1n, kind: 'marlow_tent_table', tileX: 150, tileY: 150 }],
        hives: [],
        questWorldItems: [],
        activeChest: null,
        activePlaceable: null,
        openPlaceableSlots: new Map(),
      },
      animatedOpenChestId: null, closingChestId: null, chestAnimationStartedAtMs: 0,
      debugEntitiesHidden: false,
      visible: { left: 160, top: 160, right: 208, bottom: 208 },
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queue.push(item),
      drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
      context: {}, art: { itemIcons: {} },
      cameraX: 160, cameraY: 160, scale: 1, projectionAt: () => 0,
      targetableEntities: [], shownPlayers: new Map(), objectPresentations: { resolve }, clientProcessorRuntime,
      frameLightingModel: 'classic',
    } as unknown as Parameters<typeof enqueueGameplayPlaceables>[0]);

    // Only the single visible fence at (12, 11) was resolved and enqueued!
    expect(queue.map((item) => item.tie)).toEqual(['placeable:1']);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(clientProcessorRuntime).toHaveBeenCalledTimes(1);
    // Sanity check: fenceJoinMask helper still sees east neighbour when computed.
    expect(fenceJoinMask(12, 11, (x, y) => x === 13 && y === 11)).toBeGreaterThan(0);
  });

  it('culls distant decoration lights before presentation resolution and matches spatial decoration lookup on stationary and scrolling frames', () => {
    const resolve = vi.fn((_content: unknown, row: { kind: string }) => ({
      authored: false, stateJsonValid: true, light: null,
      sprite: { asset: row.kind }, collision: null,
    }));
    const decorations = Array.from({ length: 400 }, (_, i) => ({
      id: i + 1, kind: 'nature_flower', tileX: (i % 40) * 4, tileY: Math.floor(i / 40) * 4,
      variant: 0, animationOffset: 0,
    }));
    const placeables = [
      // Offscreen campfire still inside lightVisible -> MUST still emit light!
      { id: 1n, kind: 'campfire', tileX: 12, tileY: 10, lit: true, open: false, stateJson: '{}', spaceId: TOPSIDE_SPACE_ID },
      // Distant placeables far outside lightVisible -> MUST skip objectPresentations.resolve!
      ...Array.from({ length: 80 }, (_, i) => ({
        id: BigInt(10 + i), kind: 'campfire', tileX: 100 + i, tileY: 100, lit: true, open: false, stateJson: '{}', spaceId: TOPSIDE_SPACE_ID,
      })),
    ];
    const run = (left: number, top: number) => {
      const queued: string[] = [];
      const pointLights: unknown[] = [];
      enqueueGameplayDecorations({
        collectLights: true,
        debugEntitiesHidden: false,
        activeSpaceDefinition: { spaceId: TOPSIDE_SPACE_ID, generator: 'island' },
        snapshot: {
          content: { registry },
          portals: [],
          placeables: Object.assign(placeables, { get: (id: bigint) => placeables.find((row) => row.id === id) }),
          homesteads: [],
          clock: { authorityTick: 100n },
        },
        objectPresentations: { resolve },
        visible: { left, top, right: left + 128, bottom: top + 128 },
        lightVisible: { left: left - 96, top: top - 96, right: left + 224, bottom: top + 224 },
        pointLights,
        projectedLight: (light: unknown) => light,
        homesteadSurroundingDecorations: () => [],
        seed: 1,
        topsideDecorations: () => decorations,
        topsideMapRecords: null,
        enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queued.push(String(item.tie)),
        context: {}, art: {}, cameraX: left, cameraY: top, scale: 1,
        visualTickClock: { renderTick: 0 }, renderWeather: { wind: 0 },
        frameLightingModel: 'classic',
        drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
        nameplates: [], renderedPlayerAnchors: new Map(),
      } as unknown as Parameters<typeof enqueueGameplayDecorations>[0]);
      return { queued, pointLights };
    };

    const stationary = run(32, 32);
    // Campfire at tile (12, 10) -> world (200, 176): outside visible [32, 160], INSIDE lightVisible [-64, 256]!
    expect(stationary.pointLights).toHaveLength(1);
    expect(resolve).toHaveBeenCalledTimes(1);
    // Compare spatial lookup against exact linear expectation across stationary and scrolling frames.
    for (const [left, top] of [[32, 32], [32, 32], [48, 40], [192, 128], [300, 200]] as const) {
      const expected = decorations
        .filter((d) => {
          const x = d.tileX * 16 + 8;
          const y = (d.tileY + 1) * 16;
          return x >= left && x <= left + 128 && y >= top && y <= top + 128;
        })
        .map((d) => `decoration:${d.id}`);
      expect(run(left, top).queued).toEqual(expected);
    }
  });

  it('preserves offscreen lit world items and offscreen player lights while skipping distant mount and projectile work', () => {
    const visible = { left: 0, top: 0, right: 128, bottom: 128 };
    const lightVisible = { left: -96, top: -96, right: 224, bottom: 224 };
    const torchItem = registry.items.get('item:torch');
    // 1. Offscreen lit dropped item inside lightVisible emits light without enqueueing a sprite draw.
    const resourceQueue: WorldDepthItem[] = [];
    const itemLights: unknown[] = [];
    enqueueGameplayResources({
      debugEntitiesHidden: false,
      snapshot: {
        content: { registry },
        clock: { authorityTick: 20n },
        crops: [],
        worldItems: torchItem ? [{
          id: 5n, itemKind: 'torch', quantity: 1,
          x: 160 * FIXED_UNITS_PER_PIXEL, y: 64 * FIXED_UNITS_PER_PIXEL,
          droppedAtTick: 10n, durability: 0, lit: true,
        }] : [],
      },
      worldResourcesIncludingPersonalQuest: () => [],
      homesteadSurroundingResources: () => [],
      liveMapSuppressesGeneratedResource: () => false,
      seed: 1,
      visible, lightVisible, collectLights: true, pointLights: itemLights,
      projectedLight: (light: unknown) => light,
      windTrees: [], renderWeather: {}, weatherVisualTick: 0,
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => resourceQueue.push(item),
      context: {}, art: {}, cameraX: 0, cameraY: 0, scale: 1,
      visualTickClock: { renderTick: 10 },
      treeShakeRemaining: new Map(), resourceGlanceRemaining: new Map(), effectPhase: 0,
    } as unknown as Parameters<typeof enqueueGameplayResources>[0]);
    expect(resourceQueue).toHaveLength(0);
    if (torchItem?.light !== undefined) expect(itemLights).toHaveLength(1);

    // 2. Offscreen player skips mount scan while still updating renderedPlayerAnchors.
    const npcFind = vi.fn();
    const npcs = Object.assign([], { find: npcFind });
    const anchors = new Map<string, { x: number; y: number }>();
    const playerQueue: WorldDepthItem[] = [];
    enqueueGameplayPlayers({
      debugEntitiesHidden: false,
      snapshot: {
        identityHex: 'local',
        players: [{
          identity: { toHexString: () => 'remote-far' }, spaceId: 0,
          x: 600 * FIXED_UNITS_PER_PIXEL, y: 600 * FIXED_UNITS_PER_PIXEL,
          facing: 'down', actionKind: 'none', actionStartedTick: 0n,
          equippedKind: 'empty', equippedLit: false,
        }],
        placeables: [], npcs, profiles: new Map([['remote-far', { online: true }]]),
        playerJumps: new Map(), appearances: new Map(), content: { registry },
        chests: [], combatTargets: [], fishingCasts: new Map(),
      },
      remoteDisplay: new Map(), previousRemoteDisplay: new Map(), alpha: 1,
      wildlifeProfile: () => null, renderTickClock: { renderTick: 10 },
      renderedLocal: null, projectionAt: () => 0, renderedPlayerAnchors: anchors,
      equippedLightRow: () => null, selectedItem: () => 'empty',
      liveItemContentDefinition: vi.fn(() => null), lightPreviewKind: null,
      collectLights: true, lightVisible, visualTickClock: { renderTick: 10 },
      pointLights: [], projectedLight: (light: unknown) => light,
      visible, targetableEntities: [], shownPlayers: new Map(), predicted: null,
      liveEquippedItemFacing: () => 'down', cursorFacing: () => null, previousPredicted: null,
      nameplates: [], profileName: () => 'Far',
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => playerQueue.push(item),
      avatarAnimations: new Map(), bowChargeStartedAtMs: null,
      localActionPresentation: { sample: () => null, complete: vi.fn() },
      authoredActionArt: { resolve: () => undefined }, art: {}, unknownActionKinds: new Set(),
      currentBowChargeMs: () => 0, context: {}, horseAnimationFrame: 0,
      cameraX: 0, cameraY: 0, scale: 1, reducedMotionPreference: { matches: true },
      frameLightingModel: 'classic', drawSouthFacingReceiver: () => undefined, objectPresentations: {},
    } as unknown as Parameters<typeof enqueueGameplayPlayers>[0]);
    expect(anchors.get('remote-far')).toEqual({ x: 600, y: 600, lift: 0 });
    expect(playerQueue).toHaveLength(0);
    expect(npcFind).not.toHaveBeenCalled();

    // 3. Offscreen projectile skips owner/mount/target work before arc presentation.
    const combatTargetGet = vi.fn();
    const ownerHexSpy = vi.fn(() => 'far-owner');
    const projectileQueue: WorldDepthItem[] = [];
    enqueueGameplayProjectiles({
      visible,
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => projectileQueue.push(item),
      context: {}, art: {}, cameraX: 0, cameraY: 0, scale: 1,
      debugEntitiesHidden: false,
      snapshot: {
        projectiles: [{
          id: 7n, owner: { toHexString: ownerHexSpy }, state: 'flying',
          x: 900 * FIXED_UNITS_PER_PIXEL, y: 900 * FIXED_UNITS_PER_PIXEL,
          velocityX: 4, velocityY: 0, spawnedTick: 1n, hitKind: 'combat_target', hitId: 1,
        }],
        combatTargets: { get: combatTargetGet },
        npcs: [],
      },
      projectileDisplay: new Map(), projectileFlightTicks: new Map(), projectileHitProgress: new Map(),
      renderTickClock: { renderTick: 5 }, localProjectiles: new LocalProjectileTracker(), projectileCollision: {},
    } as unknown as Parameters<typeof enqueueGameplayProjectiles>[0]);
    expect(projectileQueue).toHaveLength(0);
    expect(ownerHexSpy).not.toHaveBeenCalled();
    expect(combatTargetGet).not.toHaveBeenCalled();
  });
});
