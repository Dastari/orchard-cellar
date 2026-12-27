import {
  FIXED_UNITS_PER_PIXEL,
  ITEM_PICKUP_REACH_FIXED,
  HOTBAR_SLOT_COUNT,
  TILE_SIZE_FIXED,
  TILE_INTERACTION_REACH_FIXED,
  boundsOverlap,
  clockMinutesAtDayProgress,
  directionUnitVector,
  facedTileTarget,
  itemDefinition,
  hotbarSlotForInputCode,
  playerHitboxBounds,
  runtimeItemDefinition,
  survivalResourceTargetVector,
  tileTargetAtFixedPoint,
  tileTargetBounds,
  tileTargetInReach,
  tileTargetIsBlocked,
  type CollisionMap,
  type Direction,
  type ItemDefinition,
} from '@orchard/sim';
import { runtimeResourceTargetVector, type ContentRegistry } from '@orchard/sim';

export interface TargetableResource {
  readonly id: bigint;
  readonly kind: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly depleted: boolean;
}

export interface TargetableWorldItem {
  readonly id: bigint;
  readonly x: number;
  readonly y: number;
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

export interface TargetableTile { readonly tileX: number; readonly tileY: number }

export const TILE_TARGET_REACH_FIXED = TILE_INTERACTION_REACH_FIXED;

/** All tile tools and placeables share the same facing fallback. */
export function facedInteractionTile(playerX: number, playerY: number, facing: Direction): TargetableTile {
  return facedTileTarget(playerX, playerY, facing);
}

export function interactionTileInReach(
  playerX: number,
  playerY: number,
  tile: TargetableTile,
): boolean {
  return tileTargetInReach(playerX, playerY, tile);
}

/** Converts a pixel-space world pointer to the shared authority target. */
export function interactionTileAtWorldPoint(
  playerX: number,
  playerY: number,
  worldX: number,
  worldY: number,
  worldSize: number,
  reachFixed?: number,
): TargetableTile | null {
  return tileTargetAtFixedPoint(
    playerX,
    playerY,
    worldX * FIXED_UNITS_PER_PIXEL,
    worldY * FIXED_UNITS_PER_PIXEL,
    worldSize,
    reachFixed,
  );
}

/** Converts a pointer on the projected terrain surface back to the logical
 * world plane before applying the shared reach and bounds checks. Raised
 * terrain is drawn north of its authoritative tile, so omitting this inverse
 * projection stores placements one or more rows north of their preview. */
export function interactionTileAtProjectedWorldPoint(
  playerX: number,
  playerY: number,
  projectedWorldX: number,
  projectedWorldY: number,
  terrainProjectionPixels: number,
  worldSize: number,
  reachFixed?: number,
): TargetableTile | null {
  return interactionTileAtWorldPoint(
    playerX,
    playerY,
    projectedWorldX,
    projectedWorldY + terrainProjectionPixels,
    worldSize,
    reachFixed,
  );
}

/** Client placement preview for terrain/entity obstacles and live player foot
 * hitboxes. Authority repeats this check against the complete world state. */
export function worldPlacementTileIsBlocked(
  collision: CollisionMap,
  tile: TargetableTile,
  players: Iterable<{ readonly x: number; readonly y: number }>,
): boolean {
  if (tileTargetIsBlocked(collision, tile)) return true;
  const tileBounds = tileTargetBounds(tile);
  for (const player of players) {
    if (boundsOverlap(tileBounds, playerHitboxBounds(player))) return true;
  }
  return false;
}

export function facedResource<T extends TargetableResource>(
  playerX: number,
  playerY: number,
  facing: Direction,
  resources: Iterable<T>,
  reachFixed = 2 * TILE_SIZE_FIXED,
  forwardOffsetFixed = 0,
  registry?: ContentRegistry,
): T | null {
  const [facingX, facingY] = FACING_VECTOR[facing];
  const [unitX, unitY] = directionUnitVector(facing);
  const offsetX = unitX * forwardOffsetFixed;
  const offsetY = unitY * forwardOffsetFixed;
  const reachSquared = reachFixed ** 2;
  let target: T | null = null;
  let targetDistance = Number.POSITIVE_INFINITY;
  for (const resource of resources) {
    if (resource.depleted) continue;
    const targetVector = registry === undefined
      ? survivalResourceTargetVector(playerX, playerY, resource.kind, resource.tileX, resource.tileY)
      : runtimeResourceTargetVector(registry, resource, playerX, playerY, resource.tileX, resource.tileY);
    if (targetVector === null) continue;
    const dx = targetVector.x;
    const dy = targetVector.y;
    const areaDx = dx - offsetX;
    const areaDy = dy - offsetY;
    const distance = areaDx * areaDx + areaDy * areaDy;
    if (distance > reachSquared || dx * facingX + dy * facingY <= 0) continue;
    if (distance < targetDistance || (distance === targetDistance && resource.id < (target?.id ?? resource.id + 1n))) {
      target = resource;
      targetDistance = distance;
    }
  }
  return target;
}

/** Selects the nearest faced gatherable resource within the world's tile-center
 * pickup radius so prompts never offer something the server rejects (BUG-206). */
export function facedGatherableResource<T extends TargetableResource>(
  playerX: number,
  playerY: number,
  facing: Direction,
  resources: Iterable<T>,
  reachFixed = ITEM_PICKUP_REACH_FIXED,
): T | null {
  const [facingX, facingY] = FACING_VECTOR[facing];
  const reachSquared = reachFixed ** 2;
  let target: T | null = null;
  let targetDistance = Number.POSITIVE_INFINITY;
  for (const resource of resources) {
    if (resource.depleted) continue;
    const dx = resource.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - playerX;
    const dy = resource.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 - playerY;
    const distance = dx * dx + dy * dy;
    if (distance > reachSquared) continue;
    if (distance > 0 && dx * facingX + dy * facingY <= 0) continue;
    if (distance < targetDistance || (distance === targetDistance && resource.id < (target?.id ?? resource.id + 1n))) {
      target = resource;
      targetDistance = distance;
    }
  }
  return target;
}

/** Selects the nearest ground item anywhere inside the circular pickup area. */
export function nearbyWorldItem<T extends TargetableWorldItem>(
  playerX: number,
  playerY: number,
  items: Iterable<T>,
): T | null {
  const reachSquared = ITEM_PICKUP_REACH_FIXED ** 2;
  let target: T | null = null;
  let targetDistance = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const dx = item.x - playerX;
    const dy = item.y - playerY;
    const distance = dx * dx + dy * dy;
    if (distance > reachSquared) continue;
    if (distance < targetDistance || (distance === targetDistance && item.id < (target?.id ?? item.id + 1n))) {
      target = item;
      targetDistance = distance;
    }
  }
  return target;
}

