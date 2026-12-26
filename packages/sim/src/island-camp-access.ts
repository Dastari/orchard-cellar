import type { ContentRegistry } from './content/registry.js';
import { runtimeObjectFootprintTiles } from './content/object-capabilities.js';
import type { FarmGround } from './farm-land-chunks.js';
import { farmLandRule } from './farm-land-rules.js';
import type { IslandTile } from './farm-land-plots.js';
import { CAMP_PIECES, campPieceId, type PitchRefusal } from './island-camp.js';
import { playerHitboxBounds } from './movement.js';
import { placedObjectObstacles, type PlacedObjectRow } from './object-bounds.js';
import { TILE_SIZE_FIXED as T, type Vec2Fixed } from './state.js';
import { boundsOverlap, tileTargetBounds } from './tile-targeting.js';
import { islandExitReach } from './way-out.js';

export function pitchPieces(centre: IslandTile) {
  return CAMP_PIECES.map(([kind, dx, dy], i) => ({
    id: campPieceId(0n, i), tileX: centre.tileX + dx, tileY: centre.tileY + dy,
    kind, definitionId: 'object:' + kind, open: false,
  }));
}

/** A click may come from any adjacent side. Use the whole bench, including its far end. */
export function besideLoan(registry: Pick<ContentRegistry, 'objects'>, row: PlacedObjectRow, actor: Vec2Fixed): boolean {
  const x = Math.floor(actor.x / T), y = Math.floor(actor.y / T);
  return runtimeObjectFootprintTiles(registry, row).some(tile =>
    Math.abs(tile.tileX - x) + Math.abs(tile.tileY - y) <= 1);
}

/** A shallow foot can leave part of its tile clear. Leave the entire working tile free
 * of people at placement, as well as any feet that extend over the line. */
export function pitchOnPlayer(registry: ContentRegistry, centre: IslandTile, actor: Vec2Fixed): boolean {
  const feet = playerHitboxBounds(actor), kit = pitchPieces(centre);
  return placedObjectObstacles(registry, kit).some((boxes, i) => boxes.length > 0 &&
    (boxes.some(box => boundsOverlap(box, feet)) || runtimeObjectFootprintTiles(registry, kit[i]!).some(tile =>
      boundsOverlap(tileTargetBounds(tile), feet) || (tile.tileX === Math.floor(actor.x / T) && tile.tileY === Math.floor(actor.y / T)))));
}

/** Keep both the neighbouring paths and a way to work at every piece. The outer ring
 * is four tiles past the pitch. A drop, water or another tent is never an exit. */
export function campAccess(registry: ContentRegistry, centre: IslandTile, ground: FarmGround,
  neighbours: readonly PlacedObjectRow[]): PitchRefusal | null {
  const { tileX, tileY } = centre, radius = 6, width = 2 * radius + 3;
  const originX = tileX - radius - 1, originY = tileY - radius - 1, level = ground.level(tileX, tileY);
  const blocked = new Uint8Array(width * width);
  for (let i = 0; i < blocked.length; i++) {
    const x = originX + i % width, y = originY + Math.floor(i / width);
    if (!farmLandRule(ground.kind(x, y))?.walk || ground.level(x, y) !== level
      || ground.fixed?.(x, y) || ground.tree(x, y) || ground.things?.(x, y).length) blocked[i] = 1;
  }
  const kit = pitchPieces(centre);
  const routes = islandExitReach({ originX, originY, width, height: width, blocked,
    obstacles: placedObjectObstacles(registry, neighbours).flat() }, {
    minX: tileX - radius, maxX: tileX + radius, minY: tileY - radius, maxY: tileY + radius,
  }, placedObjectObstacles(registry, kit).flat());
  const stand = (x: number, y: number) => routes.canLeave({ x: (x + .5) * T, y: (y + 1) * T - T / 8 });
  if (routes.trapped || !stand(tileX, tileY) || !stand(tileX + 1, tileY + 2)) return 'camp_exit';
  for (const row of kit) {
    if (row.kind === 'camp_tent' || row.kind === 'camp_bedroll') continue;
    if (!runtimeObjectFootprintTiles(registry, row).some(({ tileX: x, tileY: y }) =>
      stand(x - 1, y) || stand(x + 1, y) || stand(x, y - 1) || stand(x, y + 1))) return 'camp_exit';
  }
  return null;
}
