import { farmCaveScenery } from '@orchard/sim/cave-systems';
import { runtimeTraversalPolicy, staticTraversalChannels, terrainCellMedium, type MediumCollisionChannels } from '@orchard/sim';
import { cellFlagsWhere } from '@orchard/sim/cell-flags';
import {
  SURVIVAL_BIOMES,
  TOPSIDE_SPACE_ID,
  survivalBiomeBlocksTraversal,
  survivalDecorationObstacle,
  survivalFishermanDockWalkableAt,
  survivalResourceBlocksMovement,
  survivalResourceObstacle,
  runtimeResourceDefinition,
  runtimeResourceObstacle,
  placedObjectObstacles,
  standingObjectObstacles,
  CHEST_ASSET,
  hearthFurnitureShapeForPlaceable,
  hearthFurnitureObstacle,
  type CollisionMap,
  type CollisionObstacle,
  type ContentRegistry,
  type MovementMedium,
} from '@orchard/sim';
import { terrainFixedPlane, terrainMinimumElevation, type TerrainArray } from './terrain-sampling.js';
import { terrainIsWindow } from './terrain-index.js';

/**
 * The island generator's whole-map collision inputs (static world S6). Only a whole-map
 * topside terrain (the legacy generated island, never a chunk window) uses them, and the game
 * client never builds one any more: it collides with chunk windows. Tests and tools that still
 * build the generated island pass `islandCollisionGenerators` from `collision-island.ts`,
 * which is the only module here that imports the generator.
 */
export interface IslandCollisionGenerators {
  /** Generated decorations of the whole island (their collision footprints are obstacles). */
  decorations(seed: number, registry: ContentRegistry | undefined): readonly { readonly id: number; readonly kind: string; readonly tileX: number; readonly tileY: number }[];
  /** Traversal channels of the generated island document. */
  traversalChannels(seed: number, registry: ContentRegistry): MediumCollisionChannels;
  /** The generator's whole-map terrain-plane collision bytes. */
  planeBlocked(seed: number): Uint8Array;
}

export interface CollisionWorldResource {
  readonly id: bigint;
  readonly kind: string;
  readonly definitionId?: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly depleted: boolean;
}

export interface CollisionWorldChest {
  readonly tileX: number;
  readonly tileY: number;
  readonly carriedBy?: unknown;
}

export interface CollisionWorldPlaceable {
  readonly kind: string;
  readonly definitionId?: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly open: boolean;
  readonly lit?: boolean;
  readonly stateJson?: string;
  readonly carriedBy?: unknown;
}

const traversalChannelsCache = new WeakMap<TerrainArray, WeakMap<ContentRegistry, MediumCollisionChannels>>();
const cellarBoundaryCollisionCache = new WeakMap<TerrainArray, Uint8Array>();

/** Uncut cellar rock is height-owned terrain rather than an absolute blocker.
 * Only the finite 1024x1024 world edge belongs in the legacy flat channel.
 * The edge is the whole map's, in world tiles, so a window (non-zero origin)
 * marks only the map-edge cells it contains, never its own border. */
function cellarBoundaryCollision(terrain: TerrainArray): Uint8Array {
  let blocked = cellarBoundaryCollisionCache.get(terrain);
  if (blocked !== undefined) return blocked;
  const originX = terrain.originX ?? 0, originY = terrain.originY ?? 0;
  const worldWidth = terrain.worldWidth ?? terrain.width, worldHeight = terrain.worldHeight ?? terrain.height;
  blocked = cellFlagsWhere(terrain.width * terrain.height, (index) => {
    const tileX = originX + index % terrain.width;
    const tileY = originY + Math.floor(index / terrain.width);
    return tileX === 0 || tileY === 0 || tileX === worldWidth - 1 || tileY === worldHeight - 1;
  });
  cellarBoundaryCollisionCache.set(terrain, blocked);
  return blocked;
}

export type PreparedClientTerrainCollision = Omit<CollisionMap, 'obstacles'>;

/** One live row's collision box. Hearth furniture is tagged: the server appends
 * it after its live-map composition, outside the suppressed-key filter. */
export interface ClientLiveRowObstacle {
  readonly obstacle: CollisionObstacle;
  readonly furniture: boolean;
}

/** The ground boxes of live resource, chest and placeable rows, in the order
 * createClientCollisionMap has always listed them, plus each blocking resource's
 * box by id (resource targeting). A resource whose `resource-<id>` is in
 * `generatedSuppressions` is left out, as the server does. */
