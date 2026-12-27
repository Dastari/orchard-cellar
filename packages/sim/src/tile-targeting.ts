import { bootstrapDefinitionsOfKind } from './content/bootstrap-pack-loader.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Direction } from './state.js';
import type { RuntimeToolDefinition } from './content/runtime.js';
import { deckAt } from './deck.js';
import { collisionCellIndex, playerInteractionOrigin } from './movement.js';

export interface TileTarget {
  readonly tileX: number;
  readonly tileY: number;
}

export interface FixedBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Shared reach for mouse-targeted tools and placeable world objects. */
export const TILE_INTERACTION_REACH_TILES = 3;
export const TILE_INTERACTION_REACH_FIXED = TILE_INTERACTION_REACH_TILES * TILE_SIZE_FIXED;
/** A camp and a farm cover five by five tiles, so their middle may lie further away than anything a hand does. */
export const SITE_REACH_FIXED = 8 * TILE_SIZE_FIXED;
/** Chests open and accept axe strikes radially within two tiles. Physical
 * hands-pickup remains a separate faced-tile action. */
export const CHEST_INTERACTION_REACH_TILES = 2;
export const CHEST_INTERACTION_REACH_FIXED = CHEST_INTERACTION_REACH_TILES * TILE_SIZE_FIXED;
/** How near a door of the Delve opens. The game offers "Enter" and the world lets through by this one number: with two
 * numbers a player reads the offer, presses and nothing happens. */
export const ROGUE_DOOR_REACH_FIXED = 2.5 * TILE_SIZE_FIXED;
/** Fires are communal crafting stations and need a little more room than
 * storage interactions so their light, cooking, and dismantle actions agree. */
export const CAMPFIRE_INTERACTION_REACH_TILES = 3;
export const CAMPFIRE_INTERACTION_REACH_FIXED = CAMPFIRE_INTERACTION_REACH_TILES * TILE_SIZE_FIXED;
/** Ground items can be collected from any direction inside this radial reach. */
export const ITEM_PICKUP_REACH_FIXED = 24 * FIXED_UNITS_PER_PIXEL;
/** Base contact-tool radius. Skill-tree progression will expand this through
 * a range modifier; keep the unskilled axe/pickaxe/sword/hammer area small. */
export const RESOURCE_TOOL_REACH_TILES = 1;
export const AXE_SWING_REACH_TILES = RESOURCE_TOOL_REACH_TILES;
/** Fishing is a pointer-targeted tile tool, so its initial range deliberately
 * matches the hoe and watering can. Skill progression can split these later. */
export const FISHING_ROD_REACH_TILES = TILE_INTERACTION_REACH_TILES;
export const FORWARD_SWING_OFFSET_TILES = 1;

function bootstrapToolDefinition(itemKind: string): RuntimeToolDefinition | null {
  const item = bootstrapDefinitionsOfKind('item').find(({ id }) => id === `item:${itemKind}`);
  return item?.tool === undefined ? null : {
    ...item.tool,
    ...(item.equip?.avatarAction === undefined ? {} : { avatarAction: item.equip.avatarAction }),
  };
}

export function toolUsesForwardSwing(definition: RuntimeToolDefinition | null): boolean {
  if (definition === null) return false;
  return definition.specialization === 'woodcutting' || definition.specialization === 'mining'
    || (definition.specialization !== 'farming'
      && definition.avatarAction?.startsWith('swing_') === true);
}

export function isForwardSwingToolKind(itemKind: string): boolean {
  return toolUsesForwardSwing(bootstrapToolDefinition(itemKind));
}

export function resourceToolForwardOffsetFixed(
  itemKindOrDefinition: string | RuntimeToolDefinition | null,
): number {
  const definition = typeof itemKindOrDefinition === 'string'
    ? bootstrapToolDefinition(itemKindOrDefinition)
    : itemKindOrDefinition;
  return toolUsesForwardSwing(definition) ? FORWARD_SWING_OFFSET_TILES * TILE_SIZE_FIXED : 0;
}

/** Radius of the contact area after any forward swing offset is applied. */
export function resourceToolReachFixed(
  itemKindOrDefinition: string | RuntimeToolDefinition | null,
): number {
  const definition = typeof itemKindOrDefinition === 'string'
    ? bootstrapToolDefinition(itemKindOrDefinition)
    : itemKindOrDefinition;
  return (definition?.reachTiles ?? RESOURCE_TOOL_REACH_TILES) * TILE_SIZE_FIXED;
}

/** Authority and prediction share the same contact area: a one-tile circle
 * centred one tile ahead of the actor. The forward half-plane check prevents
 * a crafted target id from turning a sword swing into an attack behind the
 * player. Callers supply the target's physical interaction point. */
export function forwardSwingTargetInReach(
  playerX: number,
  playerY: number,
  facing: Direction,
  targetX: number,
  targetY: number,
  itemKindOrDefinition: string | RuntimeToolDefinition | null,
): boolean {
  const [facingX, facingY] = FACING_VECTOR[facing];
  const [unitX, unitY] = directionUnitVector(facing);
  const dx = targetX - playerX;
  const dy = targetY - playerY;
  if (dx * facingX + dy * facingY <= 0) return false;
  const areaDx = dx - unitX * resourceToolForwardOffsetFixed(itemKindOrDefinition);
  const areaDy = dy - unitY * resourceToolForwardOffsetFixed(itemKindOrDefinition);
  const reach = resourceToolReachFixed(itemKindOrDefinition);
  return areaDx * areaDx + areaDy * areaDy <= reach * reach;
}

const FACING_VECTOR: Record<Direction, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  upLeft: [-1, -1],
  upRight: [1, -1],
  downLeft: [-1, 1],
  downRight: [1, 1],
};

