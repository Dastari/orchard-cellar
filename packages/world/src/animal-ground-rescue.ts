import {
  HEARTH_ISLANDS,
  positionCollides,
  runtimeCreatureDefinition,
  runtimeNpcMount,
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_FIXED,
  type CollisionMap,
  type CollisionObstacle,
  type ContentRegistry,
  type Vec2Fixed,
} from '@orchard/sim';

/** Swimmers and fliers are allowed on water or over ground; land animals are not. */
export const SWIMMER_OR_AIR_SPECIES: ReadonlySet<string> = new Set([
  'duck', 'goose', 'swan', 'capybara', 'frog', 'butterfly', 'bee',
]);

export const WATER_BIOMES: ReadonlySet<string> = new Set([
  'water', 'freshwater', 'oasis_water',
]);

export const DEFAULT_ANIMAL_RESCUE_RADIUS_TILES = 24;

export type LandRegion = 'willowharbour' | 'cinderwake' | 'main';

export function isWaterBiome(biome: string | undefined): boolean {
  return biome !== undefined && WATER_BIOMES.has(biome);
}

export function landRegionAt(tileX: number, tileY: number): LandRegion {
  const w = HEARTH_ISLANDS.willowharbour;
  if (tileX >= w.minX && tileX <= w.maxX && tileY >= w.minY && tileY <= w.maxY) return 'willowharbour';
  const c = HEARTH_ISLANDS.cinderwake;
  if (tileX >= c.minX && tileX <= c.maxX && tileY >= c.minY && tileY <= c.maxY) return 'cinderwake';
  return 'main';
}

export interface RescueNpcCandidate {
  readonly id: bigint;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly homeX: number;
  readonly homeY: number;
  readonly rider: unknown;
}

/** True for wild land animals and unridden land mounts (horses, camels).
 * Boats, riders' mounts, swimmers/fliers, and villagers with a day plan are left alone. */
export function isLandAnimalNeedingDryGround(
  npc: Pick<RescueNpcCandidate, 'id' | 'kind' | 'rider'>,
  registry: ContentRegistry,
  wildlifeSpecies: string | undefined,
  excludedIds: ReadonlySet<bigint> = new Set(),
): boolean {
  if (npc.rider !== undefined || excludedIds.has(npc.id)) return false;
  const mount = runtimeNpcMount(registry, npc);
  if (mount !== null) return mount.adapter !== 'boat';
  if (wildlifeSpecies === undefined) return false;
  const creature = runtimeCreatureDefinition(registry, wildlifeSpecies);
  if (creature === null) return false;
  if (SWIMMER_OR_AIR_SPECIES.has(wildlifeSpecies)) return false;
  if (creature.locomotion === 'swim' || creature.locomotion === 'flutter') return false;
  return true;
}

const BUCKET_FIXED = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;

export type ObstacleBuckets = ReadonlyMap<string, readonly CollisionObstacle[]>;

/** Buckets map obstacles by chunk once per sweep so checking 300 animals stays O(1) per check. */
export function buildObstacleBuckets(obstacles: readonly CollisionObstacle[]): ObstacleBuckets {
  const buckets = new Map<string, CollisionObstacle[]>();
  for (const box of obstacles) {
    const minX = Math.floor(box.left / BUCKET_FIXED);
    const maxX = Math.floor(box.right / BUCKET_FIXED);
    const minY = Math.floor(box.top / BUCKET_FIXED);
    const maxY = Math.floor(box.bottom / BUCKET_FIXED);
    for (let cy = minY; cy <= maxY; cy += 1) {
      for (let cx = minX; cx <= maxX; cx += 1) {
        const key = `${cx}:${cy}`;
        let list = buckets.get(key);
        if (list === undefined) {
          list = [];
          buckets.set(key, list);
        }
        list.push(box);
      }
    }
  }
  return buckets;
}

