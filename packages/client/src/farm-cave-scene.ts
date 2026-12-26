import { farmCaveScenery } from '@orchard/sim/cave-systems';
import { worldPointVisible, type VisibleWorldBounds } from '@orchard/engine/camera';
import { artSlot } from '@orchard/engine/lazy-art';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { PointLight, RgbColor } from '@orchard/engine/lighting';
import type { TerrainArray } from '@orchard/engine/terrain-array';

const glow: Readonly<Record<string, RgbColor>> = {
  blue: { r: 60, g: 158, b: 239 }, violet: { r: 173, g: 88, b: 232 }, green: { r: 70, g: 214, b: 136 },
  teal: { r: 66, g: 210, b: 192 }, amber: { r: 244, g: 151, b: 66 },
};

export function paintFarmCave(terrain: TerrainArray, context: CanvasRenderingContext2D,
  cameraX: number, cameraY: number, scale: number, visible: VisibleWorldBounds,
  enqueue: (x: number, y: number, item: WorldDepthItem) => void, lights: PointLight[]): void {
  const farm = terrain.delveGround?.farm;
  if (!farm) return;
  for (const { tileX, tileY, group, kind, frame } of farmCaveScenery(farm).pieces) {
    const x = tileX * 16 + 8, y = tileY * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    const hanging = kind === 'stalactite' || kind === 'wall_moss';
    // A mined wall takes its hanging decoration with it.
    if (hanging && !terrain.elevations[tileY * terrain.width + tileX]) continue;
    const flat = kind === 'moss' || kind === 'puddle' || kind === 'rubble';
    const footY = y + (hanging ? 16 : 13);
    const drawY = kind === 'wall_moss' ? y - 1 : hanging ? y + 15 : footY;
    enqueue(x, footY, {
      footY, depthPhase: flat ? 'surface' : 'entity', tie: `farm-cave:${kind}:${tileX}:${tileY}`,
      draw: () => { drawAuthoredOverworldObject(context, artSlot('prop_cave_' + kind).value, group, frame, x, drawY, cameraX, cameraY, scale); },
    });
    const color = glow[group];
    if (color) lights.push({ worldX: x, worldY: footY - (kind === 'crystal' ? 10 : 5),
      radiusTiles: kind === 'crystal' ? 2.9 : 2.3, color, profile: 'steady', elevationLayer: 0 });
  }
}
