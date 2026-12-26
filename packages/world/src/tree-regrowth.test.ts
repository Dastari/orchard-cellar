import { describe, expect, it } from 'vitest';
import {
  SURVIVAL_CHUNK_TILES,
  TOPSIDE_SPACE_ID,
  TREE_GROWTH_STAGE_BIG,
  TREE_GROWTH_STAGE_MEDIUM,
  TREE_GROWTH_STAGE_SMALL,
  TREE_REGROWTH_MEDIUM_PROGRESS,
  TREE_REGROWTH_SMALL_PROGRESS,
  TREE_REGROWTH_SWEEP_TICKS,
  bootstrapContentRegistry,
  runtimeObjectFootprintTiles,
} from '@orchard/sim';
import {
  stepTreeRegrowthResource,
  type TreeRegrowthChestRow,
  type TreeRegrowthDb,
  type TreeRegrowthHiveRow,
  type TreeRegrowthPlaceableRow,
  type TreeRegrowthResourceRow,
} from './tree-regrowth.js';

const registry = bootstrapContentRegistry();

function createFixture(options: {
  readonly spaceId?: number;
  readonly tileX?: number;
  readonly tileY?: number;
  readonly depleted?: boolean;
  readonly growthStage?: number;
  readonly regrowthProgress?: number;
  readonly health?: number;
  readonly soils?: readonly string[];
  readonly crops?: readonly string[];
  readonly chests?: readonly TreeRegrowthChestRow[];
  readonly hives?: readonly TreeRegrowthHiveRow[];
  readonly placeables?: readonly TreeRegrowthPlaceableRow[];
  readonly playerOnTile?: boolean;
  readonly industrialOnTile?: boolean;
  readonly farmStairOnTile?: boolean;
} = {}) {
  const spaceId = options.spaceId ?? TOPSIDE_SPACE_ID;
  const tileX = options.tileX ?? 32;
  const tileY = options.tileY ?? 32;
  let resource: TreeRegrowthResourceRow = {
    id: 100n,
    spaceId,
    tileX,
    tileY,
    growthStage: options.growthStage ?? TREE_GROWTH_STAGE_BIG,
    regrowthProgress: options.regrowthProgress ?? TREE_REGROWTH_SMALL_PROGRESS - 1,
    health: options.health ?? 0,
    depleted: options.depleted ?? true,
  };
  const soils = new Set(options.soils ?? []);
  const crops = new Set(options.crops ?? []);
  const chests = [...(options.chests ?? [])];
  const hives = [...(options.hives ?? [])];
  const placeables = [...(options.placeables ?? [])];
  const switches = {
    playerOnTile: options.playerOnTile ?? false,
    industrialOnTile: options.industrialOnTile ?? false,
    farmStairOnTile: options.farmStairOnTile ?? false,
  };
  const chunkMatches = (row: { readonly tileX: number; readonly tileY: number }, [s, cx, cy]: [number, number, number]) =>
    s === spaceId
    && Math.floor(row.tileX / SURVIVAL_CHUNK_TILES) === cx
    && Math.floor(row.tileY / SURVIVAL_CHUNK_TILES) === cy;
  let updates = 0;
  const db: TreeRegrowthDb = {
    world_resource: {
      id: {
        update(next) {
          resource = next;
          updates += 1;
        },
      },
    },
    world_soil: { id: { find: (id) => (soils.has(id) ? { id } : null) } },
    world_crop: { id: { find: (id) => (crops.has(id) ? { id } : null) } },
    world_chest: { by_chunk: { filter: (key) => chests.filter((row) => chunkMatches(row, key)) } },
    world_hive: { by_chunk: { filter: (key) => hives.filter((row) => chunkMatches(row, key)) } },
    world_placeable: { by_chunk: { filter: (key) => placeables.filter((row) => chunkMatches(row, key)) } },
  };
  const sweep = (step = 1) => stepTreeRegrowthResource(
    db,
    resource,
    BigInt(step * TREE_REGROWTH_SWEEP_TICKS),
    false,
    {
      registry,
      tileOverlapsAnyPlayer: (s, x, y) => switches.playerOnTile && s === spaceId && x === tileX && y === tileY,
      industrialTileOccupied: (s, x, y) => switches.industrialOnTile && s === spaceId && x === tileX && y === tileY,
      farmStairTileOccupied: (s, x, y) => switches.farmStairOnTile && s === spaceId && x === tileX && y === tileY,
    },
  );
  return {
    get resource() { return resource; },
    get updates() { return updates; },
    soils,
    crops,
    chests,
    hives,
    placeables,
    switches,
    sweep,
  };
}