export function localCollisionFor(
  base: CollisionMap,
  buckets: ObstacleBuckets,
  points: readonly Vec2Fixed[],
  radiusTiles: number,
): CollisionMap {
  if (buckets.size === 0) return { ...base, obstacles: [] };
  const margin = radiusTiles * TILE_SIZE_FIXED;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (p.x - margin < minX) minX = p.x - margin;
    if (p.x + margin > maxX) maxX = p.x + margin;
    if (p.y - margin < minY) minY = p.y - margin;
    if (p.y + margin > maxY) maxY = p.y + margin;
  }
  const cMinX = Math.floor(minX / BUCKET_FIXED);
  const cMaxX = Math.floor(maxX / BUCKET_FIXED);
  const cMinY = Math.floor(minY / BUCKET_FIXED);
  const cMaxY = Math.floor(maxY / BUCKET_FIXED);
  const seen = new Set<CollisionObstacle>();
  const obstacles: CollisionObstacle[] = [];
  for (let cy = cMinY; cy <= cMaxY; cy += 1) {
    for (let cx = cMinX; cx <= cMaxX; cx += 1) {
      const list = buckets.get(`${cx}:${cy}`);
      if (list === undefined) continue;
      for (const box of list) {
        if (!seen.has(box)) {
          seen.add(box);
          obstacles.push(box);
        }
      }
    }
  }
  return { ...base, obstacles };
}

function tileCenter(tileX: number, tileY: number): Vec2Fixed {
  return {
    x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
  };
}

function pointIsOpenDry(
  point: Vec2Fixed,
  ground: CollisionMap,
  biomeAt?: (tileX: number, tileY: number) => string | undefined,
): boolean {
  const tileX = Math.floor(point.x / TILE_SIZE_FIXED);
  const tileY = Math.floor(point.y / TILE_SIZE_FIXED);
  if (tileX < 0 || tileY < 0 || tileX >= ground.width || tileY >= ground.height) return false;
  if (isWaterBiome(biomeAt?.(tileX, tileY))) return false;
  return !positionCollides(point, ground);
}

const CARDINAL_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Finds the nearest open dry tile on the same land (never crossing open sea onto another island).
 * Ties break toward `preferred` so rescued animals and homes stay on the same riverbank. */
export function nearestOpenDryTile(
  from: Vec2Fixed,
  preferred: Vec2Fixed,
  ground: CollisionMap,
  biomeAt?: (tileX: number, tileY: number) => string | undefined,
  maxRadius = DEFAULT_ANIMAL_RESCUE_RADIUS_TILES,
): Vec2Fixed | null {
  const startX = Math.floor(from.x / TILE_SIZE_FIXED);
  const startY = Math.floor(from.y / TILE_SIZE_FIXED);
  const originRegion = landRegionAt(startX, startY);
  const startInOcean = biomeAt?.(startX, startY) === 'water';

  const queueX: number[] = [startX];
  const queueY: number[] = [startY];
  const queueD: number[] = [0];
  const visited = new Set<string>([`${startX},${startY}`]);
  let foundDepth = -1;
  const candidates: Array<{ readonly tileX: number; readonly tileY: number; readonly center: Vec2Fixed }> = [];

  for (let head = 0; head < queueX.length; head += 1) {
    const cx = queueX[head]!;
    const cy = queueY[head]!;
    const depth = queueD[head]!;
    if (foundDepth >= 0 && depth > foundDepth) break;

    if (depth > 0 && cx >= 0 && cy >= 0 && cx < ground.width && cy < ground.height) {
      const center = tileCenter(cx, cy);
      if (landRegionAt(cx, cy) === originRegion && pointIsOpenDry(center, ground, biomeAt)) {
        foundDepth = depth;
        candidates.push({ tileX: cx, tileY: cy, center });
        continue;
      }
    }
    if (depth >= maxRadius) continue;

    for (const [dx, dy] of CARDINAL_STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= ground.width || ny >= ground.height) continue;
      if (Math.abs(nx - startX) > maxRadius || Math.abs(ny - startY) > maxRadius) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      if (landRegionAt(nx, ny) !== originRegion) continue;
      // Never step across open sea onto a detached islet unless starting in open sea.
      if (!startInOcean && biomeAt?.(nx, ny) === 'water') continue;
      visited.add(key);
      queueX.push(nx);
      queueY.push(ny);
      queueD.push(depth + 1);
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      const distFromA = (a.center.x - from.x) ** 2 + (a.center.y - from.y) ** 2;
      const distFromB = (b.center.x - from.x) ** 2 + (b.center.y - from.y) ** 2;
      if (distFromA !== distFromB) return distFromA - distFromB;
      const distPrefA = (a.center.x - preferred.x) ** 2 + (a.center.y - preferred.y) ** 2;
      const distPrefB = (b.center.x - preferred.x) ** 2 + (b.center.y - preferred.y) ** 2;
      if (distPrefA !== distPrefB) return distPrefA - distPrefB;
      return a.tileY - b.tileY || a.tileX - b.tileX;
    });
    return candidates[0]!.center;
  }

  const prefTileX = Math.floor(preferred.x / TILE_SIZE_FIXED);
  const prefTileY = Math.floor(preferred.y / TILE_SIZE_FIXED);
  if (landRegionAt(prefTileX, prefTileY) === originRegion && pointIsOpenDry(preferred, ground, biomeAt)) {
    return preferred;
  }
  return null;
}