export function clientLiveRowObstacles(
  resources: Iterable<CollisionWorldResource>,
  chests: Iterable<CollisionWorldChest> = [],
  placeables: Iterable<CollisionWorldPlaceable> = [],
  generatedSuppressions: ReadonlySet<string> = new Set<string>(),
  contentRegistry?: ContentRegistry,
): { readonly entries: readonly ClientLiveRowObstacle[]; readonly resourceObstacles: ReadonlyMap<bigint, CollisionObstacle> } {
  const entries: ClientLiveRowObstacle[] = [];
  const resourceObstacles = new Map<bigint, CollisionObstacle>();
  for (const resource of resources) {
    if (generatedSuppressions.has(`resource-${resource.id}`)) continue;
    const authored = contentRegistry === undefined
      ? null
      : runtimeResourceDefinition(contentRegistry, resource);
    const blocksMovement = authored === null
      ? contentRegistry === undefined && survivalResourceBlocksMovement(resource.kind)
      : authored.collision.blocksMovement;
    if (!resource.depleted && blocksMovement) {
      const obstacle = contentRegistry === undefined
        ? survivalResourceObstacle(resource.kind, resource.tileX, resource.tileY)
        : runtimeResourceObstacle(contentRegistry, resource, resource.tileX, resource.tileY);
      if (obstacle === null) continue;
      entries.push({ obstacle, furniture: false });
      resourceObstacles.set(resource.id, obstacle);
    }
  }
  for (const chest of chests) {
    if (chest.carriedBy === undefined) for (const obstacle of standingObjectObstacles(CHEST_ASSET, chest.tileX, chest.tileY)) entries.push({ furniture: false, obstacle });
  }
  const standing: CollisionWorldPlaceable[] = [];
  for (const placeable of placeables) {
    if (placeable.carriedBy !== undefined) continue;
    const furniture = contentRegistry === undefined
      ? hearthFurnitureShapeForPlaceable(placeable)
      : hearthFurnitureShapeForPlaceable(contentRegistry, placeable);
    if (furniture !== null) {
      const obstacle = hearthFurnitureObstacle({ id: '', shape: furniture, tileX: placeable.tileX, tileY: placeable.tileY });
      if (obstacle !== null) entries.push({ obstacle, furniture: true });
      continue;
    }
    standing.push(placeable);
  }
  if (contentRegistry !== undefined) for (const obstacle of placedObjectObstacles(contentRegistry, standing).flat()) entries.push({ furniture: false, obstacle });
  return { entries, resourceObstacles };
}

/** Reuses explicitly prepared terrain when supplied; live obstacles are always rebuilt.
 * A chunk window (non-zero origin) never takes the generator paths: its static
 * obstacles and traversal channels come from chunk records (chunk-collision). */
export function createClientCollisionMap(
  terrain: TerrainArray,
  resources: Iterable<CollisionWorldResource>,
  chests: Iterable<CollisionWorldChest> = [],
  medium: MovementMedium = 'ground',
  placeables: Iterable<CollisionWorldPlaceable> = [],
  generatedSuppressions: ReadonlySet<string> = new Set<string>(),
  authoredDockWalkableTiles?: readonly { readonly tileX: number; readonly tileY: number }[],
  contentRegistry?: ContentRegistry,
  preparedTerrain?: PreparedClientTerrainCollision,
  island?: IslandCollisionGenerators,
): CollisionMap & { readonly resourceObstacles: ReadonlyMap<bigint, CollisionObstacle> } {
  const live = medium === 'ground'
    ? clientLiveRowObstacles(resources, chests, placeables, generatedSuppressions, contentRegistry)
    : { entries: [], resourceObstacles: new Map<bigint, CollisionObstacle>() };
  const obstacles = live.entries.map(({ obstacle }) => obstacle);
  const farm = terrain.delveGround?.farm;
  if (farm && medium === 'ground') obstacles.push(...farmCaveScenery(farm).obstacles);
  const resourceObstacles = live.resourceObstacles;
  const window = terrainIsWindow(terrain);
  if (terrain.spaceId === TOPSIDE_SPACE_ID && !window && island !== undefined) {
    // Isolated engine fixtures may omit all authored spaces. Live snapshots
    // always carry the active registry and must fail neutral on a missing
    // island palette instead of silently restoring bootstrap content.
    const decorationRegistry = contentRegistry !== undefined && contentRegistry.spaces.size > 0
      ? contentRegistry : undefined;
    for (const decoration of island.decorations(terrain.seed, decorationRegistry)) {
      if (generatedSuppressions.has(String(decoration.id))
        || generatedSuppressions.has(`decoration-${decoration.id}`)
        || generatedSuppressions.has(`decoration:${decoration.id}`)) continue;
      const obstacle = survivalDecorationObstacle(decoration, medium, contentRegistry);
      if (obstacle !== null) obstacles.push(obstacle);
    }
  }
  let traversalChannels = terrain.traversalChannels;
  if (traversalChannels === undefined && !window && contentRegistry !== undefined && runtimeTraversalPolicy(contentRegistry) !== null) {
    let cache = traversalChannelsCache.get(terrain);
    if (cache === undefined) { cache = new WeakMap(); traversalChannelsCache.set(terrain, cache); }
    traversalChannels = cache.get(contentRegistry);
    if (traversalChannels === undefined) {
      if (terrain.spaceId === TOPSIDE_SPACE_ID) {
        traversalChannels = island?.traversalChannels(terrain.seed, contentRegistry);
      } else {
        const ground = prepareClientTerrainCollision(terrain, 'ground', authoredDockWalkableTiles);
        const hazards = new Set(Array.from(terrain.rogueHazards ?? [], (value, index) => value ? index : -1).filter(index => index >= 0));
        traversalChannels = staticTraversalChannels(ground, index => hazards.has(index) ? 'lava'
          : terrainCellMedium({ biome: SURVIVAL_BIOMES[terrain.biomes[index]!] ?? 'water' }), hazards);
      }
      if (traversalChannels !== undefined) cache.set(contentRegistry, traversalChannels);
    }
  }
  return {
    ...(preparedTerrain ?? prepareClientTerrainCollision(terrain, medium, authoredDockWalkableTiles, island)),
    ...(traversalChannels === undefined ? {} : { traversalChannels }),
    obstacles,
    resourceObstacles,
  };
}

