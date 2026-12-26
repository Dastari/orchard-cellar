import type { ContentRegistry } from './content/registry.js';
import { positionCollides } from './movement.js';
import { objectBounds } from './object-bounds.js';
import { joinedBoxes, roomPlanCollision, type RoomBox as Box, type RoomPlan } from './room-plan.js';
import type { SpaceSight } from './content/world-definition.js';
import { FIXED_UNITS_PER_PIXEL, type CollisionMap, type CollisionObstacle } from './state.js';

/** The floor plan of a space with everything that stands in it: where somebody can walk (wiki: Roadmap/Mage Tower). */
const TILE = 16;
/** Foot boxes of the things of a plan, in pixels of the space. `object-bounds.json` states them, as for everything else that stands. */
export function roomThingBoxes(registry: ContentRegistry, plan: RoomPlan): readonly Box[] {
  return (plan.things ?? []).flatMap(({ object, at: [x, y] }) => {
    const components = registry.objects.get(object)?.components, asset = components?.sprite?.asset;
    if (components?.collision?.blocksMovement !== true || asset === undefined) return [];
    // Older furniture states its base in its own row.
    const [half, depth] = components?.furniture ?? [], base: readonly Box[] = typeof half === 'number' && typeof depth === 'number' ? [[-half, -depth, half, 0]] : [];
    return (objectBounds(asset)?.feet ?? base).map(([left, top, right, bottom]): Box => [x + left, y + top, x + right, y + bottom]);
  });
}
/** Floor this narrow is closed, beside a thing and behind it: the feet of a player are 8 wide and 6 deep, and with less than four pixels
 * to spare they would only get caught. Wider floor stays open up to the foot of the thing, however much its height covers. */
export const ROOM_GAP = { beside: 12, behind: 10 } as const;
/** Fills the floor between each thing and the wall, fitting or thing next to it where they stand closer than that. */
export function roomGapBoxes(things: readonly Box[], solid: (x: number, y: number) => boolean): readonly Box[] {
  const boxes: Box[] = [];
  for (const [left, top, right, bottom] of things) for (const [side, sign] of [[0, -1], [0, 1], [1, -1], [1, 1]] as const) {
    const edge = side === 0 ? sign < 0 ? left - 1 : right : sign < 0 ? top - 1 : bottom, [from, to] = side === 0 ? [top, bottom] : [left, right];
    const gap = (at: number) => { for (let far = 0; far < (side === 0 ? ROOM_GAP.beside : ROOM_GAP.behind); far++) if (side === 0 ? solid(edge + far * sign, at) : solid(at, edge + far * sign)) return far; return 0; };
    for (let start = from; start < to;) {
      const deep = gap(start);
      let end = start + 1;
      while (end < to && gap(end) === deep) end++;
      const [low, high] = sign < 0 ? [edge + 1 - deep, edge + 1] : [edge, edge + deep];
      if (deep > 0) boxes.push(side === 0 ? [low, start, high, end] : [start, low, end, high]);
      start = end;
    }
  }
  return boxes;
}
/** What the things of a plan keep out of the way, with the gaps beside them where nobody fits. */
export function roomThingObstacles(registry: ContentRegistry, plan: RoomPlan, walls: CollisionMap): readonly CollisionObstacle[] {
  const U = FIXED_UNITS_PER_PIXEL, things = roomThingBoxes(registry, plan), inside = ([left, top, right, bottom]: Box, x: number, y: number) => x >= left && x < right && y >= top && y < bottom;
  const boxes = [...(walls.obstacles ?? []).map(({ left, top, right, bottom }): Box => [left / U, top / U, (right + 1) / U, (bottom + 1) / U]), ...things];
  const solid = (x: number, y: number) => walls.blocked[Math.floor(y / TILE) * walls.width + Math.floor(x / TILE)] !== 0 || boxes.some(box => inside(box, x, y));
  return joinedBoxes([...things, ...roomGapBoxes(things, solid)]).map(([left, top, right, bottom]) => ({ left: left * U, top: top * U, right: right * U - 1, bottom: bottom * U - 1 }));
}

const collisions = new WeakMap<RoomPlan, { readonly registry: ContentRegistry; readonly collision: CollisionMap }>();
export function roomPlanForSpace(registry: ContentRegistry, spaceId: number): { readonly plan: RoomPlan; readonly sizeTiles: number; readonly sight: SpaceSight } | null {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId && space.retired !== true && space.roomPlan !== undefined)
    return { plan: space.roomPlan, sizeTiles: space.sizeTiles, sight: space.sight ?? 'off' };
  return null;
}
export function roomPlanCollisionForSpace(registry: ContentRegistry, spaceId: number): CollisionMap | null {
  const found = roomPlanForSpace(registry, spaceId);
  if (found === null) return null;
  const known = collisions.get(found.plan);
  if (known?.registry === registry) return known.collision;
  const walls = roomPlanCollision(found.plan, found.sizeTiles), collision = { ...walls, obstacles: [...walls.obstacles ?? [], ...roomThingObstacles(registry, found.plan, walls)] };
  collisions.set(found.plan, { registry, collision });
  return collision;
}
/** A thing that rises at most this many pixels above its back edge is low: a counter, a table, a barrel. One looks over it. */
export const ROOM_LOW_HEIGHT = 34;
const seenOver = new WeakMap<RoomPlan, { readonly registry: ContentRegistry; readonly collision: CollisionMap }>();
/** What stops the eye of somebody in a room: the walls and every tall thing in it. What states no height counts as tall. */
export function roomSightCollision(registry: ContentRegistry, spaceId: number): CollisionMap | null {
  const found = roomPlanForSpace(registry, spaceId);
  if (found === null) return null;
  const known = seenOver.get(found.plan);
  if (known?.registry === registry) return known.collision;
  const tall = (found.plan.things ?? []).filter(({ object }) => {
    const asset = registry.objects.get(object)?.components?.sprite?.asset, height = asset === undefined ? undefined : objectBounds(asset)?.height;
    return height === undefined || (typeof height === 'number' ? height : Math.max(...height)) > ROOM_LOW_HEIGHT;
  });
  const walls = roomPlanCollision(found.plan, found.sizeTiles), U = FIXED_UNITS_PER_PIXEL, collision = { ...walls, obstacles: [...walls.obstacles ?? [],
    ...joinedBoxes(roomThingBoxes(registry, { ...found.plan, things: tall })).map(([left, top, right, bottom]) => ({ left: left * U, top: top * U, right: right * U - 1, bottom: bottom * U - 1 }))] };
  seenOver.set(found.plan, { registry, collision });
  return collision;
}
/** Someone saved where a wall now stands gets the doormat; anyone standing clear gets null. */
export function roomPlanRescueTile(registry: ContentRegistry, position: { readonly spaceId: number; readonly x: number; readonly y: number }): { readonly tileX: number; readonly tileY: number } | null {
  const collision = roomPlanCollisionForSpace(registry, position.spaceId);
  if (collision === null || !positionCollides(position, collision)) return null;
  const [tileX, tileY] = roomPlanForSpace(registry, position.spaceId)!.plan.arrival;
  return { tileX, tileY };
}