export function hotbarSlotForCode(code: string): number | null {
  return hotbarSlotForInputCode(code);
}

export { HOTBAR_SLOT_COUNT };
export const HOTBAR_SLOT_WIDTH = 35;
export const HOTBAR_HEIGHT = 34;
export const HOTBAR_BOTTOM_MARGIN = 5;

export interface HotbarLayout {
  readonly startX: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function hotbarLayout(viewportWidth: number, viewportHeight: number): HotbarLayout {
  const columns = viewportWidth < 420 ? Math.min(5, HOTBAR_SLOT_COUNT) : HOTBAR_SLOT_COUNT;
  const rows = Math.ceil(HOTBAR_SLOT_COUNT / columns);
  const width = HOTBAR_SLOT_WIDTH * columns;
  return {
    startX: Math.round((viewportWidth - width) / 2),
    y: viewportHeight - HOTBAR_HEIGHT * rows - HOTBAR_BOTTOM_MARGIN,
    width,
    height: HOTBAR_HEIGHT * rows,
  };
}

export function hotbarSlotAtPoint(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): number | null {
  const layout = hotbarLayout(viewportWidth, viewportHeight);
  if (x < layout.startX || x >= layout.startX + layout.width || y < layout.y || y >= layout.y + layout.height) {
    return null;
  }
  const columns = viewportWidth < 420 ? Math.min(5, HOTBAR_SLOT_COUNT) : HOTBAR_SLOT_COUNT;
  const column = Math.floor((x - layout.startX) / HOTBAR_SLOT_WIDTH);
  const row = Math.floor((y - layout.y) / HOTBAR_HEIGHT);
  const slot = row * columns + column;
  const slotX = layout.startX + column * HOTBAR_SLOT_WIDTH;
  return slot < HOTBAR_SLOT_COUNT && x < slotX + HOTBAR_HEIGHT ? slot : null;
}

function activeItemDefinition(itemKind: string, registry?: ContentRegistry): ItemDefinition | null {
  return registry === undefined ? itemDefinition(itemKind) : runtimeItemDefinition(registry, itemKind);
}

export function hotbarItemLabel(itemKind: string, registry?: ContentRegistry): string {
  return activeItemDefinition(itemKind, registry)?.displayName ?? '--';
}

export function hotbarItemName(itemKind: string, registry?: ContentRegistry): string | null {
  return activeItemDefinition(itemKind, registry)?.displayName ?? null;
}

/** Only ranged aiming continuously overrides locomotion facing. Other tools
 * turn toward their target when their action is performed. */
export function equippedItemTracksCursor(itemKind: string, registry?: ContentRegistry): boolean {
  return activeItemDefinition(itemKind, registry)?.tags.includes('item.ranged_weapon') === true;
}

export function equippedItemFacing(
  itemKind: string,
  characterFacing: Direction,
  aimedFacing: Direction | null,
  registry?: ContentRegistry,
): Direction {
  return equippedItemTracksCursor(itemKind, registry) ? aimedFacing ?? characterFacing : characterFacing;
}

export const WEATHER_PANEL_WIDTH = 142;
export const WEATHER_PANEL_HEIGHT = 45;

export interface WeatherPanelLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly sliderX: number;
  readonly sliderY: number;
  readonly sliderWidth: number;
  readonly rainX: number;
  readonly rainY: number;
  readonly rainWidth: number;
  readonly rainHeight: number;
}

