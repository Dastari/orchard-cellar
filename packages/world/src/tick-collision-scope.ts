import {
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_FIXED,
  WILDLIFE_ACTIVE_RADIUS_CHUNKS,
  type CollisionMap,
  type CollisionObstacle,
} from '@orchard/sim';

export interface CollisionChunkPosition {
  readonly chunkX: number;
  readonly chunkY: number;
}

export const TICK_COLLISION_SCOPE_RADIUS_CHUNKS = WILDLIFE_ACTIVE_RADIUS_CHUNKS + 1;

export function tickCollisionChunkScope(
  players: readonly CollisionChunkPosition[],
  projectiles: readonly CollisionChunkPosition[],
): ReadonlyMap<string, readonly [chunkX: number, chunkY: number]> {
  const chunks = new Map<string, readonly [number, number]>();
  const include = (chunkX: number, chunkY: number, radius: number) => {
    for (let y = chunkY - radius; y <= chunkY + radius; y += 1) {
      for (let x = chunkX - radius; x <= chunkX + radius; x += 1) {
        chunks.set(`${x}:${y}`, [x, y]);
      }
    }
  };
  for (const player of players) {
    include(player.chunkX, player.chunkY, TICK_COLLISION_SCOPE_RADIUS_CHUNKS);
  }
  // A projectile advances at less than one tile per authority tick. One
  // neighbouring chunk on each side covers its swept segment and targets.
  for (const projectile of projectiles) include(projectile.chunkX, projectile.chunkY, 1);
  return chunks;
}

const CHUNK_SIZE_FIXED = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;

export function collisionObstacleTouchesChunkScope(
  obstacle: CollisionObstacle,
  chunkScope: ReadonlySet<string>,
): boolean {
  const left = Math.floor(obstacle.left / CHUNK_SIZE_FIXED);
  const right = Math.floor(obstacle.right / CHUNK_SIZE_FIXED);
  const top = Math.floor(obstacle.top / CHUNK_SIZE_FIXED);
  const bottom = Math.floor(obstacle.bottom / CHUNK_SIZE_FIXED);
  if (left === right && top === bottom) return chunkScope.has(`${left}:${top}`);
  for (let chunkY = top; chunkY <= bottom; chunkY += 1) {
    for (let chunkX = left; chunkX <= right; chunkX += 1) {
      if (chunkScope.has(`${chunkX}:${chunkY}`)) return true;
    }
  }
  return false;
}

export function collisionWithinChunkScope(
  collision: CollisionMap,
  chunkScope: ReadonlySet<string> | undefined,
): CollisionMap {
  if (chunkScope === undefined) return collision;
  const source = collision.obstacles;
  if (source === undefined || source.length === 0) return { ...collision, obstacles: [] };
  const obstacles: CollisionObstacle[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const obstacle = source[i]!;
    if (collisionObstacleTouchesChunkScope(obstacle, chunkScope)) obstacles.push(obstacle);
  }
  return { ...collision, obstacles };
}