export interface AnimalGroundRescuePlan {
  readonly x: number;
  readonly y: number;
  readonly homeX: number;
  readonly homeY: number;
  readonly movedPosition: boolean;
  readonly movedHome: boolean;
}

/** Returns null immediately (O(1)) when both position and home are already open dry tiles. */
export function planAnimalGroundRescue(
  npc: Pick<RescueNpcCandidate, 'x' | 'y' | 'homeX' | 'homeY'>,
  ground: CollisionMap,
  biomeAt?: (tileX: number, tileY: number) => string | undefined,
  maxRadius = DEFAULT_ANIMAL_RESCUE_RADIUS_TILES,
): AnimalGroundRescuePlan | null {
  const pos: Vec2Fixed = { x: npc.x, y: npc.y };
  const home: Vec2Fixed = { x: npc.homeX, y: npc.homeY };
  const posOpen = pointIsOpenDry(pos, ground, biomeAt);
  const homeOpen = pointIsOpenDry(home, ground, biomeAt);
  if (posOpen && homeOpen) return null;

  if (!posOpen && homeOpen) {
    const nextPos = nearestOpenDryTile(pos, home, ground, biomeAt, maxRadius);
    if (nextPos === null) return null;
    return { x: nextPos.x, y: nextPos.y, homeX: npc.homeX, homeY: npc.homeY, movedPosition: true, movedHome: false };
  }

  if (posOpen && !homeOpen) {
    const nextHome = nearestOpenDryTile(home, pos, ground, biomeAt, maxRadius);
    if (nextHome === null) return null;
    return { x: npc.x, y: npc.y, homeX: nextHome.x, homeY: nextHome.y, movedPosition: false, movedHome: true };
  }

  const nextHome = nearestOpenDryTile(home, pos, ground, biomeAt, maxRadius);
  const sameTile = Math.floor(npc.x / TILE_SIZE_FIXED) === Math.floor(npc.homeX / TILE_SIZE_FIXED)
    && Math.floor(npc.y / TILE_SIZE_FIXED) === Math.floor(npc.homeY / TILE_SIZE_FIXED);
  const nextPos = sameTile && nextHome !== null
    ? nextHome
    : nearestOpenDryTile(pos, nextHome ?? home, ground, biomeAt, maxRadius) ?? nextHome;
  const resolvedHome = nextHome ?? nextPos;
  if (nextPos === null && resolvedHome === null) return null;
  return {
    x: nextPos?.x ?? npc.x,
    y: nextPos?.y ?? npc.y,
    homeX: resolvedHome?.x ?? npc.homeX,
    homeY: resolvedHome?.y ?? npc.homeY,
    movedPosition: nextPos !== null,
    movedHome: resolvedHome !== null,
  };
}