export type WeatherControl = 'time' | 'rain';

export function weatherPanelLayout(viewportWidth: number): WeatherPanelLayout {
  const x = Math.round(viewportWidth - WEATHER_PANEL_WIDTH - 4);
  const y = 4;
  return {
    x,
    y,
    width: WEATHER_PANEL_WIDTH,
    height: WEATHER_PANEL_HEIGHT,
    sliderX: x + 8,
    sliderY: y + 18,
    sliderWidth: WEATHER_PANEL_WIDTH - 16,
    rainX: x + 8,
    rainY: y + 26,
    rainWidth: 58,
    rainHeight: 14,
  };
}

export function weatherControlAtPoint(x: number, y: number, viewportWidth: number): WeatherControl | null {
  const layout = weatherPanelLayout(viewportWidth);
  if (
    x >= layout.rainX && x < layout.rainX + layout.rainWidth
    && y >= layout.rainY && y < layout.rainY + layout.rainHeight
  ) return 'rain';
  if (
    x >= layout.sliderX - 3 && x <= layout.sliderX + layout.sliderWidth + 3
    && y >= layout.sliderY - 4 && y <= layout.sliderY + 5
  ) return 'time';
  return null;
}

export function weatherTimeFractionAtPoint(x: number, viewportWidth: number): number {
  const layout = weatherPanelLayout(viewportWidth);
  return Math.max(0, Math.min(1, (x - layout.sliderX) / layout.sliderWidth));
}

export function formatDayTime(dayTick: number, ticksPerDay: number): string {
  const normalized = ((dayTick % ticksPerDay) + ticksPerDay) % ticksPerDay;
  const totalMinutes = clockMinutesAtDayProgress(normalized / ticksPerDay);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
