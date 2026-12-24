/**
 * What stands on the map but is not a map object: the kept decorations (fences, crops, hay), wild trees and rocks, tilled soil and
 * campfires. The game draws them from its rows; this draws them the same way for a picture of a draft.
 */
import { drawFarmSoil } from '../../packages/engine/src/farmland.js';
import { authoredResourceVisual, drawAuthoredResourceVisual, drawOverworldPoiDecoration, overworldPoiDecorationDepthY } from '../../packages/engine/src/overworld-art.js';
import { treeVariantFrame } from '../../packages/engine/src/tree-art.js';
import { drawLandmarkTransform } from '../../packages/client/src/gameplay-painter-effects.js';
import { CAMPFIRE_LIGHT_RADIUS_TILES } from '../../packages/engine/src/lighting.js';

const foot = ({ tileX, tileY }) => ({ x: tileX * 16 + 8, y: (tileY + 1) * 16 });

/** The kept decorations that are switched on, and the wild trees, rocks and herbs of `rows` where this map leaves them. */
export function keptThings(map, registry, stateOf, definitionOf, rows) {
  const gone = new Set(map.generatedSuppressions ?? []);
  const moved = new Map((map.resourcePlacements ?? []).map((place) => [place.id, place]));
  const resources = [];
  for (const row of rows?.resources ?? []) {
    if (gone.has(`resource-${row.id}`) || gone.has(String(row.id)) || gone.has(`resource:${row.id}`)) continue;
    const definition = definitionOf(registry, row), { tileX, tileY } = moved.get(String(row.id)) ?? row;
    if (definition === null || definition.visual.kind === 'fish' || (row.depleted && definition.visual.kind !== 'tree')) continue;
    resources.push({ row, definition, tileX, tileY, state: stateOf(row, definition) });
  }
  const landmarks = (map.landmarks ?? []).filter(({ enabled, kind }) => enabled !== false && kind !== 'fisher_dock');
  const soil = [...landmarks.filter(({ kind }) => kind.startsWith('farm_crop_')).map(({ tileX, tileY, role }) => ({ tileX, tileY, watered: role === 'soil.watered' })), ...(rows?.soil ?? [])];
  return { landmarks, resources, soil };
}

export function drawKeptGround({ soil }, { context, art, cameraX, cameraY, scale, width, height }) {
  drawFarmSoil(context, art.farmland, art.farmlandWet, art.farmlandGrassInset, soil, cameraX, cameraY, scale, width, height);
}

export function enqueueKeptThings({ landmarks, resources }, { context, art, cameraX, cameraY, scale, visible, hour, enqueue }) {
  for (const landmark of landmarks) {
    const { x, y } = foot(landmark);
    if (!visible(x, y)) continue;
    enqueue(x, y, { footY: overworldPoiDecorationDepthY(landmark.kind, y), tie: `landmark:${landmark.id}`, draw: () => {
      drawLandmarkTransform(context, { quarterTurns: 0, ...landmark }, Math.round((x - cameraX) * scale), Math.round((y - cameraY) * scale), () =>
        drawOverworldPoiDecoration(context, art, landmark.kind, x, y, cameraX, cameraY, scale, landmark.variant, 0, true, null, hour));
    } });
  }
  for (const { row, definition, tileX, tileY, state } of resources) {
    const { x, y } = foot({ tileX, tileY });
    if (!visible(x, y)) continue;
    enqueue(x, y, { footY: y, tie: `resource:${row.id}`, draw: () => {
      const drawn = authoredResourceVisual(art, definition.visual, state);
      if (drawn === null) return;
      drawAuthoredResourceVisual(context, art, definition.visual, state, x, y, cameraX, cameraY, scale, row.miningClass || 'mixed', row.richness || 1, 0, 0, 0,
        definition.visual.kind === 'tree' ? treeVariantFrame(drawn.asset, tileX, tileY) : undefined);
    } });
  }
}

export function keptLights({ landmarks }) {
  return landmarks.filter(({ kind }) => kind === 'camp_campfire').map((landmark) => {
    const { x, y } = foot(landmark);
    return { worldX: x, worldY: y - 6, receiverDirectionWorldY: y, radiusTiles: CAMPFIRE_LIGHT_RADIUS_TILES, strengthPerMille: 900, color: { r: 255, g: 142, b: 62 }, profile: 'flame' };
  });
}