export function directionUnitVector(direction: Direction): readonly [number, number] {
  const [x, y] = FACING_VECTOR[direction];
  const length = Math.hypot(x, y);
  return [x / length, y / length];
}

/** Keyboard targeting remains the adjacent tile in the avatar's facing. */
export function facedTileTarget(playerX: number, playerY: number, facing: Direction): TileTarget {
  const [offsetX, offsetY] = FACING_VECTOR[facing];
  return {
    tileX: Math.floor(playerX / TILE_SIZE_FIXED) + offsetX,
    tileY: Math.floor(playerY / TILE_SIZE_FIXED) + offsetY,
  };
}

/** Reach is measured from the player's authority anchor to the tile centre. */
export function tileTargetInReach(playerX: number, playerY: number, tile: TileTarget): boolean {
  return tileTargetWithinFixedReach(playerX, playerY, tile, TILE_INTERACTION_REACH_FIXED);
}

export function tileTargetWithinFixedReach(
  playerX: number,
  playerY: number,
  tile: TileTarget,
  reachFixed: number,
): boolean {
  const targetX = tile.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
  const targetY = tile.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
  const dx = targetX - playerX;
  const dy = targetY - playerY;
  return dx * dx + dy * dy <= reachFixed * reachFixed;
}

/** Farm tools work around the physical player body, whose visible feet sit
 * above the durable sprite anchor. Other tile tools retain their own anchor. */
export function tileToolInteractionOrigin(
  definition: RuntimeToolDefinition,
  position: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  return definition.specialization === 'farming' ? playerInteractionOrigin(position) : position;
}

/** Exact authored tile-tool reach, shared by lifecycle authority and client
 * input/reticles. Range never comes from the broad placement picking ceiling. */
export function tileToolTargetInReach(
  definition: RuntimeToolDefinition,
  position: { readonly x: number; readonly y: number },
  tile: TileTarget,
): boolean {
  const origin = tileToolInteractionOrigin(definition, position);
  return tileTargetWithinFixedReach(origin.x, origin.y, tile, resourceToolReachFixed(definition));
}

/** Selects the nearest tile-centred row inside a circular reach. Stable row id
 * breaks exact distance ties, making client prompts and authority deterministic. */
export function nearestTileTarget<T extends TileTarget & { readonly id: bigint }>(
  playerX: number,
  playerY: number,
  targets: Iterable<T>,
  reachFixed: number,
): T | null {
  let nearest: T | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    const targetX = target.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const targetY = target.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    const dx = targetX - playerX;
    const dy = targetY - playerY;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared > reachFixed * reachFixed) continue;
    if (distanceSquared < nearestDistanceSquared
      || (distanceSquared === nearestDistanceSquared && target.id < (nearest?.id ?? target.id + 1n))) {
      nearest = target;
      nearestDistanceSquared = distanceSquared;
    }
  }
  return nearest;
}

/** Converts a fixed-point world position into an in-bounds, reachable tile. */
export function tileTargetAtFixedPoint(
  playerX: number,
  playerY: number,
  worldX: number,
  worldY: number,
  worldSize: number,
  reachFixed = TILE_INTERACTION_REACH_FIXED,
): TileTarget | null {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) return null;
  const tile = {
    tileX: Math.floor(worldX / TILE_SIZE_FIXED),
    tileY: Math.floor(worldY / TILE_SIZE_FIXED),
  };
  if (tile.tileX < 0 || tile.tileY < 0 || tile.tileX >= worldSize || tile.tileY >= worldSize) return null;
  return tileTargetWithinFixedReach(playerX, playerY, tile, reachFixed) ? tile : null;
}

export function tileTargetBounds(tile: TileTarget): FixedBounds {
  return {
    left: tile.tileX * TILE_SIZE_FIXED,
    top: tile.tileY * TILE_SIZE_FIXED,
    right: (tile.tileX + 1) * TILE_SIZE_FIXED - 1,
    bottom: (tile.tileY + 1) * TILE_SIZE_FIXED - 1,
  };
}

export function boundsOverlap(left: FixedBounds, right: FixedBounds): boolean {
  return left.left <= right.right && left.right >= right.left
    && left.top <= right.bottom && left.bottom >= right.top;
}

/** Placement validity uses the same terrain and obstacle representation as
 * movement, so the reticle and authority do not invent a second collision map. */
export function tileTargetIsBlocked(
  map: CollisionMap,
  tile: TileTarget,
  occupiedBounds: Iterable<FixedBounds> = [],
): boolean {
  if (!Number.isInteger(tile.tileX) || !Number.isInteger(tile.tileY)) return true;
  const tileIndex = collisionCellIndex(map, tile.tileX, tile.tileY);
  if (tileIndex < 0 || (map.blocked[tileIndex] ?? 1) !== 0) return true;
  // Nothing is built on a deck, nor in the way below it.
  if (map.decks !== undefined && deckAt(map, tile.tileX, tile.tileY) !== undefined) return true;
  if (map.fixedTerrainPlane !== undefined && map.terrainPlaneBlocked !== undefined) {
    const stride = map.width * map.height;
    const planeIndex = map.fixedTerrainPlane - (map.terrainMinimumElevation ?? 0);
    if (planeIndex >= 0 && map.terrainPlaneBlocked[planeIndex * stride + tileIndex] === 1) return true;
  }
  const bounds = tileTargetBounds(tile);
  if (map.obstacles?.some((obstacle) => boundsOverlap(bounds, obstacle)) ?? false) return true;
  for (const occupied of occupiedBounds) if (boundsOverlap(bounds, occupied)) return true;
  return false;
}
