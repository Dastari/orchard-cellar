import { drawAnimatedTerrain, enqueueRaisedTerrainDepth, GroundChunkCache, sortWorldDepthItems, type OverworldArt, type WorldDepthItem } from '@orchard/engine';
import { createEmptyMapDocument, migrateMapDocumentV2, TerrainStroke, TILE_SIZE_PIXELS, type MapDocumentV3, type MapPoint, type TerrainPaint } from '@orchard/sim';
import { wayPicture } from '@orchard/engine/way-picture';
import type { UiStudioImage } from '@orchard/ui/studio';
import { buildMapEditorTerrain } from './editor-terrain-build.js';

/** A small piece of real terrain: a meadow with one thing painted on it, drawn by the painter of the map. */
export interface TerrainSample { readonly id: string; readonly strokes: readonly { readonly lay: TerrainPaint; readonly tiles: readonly MapPoint[] }[]; readonly transitions?: MapDocumentV3['transitions'];
  /** Shown by its painter: a way that no tile can draw. */ readonly way?: string;
  /** The tiles to show. */ readonly view: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } }
const SIZE = 16, DENSITY = 2;

export function terrainSampleDocument(sample: TerrainSample): MapDocumentV3 {
  let document = migrateMapDocumentV2(createEmptyMapDocument({ id: `sample-${sample.id}`, title: 'Sample', width: SIZE, height: SIZE }));
  const all = Array.from({ length: SIZE * SIZE }, (_, index) => ({ tileX: index % SIZE, tileY: Math.floor(index / SIZE) }));
  const whole = new TerrainStroke(document, { kind: 'ground', biome: 'meadow', surface: 'grass' }); whole.add(all); document = whole.finish();
  for (const { lay, tiles } of sample.strokes) { const stroke = new TerrainStroke(document, lay); stroke.add(tiles); document = stroke.finish(); }
  return sample.transitions ? { ...document, transitions: sample.transitions } : document;
}
export function terrainPicture(art: OverworldArt, sample: TerrainSample): UiStudioImage | null {
  if (sample.way !== undefined) {
    const image = wayPicture(sample.way, sample.view.width, sample.view.height);
    return image && { image, frame: { x: 0, y: 0, width: image.width, height: image.height }, density: image.width / (sample.view.width * TILE_SIZE_PIXELS) };
  }
  const terrain = buildMapEditorTerrain(terrainSampleDocument(sample)), { x, y, width, height } = sample.view, wide = width * TILE_SIZE_PIXELS, tall = height * TILE_SIZE_PIXELS;
  const canvas = document.createElement('canvas'); canvas.width = wide * DENSITY; canvas.height = tall * DENSITY;
  const context = canvas.getContext('2d'); if (context === null) return null;
  const cache = new GroundChunkCache(16), cameraX = x * TILE_SIZE_PIXELS, cameraY = y * TILE_SIZE_PIXELS;
  cache.draw(context, art, terrain, cameraX, cameraY, DENSITY, canvas.width, canvas.height);
  drawAnimatedTerrain(context, art, terrain, cameraX, cameraY, DENSITY, wide, tall);
  const queue: WorldDepthItem[] = [];
  enqueueRaisedTerrainDepth(queue, context, art, terrain, cache, cameraX, cameraY, DENSITY, wide, tall);
  for (const item of sortWorldDepthItems(queue)) item.draw();
  return { image: canvas, frame: { x: 0, y: 0, width: canvas.width, height: canvas.height }, density: DENSITY };
}
