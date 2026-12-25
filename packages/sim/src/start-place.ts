import type { ContentRegistry } from './content/registry.js';
import { placeAreas, placeContains, type PlaceArea } from './content/place-definition.js';
import { positionCollides } from './movement.js';
import { activeNewPlayerLoadout } from './new-player-loadout.js';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from './state.js';

type Open = (tileX: number, tileY: number) => boolean;
/** The place where a new character steps into the world: the `start` of the new-player loadout. Null when the content names none. */
export function newPlayerStart(registry: Pick<ContentRegistry, 'loadouts' | 'places' | 'spaces'>): PlaceArea | null {
  const start = activeNewPlayerLoadout(registry)?.start;
  return start === undefined ? null : placeAreas(registry)(start) ?? null;
}
/** Side of a square of ground whose things are looked at together, and how far beyond it a body on its rim may reach. */
const SQUARE = 16 * TILE_SIZE_FIXED, BEYOND = 2 * TILE_SIZE_FIXED;
/**
 * Whether somebody can stand in the middle of a tile. For questions about many tiles of a large land that does not change
 * meanwhile: each tile is worked out once, and only against the things near it and not against all of the land.
 */
export function standingRoom(ground: CollisionMap): Open {
  const near = new Map<string, CollisionObstacle[]>(), squares = new Map<string, CollisionMap>(), known = new Map<string, boolean>();
  for (const thing of ground.obstacles ?? []) {
    for (let y = Math.floor((thing.top - BEYOND) / SQUARE); y <= Math.floor((thing.bottom + BEYOND) / SQUARE); y += 1) {
      for (let x = Math.floor((thing.left - BEYOND) / SQUARE); x <= Math.floor((thing.right + BEYOND) / SQUARE); x += 1) {
        const key = `${x},${y}`, things = near.get(key);
        if (things === undefined) near.set(key, [thing]); else things.push(thing);
      }
    }
  }
  return (tileX, tileY) => {
    const tile = `${tileX},${tileY}`, before = known.get(tile);
    if (before !== undefined) return before;
    const position = { x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED };
    const key = `${Math.floor(position.x / SQUARE)},${Math.floor(position.y / SQUARE)}`;
    let square = squares.get(key);
    if (square === undefined) { square = { ...ground, obstacles: near.get(key) ?? [] }; squares.set(key, square); }
    const open = !positionCollides(position, square);
    known.set(tile, open);
    return open;
  };
}
/**
 * A tile of the place that is open and leads away from it. Characters share the ground of the place in turn, `turn` counts
 * them, so it never fills up. Null when nothing there is open: then the old search takes over.
 */
export function startTileIn(place: PlaceArea, open: Open, turn: number, taken: ReadonlySet<string> = new Set()): { readonly tileX: number; readonly tileY: number } | null {
  const middleX = Math.floor(place.x / TILE_SIZE_FIXED), middleY = Math.floor(place.y / TILE_SIZE_FIXED), reach = Math.ceil(place.radiusFixed / TILE_SIZE_FIXED);
  const tiles: { readonly tileX: number; readonly tileY: number }[] = [];
  for (let tileY = middleY - reach; tileY <= middleY + reach; tileY += 1) for (let tileX = middleX - reach; tileX <= middleX + reach; tileX += 1) {
    if (taken.has(`${tileX},${tileY}`) || !placeContains(place, { spaceId: place.spaceId, x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED })) continue;
    if (open(tileX, tileY)) tiles.push({ tileX, tileY });
  }
  return tiles[turn % Math.max(1, tiles.length)] ?? null;
}
