import {
  SURVIVAL_WORLD_SEED,
  SURVIVAL_WORLD_SIZE,
  SURVIVAL_TREE_KINDS,
  SURVIVAL_ORE_KINDS,
  FIXED_UNITS_PER_PIXEL,
  CELLAR_ENTRY_TILE,
  CELLAR_EXIT_TILE,
  RESIDENCE_TRAPDOOR_TILE,
  cellarPlayableTile,
  residencePlayableTile,
  movePlayer,
  type PlayerState,
  PLAYER_HITBOX_FOOT_OFFSET,
  PLAYER_HITBOX_TOP,
  DEBUG_SPACE_ID,
  TILE_SIZE_FIXED,
  bootstrapContentRows,
  hearthLobbyCollision,
  bootstrapContentRegistry,
  buildContentRegistry,
  generateSurvivalResources,
  survivalBiomeAt,
  terrainWalkingStepAllowed,
  runtimeVigourDefinition,
  runtimeResourceDefinition,
  placedObjectObstacles,
  runtimeResourceObstacle,
  runtimeToolDefinition,
} from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE_FIXED,
  canUseFarmTile,
  canTendTree,
  chunkAt,
  cropStage,
  CROP_GROWTH_TICKS,
  createAuthoritySurvivalCollisionMap,
  createAuthoritySpaceCollisionMap,
  createMmoFarmCollisionMap,
  decodeDirection,
  farmParcelLayout,
  farmToolUseResult,
  farmSoilRestoreResult,
  tilePlacementResult,
  isFarmBedTile,
  isTillableSurvivalTile,
  itemDropPosition,
  itemWithinPickupReach,
  inputIsStale,
  staysLow,
  movementCreditAvailable,
  queueMovementAcknowledgement,
  drainMovementAcknowledgement,
  drainMovementRunQueue,
  nextActionStartedTick,
  presenceLeaseExpired,
  portalUseResult,
  resourceHarvestResult as resourceHarvestResultWithContent,
  resourceGatherResult,
  settleMovementRun,
  sprintIntentSuppressesVigourRegen,
  terrainCollisionForSpace,
  toolSpendResult,
} from './world-rules.js';
import { cellFlags } from '@orchard/sim/cell-flags';

const contentRegistry = bootstrapContentRegistry();

const resourceHarvestResult = (
  playerX: number,
  playerY: number,
  itemKind: string,
  resource: { readonly kind: string; readonly tileX: number; readonly tileY: number; readonly depleted: boolean },
  tool = runtimeToolDefinition(contentRegistry, itemKind),
) => resourceHarvestResultWithContent(
  playerX, playerY, itemKind, resource, tool, contentRegistry,
);

