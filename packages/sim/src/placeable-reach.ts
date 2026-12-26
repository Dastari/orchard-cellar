import { runtimeObjectFootprintTiles, runtimeObjectOccupiesTile, type ObjectContentReference } from './content/object-capabilities.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimePlaceableBlocksMovement } from './crafting.js';
import { TILE_SIZE_FIXED, type Direction } from './state.js';
import { facedTileTarget, tileTargetWithinFixedReach } from './tile-targeting.js';

export interface PlaceableReachRow extends ObjectContentReference {
  readonly open: boolean; readonly tileX: number; readonly tileY: number;
}
export interface PlaceableReachActor { readonly x: number; readonly y: number; readonly facing: Direction }

/** What an actor works at without pointing. That is what stands on the faced tile. An actor pressed against a solid
 * object from above stops with the feet inside the object's own tile, so the faced tile lies behind it: then the
 * solid object the actor leans on counts. A rug or another flat thing underfoot never does. */
export function placeableWorkedAt<Row extends PlaceableReachRow>(
  registry: Pick<ContentRegistry, 'objects'>, rows: Iterable<Row>, actor: PlaceableReachActor,
): Row | null {
  let leaning: Row | null = null;
  for (const row of rows) {
    const reach = placeableReach(registry, row, actor);
    if (reach === 'faced') return row;
    if (reach === 'leaning') leaning ??= row;
  }
  return leaning;
}

/** How an actor stands to one object, or null when it cannot be worked at from here. */
export function placeableReach(
  registry: Pick<ContentRegistry, 'objects'>, row: PlaceableReachRow, actor: PlaceableReachActor,
): 'faced' | 'leaning' | null {
  if (runtimeObjectOccupiesTile(registry, row, facedTileTarget(actor.x, actor.y, actor.facing))) return 'faced';
  const own = { tileX: Math.floor(actor.x / TILE_SIZE_FIXED), tileY: Math.floor(actor.y / TILE_SIZE_FIXED) };
  return runtimeObjectOccupiesTile(registry, row, own) && runtimePlaceableBlocksMovement(registry, row) ? 'leaning' : null;
}

/** Whether an object that says how far one may stand from it is near enough: any tile it stands on counts, so the right
 * end of a wide bench is as good as the left one. */
export function placeableWithinTiles(
  registry: Pick<ContentRegistry, 'objects'>, row: PlaceableReachRow, actor: Pick<PlaceableReachActor, 'x' | 'y'>, tiles: number,
): boolean {
  const ground = runtimeObjectFootprintTiles(registry, row);
  return (ground.length > 0 ? ground : [row]).some((tile) => tileTargetWithinFixedReach(actor.x, actor.y, tile, tiles * TILE_SIZE_FIXED));
}