describe('tree regrowth tile occupancy (BUG-168)', () => {
  it('waits while a chest sits on the stump and sprouts once the chest is removed', () => {
    const f = createFixture({ chests: [{ tileX: 32, tileY: 32, carriedBy: undefined }] });
    expect(f.sweep(1)).toBe(false);
    expect(f.resource).toMatchObject({ depleted: true, regrowthProgress: TREE_REGROWTH_SMALL_PROGRESS - 1, health: 0 });
    expect(f.updates).toBe(0);

    f.chests.length = 0;
    expect(f.sweep(2)).toBe(true);
    expect(f.resource).toMatchObject({
      depleted: false,
      growthStage: TREE_GROWTH_STAGE_SMALL,
      regrowthProgress: TREE_REGROWTH_SMALL_PROGRESS,
      health: 1,
    });
  });

  it('waits while a field (tilled soil or crop) occupies the stump on topside or a farm', () => {
    const topside = createFixture({ soils: ['32:32'] });
    expect(topside.sweep(1)).toBe(false);
    expect(topside.resource.depleted).toBe(true);
    topside.soils.clear();
    expect(topside.sweep(2)).toBe(true);
    expect(topside.resource.depleted).toBe(false);

    const farm = createFixture({ spaceId: 40_001, tileX: 12, tileY: 14, crops: ['40001:12:14'] });
    expect(farm.sweep(1)).toBe(false);
    expect(farm.resource.depleted).toBe(true);
    farm.crops.clear();
    expect(farm.sweep(2)).toBe(true);
    expect(farm.resource.depleted).toBe(false);
  });

  it('waits for furniture, multi-tile placeables crossing chunk boundaries, hives, stairs, industry, and players', () => {
    const multiTile = [...registry.objects.values()].find((entry) => (
      runtimeObjectFootprintTiles(registry, { definitionId: entry.id, kind: entry.id, tileX: 0, tileY: 0 }, 'placement').length > 1
    ));
    expect(multiTile).toBeDefined();
    const cells = runtimeObjectFootprintTiles(registry, {
      definitionId: multiTile!.id,
      kind: multiTile!.id,
      tileX: 0,
      tileY: 0,
    }, 'placement');
    const offset = cells.find((cell) => cell.tileX !== 0 || cell.tileY !== 0)!;
    // Place the object's origin in the neighbouring chunk so its footprint crosses onto the stump tile.
    const stumpX = SURVIVAL_CHUNK_TILES;
    const stumpY = SURVIVAL_CHUNK_TILES;
    const fMulti = createFixture({
      tileX: stumpX,
      tileY: stumpY,
      placeables: [{
        definitionId: multiTile!.id,
        kind: multiTile!.id,
        tileX: stumpX - offset.tileX,
        tileY: stumpY - offset.tileY,
        carriedBy: undefined,
      }],
    });
    expect(fMulti.sweep(1)).toBe(false);
    expect(fMulti.resource.depleted).toBe(true);

    const fPlayer = createFixture({ playerOnTile: true });
    expect(fPlayer.sweep(1)).toBe(false);
    fPlayer.switches.playerOnTile = false;
    expect(fPlayer.sweep(2)).toBe(true);
    expect(fPlayer.resource.depleted).toBe(false);

    const fHive = createFixture({ hives: [{ tileX: 32, tileY: 32 }] });
    expect(fHive.sweep(1)).toBe(false);

    const fIndustry = createFixture({ industrialOnTile: true });
    expect(fIndustry.sweep(1)).toBe(false);

    const fStair = createFixture({ farmStairOnTile: true });
    expect(fStair.sweep(1)).toBe(false);
  });

  it('ignores carried chests/furniture and still grows already-living trees', () => {
    const carried = createFixture({
      chests: [{ tileX: 32, tileY: 32, carriedBy: 'player-1' }],
      placeables: [{ kind: 'bench', tileX: 32, tileY: 32, carriedBy: 'player-1' }],
    });
    expect(carried.sweep(1)).toBe(true);
    expect(carried.resource.depleted).toBe(false);

    const living = createFixture({
      depleted: false,
      growthStage: TREE_GROWTH_STAGE_SMALL,
      regrowthProgress: TREE_REGROWTH_MEDIUM_PROGRESS - 1,
      health: 1,
      playerOnTile: true,
    });
    expect(living.sweep(1)).toBe(true);
    expect(living.resource).toMatchObject({
      depleted: false,
      growthStage: TREE_GROWTH_STAGE_MEDIUM,
      regrowthProgress: TREE_REGROWTH_MEDIUM_PROGRESS,
      health: 2,
    });
  });
});