describe('overworld authority rules', () => {
  it('World/Spaces & Interiors: accepts nearby portal use and rejects range, space, and mounted paths', () => {
    const portal = { fromSpace: 0, fromTileX: 10, fromTileY: 12 };
    const nearby = {
      spaceId: 0,
      x: 11 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      y: 12 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      facing: 'down',
    };
    expect(portalUseResult(nearby, portal, false)).toBe('ok');
    expect(portalUseResult({ ...nearby, x: 13 * TILE_SIZE_FIXED }, portal, false)).toBe('portal_out_of_range');
    expect(portalUseResult({ ...nearby, spaceId: 1 }, portal, false)).toBe('portal_out_of_range');
    expect(portalUseResult(nearby, portal, true)).toBe('no_horses_underground');
    expect(portalUseResult(nearby, portal, true, true)).toBe('ok');
  });
  it('World/Spaces & Interiors: climbs a cellar ladder only from the tile at its foot, facing it', () => {
    const ladder = { kind: 'cellar_exit:toby', fromSpace: 0, fromTileX: 10, fromTileY: 12 };
    const standing = (tileX: number, tileY: number, facing = 'up') => ({
      spaceId: 0,
      x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
      facing,
    });
    expect(portalUseResult(standing(10, 13), ladder, false)).toBe('ok');
    // Standing on the ladder's own floor tile (pressed against the north wall)
    // reaches the rungs too (BUG-217); the sides and further south are out.
    expect(portalUseResult(standing(10, 12), ladder, false)).toBe('ok');
    expect(portalUseResult(standing(10, 11), ladder, false)).toBe('portal_out_of_range');
    expect(portalUseResult(standing(11, 12), ladder, false)).toBe('portal_out_of_range');
    expect(portalUseResult(standing(9, 12), ladder, false)).toBe('portal_out_of_range');
    expect(portalUseResult(standing(11, 13), ladder, false)).toBe('portal_out_of_range');
    expect(portalUseResult(standing(9, 13), ladder, false)).toBe('portal_out_of_range');
    expect(portalUseResult(standing(10, 14), ladder, false)).toBe('portal_out_of_range');
    // Standing at the foot or pressed against the wall but looking elsewhere does not reach.
    for (const facing of ['down', 'left', 'right', 'upLeft', 'upRight', 'idle', 'sideways']) {
      expect(portalUseResult(standing(10, 13, facing), ladder, false)).toBe('portal_out_of_range');
      expect(portalUseResult(standing(10, 12, facing), ladder, false)).toBe('portal_out_of_range');
    }
    expect(portalUseResult(standing(10, 13), ladder, true)).toBe('no_horses_underground');
    expect(portalUseResult(standing(10, 12), ladder, true)).toBe('no_horses_underground');

    // Walk up under the real cellar ladder until stopped by the north wall (BUG-217).
    const cellarOriginX = CELLAR_EXIT_TILE.tileX - 4;
    const cellarOriginY = CELLAR_EXIT_TILE.tileY - 4;
    const cellarSize = 12;
    const cellarBlocked = new Uint8Array(cellarSize * cellarSize);
    for (let y = 0; y < cellarSize; y += 1) {
      for (let x = 0; x < cellarSize; x += 1) {
        cellarBlocked[y * cellarSize + x] = cellarPlayableTile(cellarOriginX + x, cellarOriginY + y) ? 0 : 1;
      }
    }
    const cellarMap = { width: cellarSize, height: cellarSize, originX: cellarOriginX, originY: cellarOriginY, blocked: cellarBlocked };
    let climber: PlayerState = {
      position: {
        x: CELLAR_ENTRY_TILE.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
        y: CELLAR_ENTRY_TILE.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET,
      },
      facing: 'up',
      moving: true,
      location: 'estate',
    };
    const realLadder = { kind: 'cellar_exit:toby', fromSpace: 40_001, fromTileX: CELLAR_EXIT_TILE.tileX, fromTileY: CELLAR_EXIT_TILE.tileY };
    for (let step = 0; step < 80; step += 1) {
      const prevY = climber.position.y;
      climber = movePlayer(climber, 'up', cellarMap);
      expect(portalUseResult({ spaceId: 40_001, ...climber.position, facing: climber.facing }, realLadder, false)).toBe('ok');
      if (climber.position.y === prevY) break;
    }
    expect(climber.position.y).toBe(CELLAR_EXIT_TILE.tileY * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET + PLAYER_HITBOX_TOP);

    // Same walk check for the way down through the residence trapdoor:
    // arriving from the cellar, stepping onto the trapdoor, and pressing against the east wall beside it.
    const resBlocked = new Uint8Array(16 * 16);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) resBlocked[y * 16 + x] = residencePlayableTile(x, y, 0) ? 0 : 1;
    }
    const resMap = { width: 16, height: 16, blocked: resBlocked };
    const realTrapdoor = { kind: 'cellar_enter:toby', fromSpace: 40_000, fromTileX: RESIDENCE_TRAPDOOR_TILE.tileX, fromTileY: RESIDENCE_TRAPDOOR_TILE.tileY };
    let visitor: PlayerState = {
      position: {
        x: RESIDENCE_TRAPDOOR_TILE.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
        y: (RESIDENCE_TRAPDOOR_TILE.tileY + 1) * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET,
      },
      facing: 'up',
      moving: true,
      location: 'estate',
    };
    expect(portalUseResult({ spaceId: 40_000, ...visitor.position, facing: visitor.facing }, realTrapdoor, false)).toBe('ok');
    for (let step = 0; step < 16; step += 1) visitor = movePlayer(visitor, 'up', resMap);
    expect(portalUseResult({ spaceId: 40_000, ...visitor.position, facing: visitor.facing }, realTrapdoor, false)).toBe('ok');
    for (let step = 0; step < 40; step += 1) visitor = movePlayer(visitor, 'right', resMap);
    expect(portalUseResult({ spaceId: 40_000, ...visitor.position, facing: visitor.facing }, realTrapdoor, false)).toBe('ok');
    // Trapdoors and doors keep the generous three-by-three threshold.
    expect(portalUseResult(standing(11, 12, 'down'), { ...ladder, kind: 'cellar_enter:toby' }, false)).toBe('ok');
  });
  it('Systems/Stats & Vitals: commits exact tool costs and leaves rejected spends unchanged', () => {
    expect(toolSpendResult(10_000, 0n, 100n, 1_500, 8, false)).toEqual({
      ok: true, costCenti: 1_500, vigourCenti: 8_500, lastSwingTick: 100n,
    });
    expect(toolSpendResult(10_000, 0n, 100n, 1_501, 8, true)).toEqual({
      ok: true, costCenti: 751, vigourCenti: 9_249, lastSwingTick: 100n,
    });
    expect(toolSpendResult(8_500, 100n, 107n, 1_500, 8, false)).toEqual({
      ok: false, code: 'swing_too_soon',
    });
    expect(toolSpendResult(1_499, 100n, 108n, 1_500, 8, false)).toEqual({
      ok: false, code: 'insufficient_vigour',
    });
  });

  it('prices sword hits and free swings from the increased authored vigour cost', () => {
    const sword = runtimeVigourDefinition(contentRegistry, 'sword');
    expect(sword).toEqual({ costCenti: 3_600, minimumSwingTicks: 7 });
    if (sword === null) throw new Error('sword vigour fixture missing');
    expect(toolSpendResult(10_000, 0n, 100n, sword.costCenti, sword.minimumSwingTicks, false))
      .toMatchObject({ ok: true, costCenti: 3_600, vigourCenti: 6_400 });
    expect(toolSpendResult(10_000, 0n, 100n, sword.costCenti, sword.minimumSwingTicks, true))
      .toMatchObject({ ok: true, costCenti: 1_800, vigourCenti: 8_200 });
    expect(toolSpendResult(3_599, 0n, 100n, sword.costCenti, sword.minimumSwingTicks, false))
      .toEqual({ ok: false, code: 'insufficient_vigour' });
    expect(toolSpendResult(1_799, 0n, 100n, sword.costCenti, sword.minimumSwingTicks, true))
      .toEqual({ ok: false, code: 'insufficient_vigour' });
  });

  it('uses stable chunk boundaries and decodes only protocol directions', () => {
    expect(chunkAt(CHUNK_SIZE_FIXED - 1)).toBe(0);
    expect(chunkAt(CHUNK_SIZE_FIXED)).toBe(1);
    expect(chunkAt(-1)).toBe(-1);
    expect(decodeDirection('upLeft')).toBe('upLeft');
    expect(decodeDirection('idle')).toBeNull();
    expect(decodeDirection('teleport')).toBeUndefined();
  });

  it('enforces authoritative reach and the shared-tree cooldown boundary', () => {
    expect(canTendTree(0, 0, 2 * TILE_SIZE_FIXED, 0, 0, 0n, 0n)).toBe('ok');
    expect(canTendTree(0, 0, 2 * TILE_SIZE_FIXED + 1, 0, 0, 0n, 0n)).toBe('out_of_range');
    expect(canTendTree(0, 0, TILE_SIZE_FIXED, 0, 1, 100n, 119n)).toBe('cooldown');
    expect(canTendTree(0, 0, TILE_SIZE_FIXED, 0, 1, 100n, 120n)).toBe('ok');
  });

  it('expires crash ghosts after the heartbeat lease, not at its boundary', () => {
    expect(presenceLeaseExpired(1_000_000n, 31_000_000n)).toBe(false);
    expect(presenceLeaseExpired(1_000_000n, 31_000_001n)).toBe(true);
  });

  it('stops stale input after two seconds while leaving presence alive', () => {
    expect(inputIsStale(1_000_000n, 3_000_000n)).toBe(false);
    expect(inputIsStale(1_000_000n, 3_000_001n)).toBe(true);
    expect(presenceLeaseExpired(1_000_000n, 3_000_001n)).toBe(false);
  });
  it('keeps somebody low who stands still for longer than a walk may go unconfirmed', () => {
    for (const stale of [false, true]) expect(staysLow({ low: true, direction: 'idle' }, stale)).toBe(true);
    expect(staysLow({ low: true, direction: 'left' }, false)).toBe(true);
    expect(staysLow({ low: true, direction: 'left' }, true)).toBe(false);
    for (const stale of [false, true]) expect(staysLow({ low: false, direction: 'idle' }, stale)).toBe(false);
  });

  it('settles taps between authority ticks and caps conflicting backlog', () => {
    expect(settleMovementRun('right', false, 10n, 12n, 'idle', 0)).toEqual({
      pendingDirection: 'right', pendingSteps: 2, rejectedSteps: 0n,
    });
    expect(settleMovementRun('idle', false, 10n, 12n, 'idle', 0)).toEqual({
      pendingDirection: 'idle', pendingSteps: 0, rejectedSteps: 0n,
    });
    expect(settleMovementRun('left', false, 0n, 40n, 'right', 4)).toEqual({
      pendingDirection: 'right:4|left:20', pendingSteps: 24, rejectedSteps: 20n,
    });
    expect(settleMovementRun('right', false, 0n, 40n, 'right', 4)).toEqual({
      pendingDirection: 'right', pendingSteps: 24, rejectedSteps: 20n,
    });
  });

  it('drains compressed direction transitions in original run order', () => {
    expect(drainMovementRunQueue('right:4|up:6', 10, 6)).toEqual({
      intents: [
        { direction: 'right', sprinting: false, low: false },
        { direction: 'right', sprinting: false, low: false },
        { direction: 'right', sprinting: false, low: false },
        { direction: 'right', sprinting: false, low: false },
        { direction: 'up', sprinting: false, low: false },
        { direction: 'up', sprinting: false, low: false },
      ],
      pendingDirection: 'up',
      pendingSteps: 4,
    });
    expect(drainMovementRunQueue('up', 4, 6)).toEqual({
      intents: [
        { direction: 'up', sprinting: false, low: false },
        { direction: 'up', sprinting: false, low: false },
        { direction: 'up', sprinting: false, low: false },
        { direction: 'up', sprinting: false, low: false },
      ],
      pendingDirection: 'idle',
      pendingSteps: 0,
    });
  });

  it('preserves sprint state across compressed movement transitions', () => {
    expect(settleMovementRun('right', true, 10n, 13n, 'idle', 0)).toEqual({
      pendingDirection: 'right!:3', pendingSteps: 3, rejectedSteps: 0n,
    });
    expect(settleMovementRun('right', false, 13n, 16n, 'right!:3', 3)).toEqual({
      pendingDirection: 'right!:3|right:3', pendingSteps: 6, rejectedSteps: 0n,
    });
    expect(drainMovementRunQueue('right!:2|up:1', 3, 3).intents).toEqual([
      { direction: 'right', sprinting: true, low: false },
      { direction: 'right', sprinting: true, low: false },
      { direction: 'up', sprinting: false, low: false },
    ]);
  });

  it('keeps a low walk apart from an upright one, and never beside a sprint', () => {
    expect(settleMovementRun('right', false, 10n, 13n, 'right', 2, true)).toEqual({
      pendingDirection: 'right:2|right~:3', pendingSteps: 5, rejectedSteps: 0n,
    });
    expect(settleMovementRun('right', false, 13n, 15n, 'right~:3', 3, true).pendingDirection).toBe('right~:5');
    expect(settleMovementRun('right', true, 10n, 12n, 'idle', 0, true).pendingDirection).toBe('right!:2');
    expect(drainMovementRunQueue('right~:3|up:1', 4, 2)).toEqual({
      intents: [
        { direction: 'right', sprinting: false, low: true },
        { direction: 'right', sprinting: false, low: true },
      ],
      pendingDirection: 'right~:1|up:1',
      pendingSteps: 2,
    });
    // One low run left over must not come back as an upright one.
    expect(drainMovementRunQueue('up~:4', 4, 1).pendingDirection).toBe('up~:3');
  });

  it('resumes Vigour regeneration when held sprint intent is no longer affordable', () => {
    expect(sprintIntentSuppressesVigourRegen(true, 0, 17)).toBe(false);
    expect(sprintIntentSuppressesVigourRegen(true, 16, 17)).toBe(false);
    expect(sprintIntentSuppressesVigourRegen(true, 17, 17)).toBe(true);
    expect(sprintIntentSuppressesVigourRegen(false, 10_000, 17)).toBe(false);
  });

  it('does not acknowledge a transition until its entire catch-up queue drains', () => {
    expect(queueMovementAcknowledgement(4n, 5n, 7)).toEqual({
      settledSequence: 4n, pendingSequence: 5n,
    });
    expect(drainMovementAcknowledgement(4n, 5n, 1)).toEqual({
      settledSequence: 4n, pendingSequence: 5n,
    });
    expect(drainMovementAcknowledgement(4n, 5n, 0)).toEqual({
      settledSequence: 5n, pendingSequence: 0n,
    });
    expect(queueMovementAcknowledgement(5n, 6n, 0)).toEqual({
      settledSequence: 6n, pendingSequence: 0n,
    });
  });

  it('clamps movement credit to elapsed server time plus the burst allowance', () => {
    expect(movementCreditAvailable(1_000_000n, 0n, 1_000_000n)).toBe(6);
    expect(movementCreditAvailable(1_000_000n, 6n, 1_050_000n)).toBe(3);
    expect(movementCreditAvailable(1_000_000n, 9n, 1_050_000n)).toBe(0);
  });

  it('re-triggers repeated one-shots even inside one authority tick', () => {
    expect(nextActionStartedTick(10n, 12n)).toBe(12n);
    expect(nextActionStartedTick(12n, 12n)).toBe(13n);
  });

  it('lays out 25 non-overlapping farms and validates only authored bed tiles', () => {
    const parcels = Array.from({ length: 25 }, (_, slot) => farmParcelLayout(slot));
    expect(parcels.every((parcel) => parcel !== null)).toBe(true);
    expect(farmParcelLayout(25)).toBeNull();
    const first = parcels[0];
    const second = parcels[1];
    if (first === undefined || first === null || second === undefined || second === null) {
      throw new Error('missing fixture parcel');
    }
    expect(second.originX).toBeGreaterThanOrEqual(first.originX + first.width);
    expect(isFarmBedTile(first, first.originX + 2, first.originY + 5)).toBe(true);
    expect(isFarmBedTile(first, first.originX + 1, first.originY + 5)).toBe(false);
  });

  it('keeps farm use within authoritative reach and derives growth from the world clock', () => {
    expect(canUseFarmTile(4 * TILE_SIZE_FIXED, 4 * TILE_SIZE_FIXED, 6, 4)).toBe(true);
    expect(canUseFarmTile(4 * TILE_SIZE_FIXED, 4 * TILE_SIZE_FIXED, 7, 4)).toBe(false);
    expect(cropStage(10n, 10n)).toBe(0);
    expect(cropStage(10n, 10n + CROP_GROWTH_TICKS / 3n)).toBe(1);
    expect(cropStage(10n, 10n + CROP_GROWTH_TICKS * 2n / 3n)).toBe(2);
    expect(cropStage(10n, 10n + CROP_GROWTH_TICKS)).toBe(3);
    expect(cropStage(0n, CROP_GROWTH_TICKS)).toBe(3);
  });

  it('uses only world bounds as collision in the open farm sample', () => {
    const collision = createMmoFarmCollisionMap(80, 80);
    expect(collision.blocked[0]).toBe(1);
    expect(collision.blocked[16 * collision.width + 24]).toBe(0);
  });

  it('World/Spaces & Interiors: keeps collision dimensions and mutable obstacles local to each space', () => {
    const debug = createAuthoritySpaceCollisionMap(contentRegistry, DEBUG_SPACE_ID, [{
      kind: 'tree_oak', definitionId: 'resource:tree_oak', tileX: 5, tileY: 5, depleted: false,
    }]);
    const topside = createAuthoritySurvivalCollisionMap(contentRegistry, []);
    expect(debug.width).toBe(32);
    expect(topside.width).toBe(SURVIVAL_WORLD_SIZE);
    expect(debug.blocked[0]).toBe(1);
    expect(debug.blocked[5 * debug.width + 5]).toBe(0);
    expect(debug.obstacles).toHaveLength(1);
    // Static world S3-final: the topside authority base is solid with no static obstacles; the pinned
    // chunk publication supplies every channel and the static obstacles when it serves.
    expect(topside.blocked.every(value => value === 1)).toBe(true);
    expect(topside.obstacles).toEqual([]);
    expect(debug.elevations).toBeUndefined();
    expect(debug.terrainTransitions).toBeUndefined();
  // This compiles every space collision map and can queue behind other
  // CPU-heavy world suites; its isolated runtime is much lower than the
  // full-suite ceiling, so retain assertions and allow scheduler headroom.
  });

  it('dispatches authored lobby spaces to shared collision and rejects swimming/flying', () => {
    const lobby=bootstrapContentRows().find(row=>row.id==='space:delve_lobby')!;
    const rows = bootstrapContentRows().filter(row=>row.id!=='space:delve_lobby').map(
      row => row.id !== 'space:debug_flat' ? row : {...row,json:JSON.stringify({
        ...JSON.parse(String(lobby.json)),portals:[],id:'space:debug_flat',spaceId:DEBUG_SPACE_ID,
      })},
    );
    const registry = buildContentRegistry(rows).registry;
    const { traversalChannels, ...legacy } = terrainCollisionForSpace(registry, DEBUG_SPACE_ID);
    expect(legacy).toEqual(hearthLobbyCollision(registry,DEBUG_SPACE_ID));
    expect(Array.from(traversalChannels!.solidBlocked)).toEqual(Array.from(legacy.blocked, Number));
    expect(terrainCollisionForSpace(registry, DEBUG_SPACE_ID, 'air').blocked.every(Boolean)).toBe(true);
  });

  it('keys static terrain collision by the supplied live content revision', () => {
    const revisedRows = bootstrapContentRows().map((row) => {
      if (row.id !== 'space:debug_flat') return row;
      const definition = JSON.parse(String(row.json)) as Record<string, unknown>;
      return { ...row, json: JSON.stringify({ ...definition, sizeTiles: 48 }) };
    });
    const revisedRegistry = buildContentRegistry(revisedRows).registry;
    const original = terrainCollisionForSpace(contentRegistry, DEBUG_SPACE_ID);
    const revised = terrainCollisionForSpace(revisedRegistry, DEBUG_SPACE_ID);
    expect(original.width).toBe(32);
    expect(revised.width).toBe(48);
    expect(revised.height).toBe(48);
  });

  it('opens persistent cellar excavation tiles without mutating cached starter collision', () => {
    const instance = { spaceId: 10_000, sizeTier: 0, residenceSpaceId: 30_000 };
    const base = createAuthoritySpaceCollisionMap(contentRegistry, 30_001, [], [], 'ground', [], instance);
    const dynamic = createAuthoritySpaceCollisionMap(
      contentRegistry, 30_001, [], [], 'ground', [], instance, [{ tileX: 500, tileY: 500 }],
    );
    const footprint = [
      500 * dynamic.width + 500,
      500 * dynamic.width + 501,
      501 * dynamic.width + 500,
      501 * dynamic.width + 501,
    ];
    expect(base.blocked[footprint[0]!]).toBe(0);
    expect(base.elevations?.[footprint[0]!]).toBe(1);
    expect(base.fixedTerrainPlane).toBe(0);
    expect(base.terrainPlaneBlocked).toBeDefined();
    for (const index of footprint) {
      expect(dynamic.blocked[index]).toBe(0);
      expect(dynamic.elevations?.[index]).toBe(0);
      expect(base.elevations?.[index]).toBe(1);
    }
    expect(dynamic.terrainPlaneBlocked).toBeDefined();
  });

  it('shares walkable roguelike interior stairs with the client terrain contract', () => {
    const collision = createAuthoritySpaceCollisionMap(contentRegistry, 50_104, [], [], 'ground', [], {
      spaceId: 50_104,
      instanceKind: 'roguelike',
      seed: 417,
      roomNumber: 4,
      roomKind: 'combat',
      theme: 'volcanic',
    });
    expect(collision.fixedTerrainPlane).toBeUndefined();
    expect(collision.terrainTransitions).toHaveLength(2);
    expect(collision.blocked[15 * collision.width + 16]).toBe(0);
    expect(terrainWalkingStepAllowed(
      collision.elevations!,
      collision.width,
      collision.height,
      collision.terrainTransitions ?? [],
      16,
      16,
      16,
      15,
    )).toBe(true);
  });

  it('keeps live rows on the solid topside base: resource boxes follow depletion (S3-final)', () => {
    const resource = { kind: 'tree_oak', definitionId: 'resource:tree_oak', tileX: 400, tileY: 400 };
    const live = createAuthoritySurvivalCollisionMap(contentRegistry, [{ ...resource, depleted: false }]);
    const depleted = createAuthoritySurvivalCollisionMap(contentRegistry, [{ ...resource, depleted: true }]);
    // Terrain, water and ridges come from the published chunks (chunk parity suites); the base alone is solid.
    expect(live.blocked[resource.tileY * live.width + resource.tileX]).toBe(1);
    expect(live.obstacles).toHaveLength((depleted.obstacles?.length ?? 0) + 1);
  });

  it('Systems/Crafting: blocks closed placeables but lets open gates pass and stands lights on their post', () => {
    const collision = createAuthoritySurvivalCollisionMap(contentRegistry, [], [], 'ground', [
      ...[{ kind: 'barrel', open: false }, { kind: 'fence_gate', open: true }, { kind: 'standing_torch', open: false }]
        .map((row, index) => ({ ...row, definitionId: `object:${row.kind}`, tileX: 20 + index * 2, tileY: 20,
          stateJson: row.kind === 'fence_gate' ? '{"open":true}' : '{}' }))
        .map((row, index, rows) => ({ ...row, obstacles: placedObjectObstacles(contentRegistry, rows)[index]! })),
    ]);
    const within = (tileX: number) => collision.obstacles?.filter((obstacle) => Math.floor(obstacle.left / TILE_SIZE_FIXED) === tileX
      && Math.floor(obstacle.top / TILE_SIZE_FIXED) === 20) ?? [];
    // The barrel blocks its drawn foot, 12 pixels wide, and lets arrows over it; the torch only its post; the open gate blocks nothing.
    expect(within(20)).toEqual([{ left: 322 * 16, top: 324 * 16, right: 334 * 16 - 1, bottom: 336 * 16 - 1, low: true }]);
    expect(within(22)).toEqual([]);
    expect(within(24)).toEqual([{ left: 389 * 16, top: 326 * 16, right: 395 * 16 - 1, bottom: 332 * 16 - 1 }]);
  });

  it('keeps topside water solid until the published chunks serve (S3-final fail safe)', () => {
    const collision = createAuthoritySurvivalCollisionMap(contentRegistry, [], [], 'water');
    expect(collision.blocked.every(value => value === 1)).toBe(true);
    expect(collision.obstacles).toEqual([]);
  });

  it('requires the matching tool and gives axes a broader authoritative reach', () => {
    const resource = generateSurvivalResources().find((candidate) => candidate.kind.startsWith('tree_'));
    if (!resource) throw new Error('missing generated resource fixture');
    const x = resource.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = resource.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(resourceHarvestResult(x, y, 'axe', { ...resource, depleted: false })).toBe('ok');
    for (const kind of SURVIVAL_TREE_KINDS) {
      expect(resourceHarvestResult(x, y, 'axe', { ...resource, kind, depleted: false })).toBe('ok');
    }
    expect(resourceHarvestResult(x, y, 'axe', { ...resource, kind: 'rock', depleted: false })).toBe('wrong_tool');
    expect(resourceHarvestResult(x, y, 'pickaxe', { ...resource, depleted: false })).toBe('wrong_tool');
    for (const kind of SURVIVAL_ORE_KINDS) {
      const minimumTier = runtimeResourceDefinition(contentRegistry, kind)?.interaction.tool?.minimumTier ?? 0;
      expect(resourceHarvestResult(x, y, 'pickaxe', { ...resource, kind, depleted: false }))
        .toBe((runtimeToolDefinition(contentRegistry, 'pickaxe')?.tier ?? 0) >= minimumTier ? 'ok' : 'wrong_tool');
      expect(resourceHarvestResult(x, y, 'axe', { ...resource, kind, depleted: false })).toBe('wrong_tool');
    }
    expect(resourceHarvestResult(x, y, 'pickaxe', { ...resource, kind: 'rock_large', depleted: false })).toBe('ok');
    expect(resourceHarvestResult(x, y, 'axe', { ...resource, kind: 'rock_large', depleted: false })).toBe('wrong_tool');
    expect(resourceHarvestResult(x, y, 'axe', { ...resource, depleted: true })).toBe('depleted');
    expect(resourceHarvestResult(x + 2 * TILE_SIZE_FIXED, y, 'axe', { ...resource, depleted: false })).toBe('ok');
    const treeBounds = runtimeResourceObstacle(
      contentRegistry, resource, resource.tileX, resource.tileY,
    )!;
    const treeAlignedY = Math.floor((treeBounds.top + treeBounds.bottom) / 2)
      + PLAYER_HITBOX_FOOT_OFFSET + (PLAYER_HITBOX_TOP / 2);
    expect(resourceHarvestResult(treeBounds.right + 2 * TILE_SIZE_FIXED, treeAlignedY, 'axe', { ...resource, depleted: false })).toBe('ok');
    expect(resourceHarvestResult(treeBounds.right + 2 * TILE_SIZE_FIXED + 1, treeAlignedY, 'axe', { ...resource, depleted: false })).toBe('out_of_range');
    const rockBounds = runtimeResourceObstacle(
      contentRegistry, { ...resource, kind: 'rock_large' }, resource.tileX, resource.tileY,
    )!;
    const rockAlignedY = Math.floor((rockBounds.top + rockBounds.bottom) / 2)
      + PLAYER_HITBOX_FOOT_OFFSET + (PLAYER_HITBOX_TOP / 2);
    expect(resourceHarvestResult(rockBounds.right + 2 * TILE_SIZE_FIXED + 1, rockAlignedY, 'pickaxe', {
      ...resource, kind: 'rock_large', depleted: false,
    })).toBe('out_of_range');
  });

  it('uses supplied live metadata for a renamed tool without granting metadata-only use dispatch', () => {
    const resource = generateSurvivalResources().find((candidate) => candidate.kind.startsWith('tree_'));
    if (!resource) throw new Error('missing generated resource fixture');
    const x = resource.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = resource.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const arboristTool = {
      specialization: 'woodcutting' as const,
      tier: 2,
      reachTiles: 2,
      swingTicks: 7,
      avatarAction: 'swing_arborist',
    };
    expect(resourceHarvestResult(
      x, y, 'arborist_blade', { ...resource, depleted: false }, arboristTool,
    )).toBe('ok');
    expect(resourceHarvestResult(
      x, y, 'arborist_blade', { ...resource, kind: 'rock', depleted: false }, arboristTool,
    )).toBe('wrong_tool');
    expect(resourceHarvestResult(
      x, y, 'arborist_blade', { ...resource, depleted: false }, null,
    )).toBe('wrong_tool');
  });

  it('allows nearby loose resources to be gathered without a tool', () => {
    const resource = { kind: 'loose_stone', tileX: 10, tileY: 10, depleted: false };
    const x = resource.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = resource.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(resourceGatherResult(x, y, resource)).toBe('ok');
    expect(resourceGatherResult(x, y, { ...resource, kind: 'fallen_branch' })).toBe('ok');
    expect(resourceGatherResult(x, y, { ...resource, kind: 'rock_large' })).toBe('not_gatherable');
    expect(resourceGatherResult(x, y, { ...resource, depleted: true })).toBe('depleted');
    expect(resourceGatherResult(x + 25 * FIXED_UNITS_PER_PIXEL, y, resource)).toBe('out_of_range');
  });

  it('authorizes hoeing and watering from tool, terrain, occupancy, state, and reach', () => {
    let grass: { tileX: number; tileY: number } | undefined;
    let water: { tileX: number; tileY: number } | undefined;
    for (let tileY = 0; tileY < SURVIVAL_WORLD_SIZE && (!grass || !water); tileY += 1) {
      for (let tileX = 0; tileX < SURVIVAL_WORLD_SIZE && (!grass || !water); tileX += 1) {
        const tile = { tileX, tileY };
        if (!grass && isTillableSurvivalTile(SURVIVAL_WORLD_SEED, tileX, tileY)) grass = tile;
        if (!water && survivalBiomeAt(SURVIVAL_WORLD_SEED, tileX, tileY) === 'water') water = tile;
      }
    }
    if (!grass || !water) throw new Error('missing farmland terrain fixtures');
    const playerX = grass.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const playerY = grass.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2
      + PLAYER_HITBOX_FOOT_OFFSET + PLAYER_HITBOX_TOP / 2;
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'hoe', grass.tileX, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('ok');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'axe', grass.tileX, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'axe'))).toBe('wrong_tool');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'hoe', grass.tileX, grass.tileY, null, true, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('tile_occupied');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'hoe', grass.tileX, grass.tileY, { watered: false }, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('already_tilled');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'watering_can', grass.tileX, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'watering_can'))).toBe('not_tilled');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'watering_can', grass.tileX, grass.tileY, { watered: false }, false, runtimeToolDefinition(contentRegistry, 'watering_can'))).toBe('ok');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'watering_can', grass.tileX, grass.tileY, { watered: true }, false, runtimeToolDefinition(contentRegistry, 'watering_can'))).toBe('already_watered');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'hoe', water.tileX, water.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('out_of_range');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX - 2 * TILE_SIZE_FIXED, playerY, 'hoe', grass.tileX, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('ok');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX - 2 * TILE_SIZE_FIXED - 1, playerY, 'hoe', grass.tileX, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('out_of_range');
    const waterX = water.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const waterY = water.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, waterX, waterY, 'hoe', water.tileX, water.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('not_grass');
    expect(farmToolUseResult(
      SURVIVAL_WORLD_SEED, waterX, waterY, 'hoe', water.tileX, water.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'), true,
    )).toBe('ok');
    expect(farmToolUseResult(SURVIVAL_WORLD_SEED, playerX, playerY, 'hoe', -1, grass.tileY, null, false, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('invalid_tile');
    expect(farmSoilRestoreResult(playerX, playerY, 'hoe', grass.tileX, grass.tileY, { watered: true }, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('ok');
    expect(farmSoilRestoreResult(playerX, playerY, 'watering_can', grass.tileX, grass.tileY, {}, runtimeToolDefinition(contentRegistry, 'watering_can'))).toBe('wrong_tool');
    expect(farmSoilRestoreResult(playerX, playerY, 'hoe', grass.tileX, grass.tileY, null, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('not_tilled');
    expect(farmSoilRestoreResult(playerX - 2 * TILE_SIZE_FIXED, playerY, 'hoe', grass.tileX, grass.tileY, {}, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('ok');
    expect(farmSoilRestoreResult(playerX - 2 * TILE_SIZE_FIXED - 1, playerY, 'hoe', grass.tileX, grass.tileY, {}, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('out_of_range');
    expect(farmSoilRestoreResult(playerX, playerY, 'hoe', -1, grass.tileY, {}, runtimeToolDefinition(contentRegistry, 'hoe'))).toBe('invalid_tile');
  });

  it('authorizes tile placement through shared reach, terrain, obstacles, and actor occupancy', () => {
    const width = 20;
    const blocked = cellFlags(Array.from({ length: width * width }, (_, index) => index === 10 * width + 12));
    const collision = {
      width,
      height: width,
      blocked,
      obstacles: [{
        left: 11 * TILE_SIZE_FIXED,
        top: 10 * TILE_SIZE_FIXED,
        right: 12 * TILE_SIZE_FIXED - 1,
        bottom: 11 * TILE_SIZE_FIXED - 1,
      }],
    };
    const x = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const y = 10 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(tilePlacementResult(x, y, 10, 10, collision, false)).toBe('ok');
    expect(tilePlacementResult(x, y, 10, 10, collision, true)).toBe('tile_blocked');
    expect(tilePlacementResult(x, y, 11, 10, collision, false)).toBe('tile_blocked');
    expect(tilePlacementResult(x, y, 12, 10, collision, false)).toBe('tile_blocked');
    expect(tilePlacementResult(x, y, 13, 10, collision, false)).toBe('ok');
    expect(tilePlacementResult(x, y, 14, 10, collision, false)).toBe('out_of_range');
    expect(tilePlacementResult(x, y, -1, 10, collision, false)).toBe('invalid_tile');
  });

  it('derives ground-item placement and pickup reach from authority state', () => {
    expect(itemDropPosition(10 * TILE_SIZE_FIXED, 10 * TILE_SIZE_FIXED, 'right')).toEqual({
      x: 10 * TILE_SIZE_FIXED + 12 * 16,
      y: 10 * TILE_SIZE_FIXED,
    });
    expect(itemDropPosition(10 * TILE_SIZE_FIXED, 10 * TILE_SIZE_FIXED, 'upLeft')).toEqual({
      x: 10 * TILE_SIZE_FIXED - 8 * 16,
      y: 10 * TILE_SIZE_FIXED - 8 * 16,
    });
    expect(itemWithinPickupReach(0, 0, 24 * 16, 0)).toBe(true);
    expect(itemWithinPickupReach(0, 0, 24 * 16 + 1, 0)).toBe(false);
  });
});