/** A caller may retain this projection only while its terrain and dock inputs
 * are unchanged. Generic/editor callers receive a fresh projection by default. */
export function prepareClientTerrainCollision(
  terrain: TerrainArray,
  medium: MovementMedium = 'ground',
  authoredDockWalkableTiles?: readonly { readonly tileX: number; readonly tileY: number }[],
  island?: IslandCollisionGenerators,
): PreparedClientTerrainCollision {
  const fixedTerrainPlane = terrainFixedPlane(terrain);
  const terrainBlocked = medium === 'ground'
    ? fixedTerrainPlane !== undefined
      ? cellarBoundaryCollision(terrain)
      : terrain.blocked
    : cellFlagsWhere(terrain.biomes.length, (index) => (
      survivalBiomeBlocksTraversal(SURVIVAL_BIOMES[terrain.biomes[index]!] ?? 'water', medium)
    ));
  let blocked = terrainBlocked;
  const window = terrainIsWindow(terrain);
  // Docks somebody drew count wherever the drawn ground is; the island also has one of its own.
  if (medium === 'ground' && (terrain.spaceId === TOPSIDE_SPACE_ID || authoredDockWalkableTiles !== undefined)) {
    let authoredDockCorrection: Uint8Array | null = null;
    const configuredDockTiles = authoredDockWalkableTiles === undefined ? null
      : new Set(authoredDockWalkableTiles.map((tile) => `${tile.tileX}:${tile.tileY}`));
    // Dock tiles are world tiles: a window's cell index is offset by its origin.
    const originX = terrain.originX ?? 0, originY = terrain.originY ?? 0;
    for (let index = 0; index < terrainBlocked.length; index += 1) {
      if (!terrainBlocked[index]) continue;
      const tileX = originX + index % terrain.width, tileY = originY + Math.floor(index / terrain.width);
      if (!(configuredDockTiles?.has(`${tileX}:${tileY}`) ?? survivalFishermanDockWalkableAt(tileX, tileY))) continue;
      authoredDockCorrection ??= terrainBlocked.slice();
      authoredDockCorrection[index] = 0;
    }
    blocked = authoredDockCorrection ?? terrainBlocked;
  }
  // The generator's whole-map plane bytes never describe a window.
  const topsidePlaneBlocked = medium !== 'ground' || terrain.spaceId !== TOPSIDE_SPACE_ID ? undefined
    : terrain.terrainPlaneBlocked ?? (window ? undefined : island?.planeBlocked(terrain.seed));
  return {
    width: terrain.width,
    height: terrain.height,
    ...(window ? { originX: terrain.originX ?? 0, originY: terrain.originY ?? 0 } : {}),
    ...(terrain.traversalChannels === undefined ? {} : { traversalChannels: terrain.traversalChannels }),
    blocked,
    ...(medium === 'ground' ? { elevations: terrain.elevations } : {}),
    ...(medium === 'ground' && fixedTerrainPlane !== undefined
      ? { fixedTerrainPlane }
      : {}),
    ...(medium === 'ground'
      ? terrain.spaceId === TOPSIDE_SPACE_ID && topsidePlaneBlocked !== undefined
        ? { terrainPlaneBlocked: topsidePlaneBlocked }
        : terrain.terrainPlaneBlocked === undefined
          ? {}
          : { terrainPlaneBlocked: terrain.terrainPlaneBlocked }
      : {}),
    ...(medium === 'ground' && terrain.terrainTransitions !== undefined
      ? { terrainTransitions: terrain.terrainTransitions }
      : {}),
    ...(medium === 'ground' ? { terrainMinimumElevation: terrainMinimumElevation(terrain) } : {}),
    ...(medium === 'ground' ? { horseJumpableTerrain: terrain.horseJumpableTerrain } : {}),
  };
}
