import type { OrchardHarvestResource } from '@orchard/sim';
import type { FruitHarvest } from '@orchard/sim/orchard-harvest';
import { fallenFruitIndex, hangingFruit } from '@orchard/sim/orchard-harvest';

export type HangPoint = readonly [x: number, y: number];
/** Where fruit hangs on a grown tree, in pixels from its foot. The first ones are drawn, so the last is picked first. */
const HANG_POINTS: readonly HangPoint[] = [[-7, -30], [14, -34], [8, -26], [3, -40], [-14, -35], [-2, -25]];

/** The fruit to draw on a tree now: a point for each one that hangs there, bent with the crown in the wind. */
export function hangingFruitPoints(
  resource: OrchardHarvestResource, harvest: FruitHarvest, authorityTick: bigint, swayX: number, swayY: number, treeHeight: number,
): readonly HangPoint[] {
  return HANG_POINTS.slice(0, hangingFruit(resource, harvest, authorityTick))
    .map(([x, y]) => [x + swayX * -y / treeHeight, y - swayY * y / treeHeight]);
}

const FALL_TICKS = 8, BOUNCE_TICKS = 6, BOUNCE_PIXELS = 4;
export const FRUIT_FALL_TICKS = FALL_TICKS + BOUNCE_TICKS;
/** How far a fruit that just left its place is from where it will lie, or null once it lies still. It falls faster and
 * faster and bounces once. `x` and `y` are the item's fixed-point place. */
export function fallingFruit(
  tree: { readonly tileX: number; readonly tileY: number }, x: number, y: number, age: number,
): { readonly x: number; readonly height: number } | null {
  if (age < 0 || age >= FRUIT_FALL_TICKS) return null;
  const index = fallenFruitIndex(tree.tileX, tree.tileY, x, y);
  if (index === null) return null;
  if (age >= FALL_TICKS) return { x: 0, height: Math.sin((age - FALL_TICKS) / BOUNCE_TICKS * Math.PI) * BOUNCE_PIXELS };
  const [hangX, hangY] = HANG_POINTS[index]!, part = age / FALL_TICKS;
  const landsX = x / 16 - (tree.tileX * 16 + 8), landsY = y / 16 - (tree.tileY + 1) * 16;
  return { x: (hangX - landsX) * (1 - part), height: (landsY - hangY) * (1 - part * part) };
}
