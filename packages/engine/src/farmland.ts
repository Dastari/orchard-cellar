import { farmlandRuleLayers, type ResolvedRuleFrame } from '@orchard/sim';
import { worldAssetFrameSource } from './world-asset-presentation.js';
import type { LoadedAsset } from '@orchard/ui';
import { selectAtlasFrame } from '@orchard/ui';

export interface FarmSoilTile {
  readonly tileX: number;
  readonly tileY: number;
  readonly watered: boolean;
}

export interface InsetGroundTile {
  readonly tileX: number;
  readonly tileY: number;
}

export function farmSoilKey(tileX: number, tileY: number, spaceId = 0): string {
  return spaceId === 0 ? `${tileX}:${tileY}` : `${spaceId}:${tileX}:${tileY}`;
}

export function farmSoilFrameIndex(
  tile: Pick<FarmSoilTile, 'tileX' | 'tileY'>,
  occupied: ReadonlySet<string>,
): number {
  const base=soilLayers(tile,occupied)[0];
  if(!base)throw new Error('farmland_rule_base_missing');
  return base.frame;
}

function soilLayers(tile:Pick<FarmSoilTile,'tileX'|'tileY'>,occupied:ReadonlySet<string>):readonly ResolvedRuleFrame[] {
  return farmlandRuleLayers((x,y)=>occupied.has(farmSoilKey(tile.tileX+x,tile.tileY+y)));
}

function drawSoilFrame(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  frameIndex: number,
  destinationX: number,
  destinationY: number,
  scale: number,
): boolean {
  const selected = selectAtlasFrame(asset.metadata, 'base', frameIndex);
  if (selected === null) return false;
  const frame = worldAssetFrameSource(context, asset, selected)!;
  context.drawImage(
    frame.image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    destinationX,
    destinationY,
    16 * scale,
    16 * scale,
  );
  return true;
}

/** The catalogue omits the isolated inset; overlays retain authored order. */
function drawGrassBlend(
  context:CanvasRenderingContext2D, asset:LoadedAsset,
  layers:readonly ResolvedRuleFrame[], destinationX:number,destinationY:number,scale:number,
):number {
  return layers.slice(1).reduce((draws,layer)=>draws+Number(drawSoilFrame(context,asset,layer.frame,destinationX,destinationY,scale)),0);
}

const SOIL_KEY_BIAS = 0x100000;
const SOIL_KEY_STRIDE = 0x200000;
function numericSoilKey(tileX: number, tileY: number): number {
  return (tileY + SOIL_KEY_BIAS) * SOIL_KEY_STRIDE + (tileX + SOIL_KEY_BIAS);
}

function soilLayersNumeric(
  tile: Pick<FarmSoilTile, 'tileX' | 'tileY'>,
  occupied: ReadonlySet<number>,
): readonly ResolvedRuleFrame[] {
  return farmlandRuleLayers((x, y) => occupied.has(numericSoilKey(tile.tileX + x, tile.tileY + y)));
}

function visibleTileRange(
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
) {
  const halfPixelWorld = 0.5 / Math.max(0.01, scale);
  const viewRight = cameraX + viewportWidth / scale;
  const viewBottom = cameraY + viewportHeight / scale;
  return {
    minX: Math.floor((cameraX - halfPixelWorld) / 16),
    minY: Math.floor((cameraY - halfPixelWorld) / 16),
    maxX: Math.ceil((viewRight + halfPixelWorld) / 16) - 1,
    maxY: Math.ceil((viewBottom + halfPixelWorld) / 16) - 1,
  };
}

/** Draws any authored ground mask with the same blob47 topology and inset
 * grass fringe used by farmland. Paths and future editable ground patches can
 * therefore share one deterministic edge rule without becoming farm state. */
export function drawInsetGround(
  context: CanvasRenderingContext2D,
  fill: LoadedAsset,
  grassBlend: LoadedAsset,
  tiles: Iterable<InsetGroundTile>,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const range = visibleTileRange(cameraX, cameraY, scale, viewportWidth, viewportHeight);
  const neighborMinX = range.minX - 1;
  const neighborMinY = range.minY - 1;
  const neighborMaxX = range.maxX + 1;
  const neighborMaxY = range.maxY + 1;
  const occupied = new Set<number>();
  const visible: InsetGroundTile[] = [];
  for (const tile of tiles) {
    if (tile.tileX < neighborMinX || tile.tileX > neighborMaxX
      || tile.tileY < neighborMinY || tile.tileY > neighborMaxY) continue;
    occupied.add(numericSoilKey(tile.tileX, tile.tileY));
    if (tile.tileX >= range.minX && tile.tileX <= range.maxX
      && tile.tileY >= range.minY && tile.tileY <= range.maxY) {
      visible.push(tile);
    }
  }
  if (visible.length === 0) return 0;
  const tileSize = 16 * scale;
  let draws = 0;
  context.imageSmoothingEnabled = false;
  for (const tile of visible) {
    const destinationX = Math.round((tile.tileX * 16 - cameraX) * scale);
    const destinationY = Math.round((tile.tileY * 16 - cameraY) * scale);
    if (destinationX + tileSize <= 0 || destinationX >= viewportWidth
      || destinationY + tileSize <= 0 || destinationY >= viewportHeight) continue;
    const layers = soilLayersNumeric(tile, occupied);
    const frameIndex = layers[0]?.frame;
    if (frameIndex === undefined) continue;
    if (!drawSoilFrame(context, fill, frameIndex, destinationX, destinationY, scale)) continue;
    draws += 1;
    draws += drawGrassBlend(context, grassBlend, layers, destinationX, destinationY, scale);
  }
  return draws;
}

/** Dynamic soil stays outside the immutable terrain chunk cache. Dry soil is
 * the base, wet soil darkens its centre, and the authored transparent grass
 * fringe finishes the outside while retaining the lighter inner path edge. */
export function drawFarmSoil(
  context: CanvasRenderingContext2D,
  dry: LoadedAsset,
  wet: LoadedAsset,
  grassBlend: LoadedAsset,
  tiles: Iterable<FarmSoilTile>,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const range = visibleTileRange(cameraX, cameraY, scale, viewportWidth, viewportHeight);
  const neighborMinX = range.minX - 1;
  const neighborMinY = range.minY - 1;
  const neighborMaxX = range.maxX + 1;
  const neighborMaxY = range.maxY + 1;
  const occupied = new Set<number>();
  const watered = new Set<number>();
  const visible: FarmSoilTile[] = [];
  for (const tile of tiles) {
    if (tile.tileX < neighborMinX || tile.tileX > neighborMaxX
      || tile.tileY < neighborMinY || tile.tileY > neighborMaxY) continue;
    const key = numericSoilKey(tile.tileX, tile.tileY);
    occupied.add(key);
    if (tile.watered) watered.add(key);
    if (tile.tileX >= range.minX && tile.tileX <= range.maxX
      && tile.tileY >= range.minY && tile.tileY <= range.maxY) {
      visible.push(tile);
    }
  }
  if (visible.length === 0) return 0;
  const tileSize = 16 * scale;
  let draws = 0;
  context.imageSmoothingEnabled = false;
  for (const tile of visible) {
    const destinationX = Math.round((tile.tileX * 16 - cameraX) * scale);
    const destinationY = Math.round((tile.tileY * 16 - cameraY) * scale);
    if (destinationX + tileSize <= 0 || destinationX >= viewportWidth
      || destinationY + tileSize <= 0 || destinationY >= viewportHeight) continue;
    const layers = soilLayersNumeric(tile, occupied);
    const frameIndex = layers[0]?.frame;
    if (frameIndex === undefined) continue;
    if (!drawSoilFrame(context, dry, frameIndex, destinationX, destinationY, scale)) continue;
    draws += 1;
    if (tile.watered) {
      const wetBase = soilLayersNumeric(tile, watered)[0];
      if (wetBase !== undefined) {
        draws += Number(drawSoilFrame(context, wet, wetBase.frame, destinationX, destinationY, scale));
      }
    }
    draws += drawGrassBlend(context, grassBlend, layers, destinationX, destinationY, scale);
  }
  return draws;
}

/** Draws the authored neutral/deny selector around a tile. Tile tools and
 * placeables deliberately share this renderer so their targeting language
 * cannot drift apart. */
export function drawInteractionTileReticle(
  context: CanvasRenderingContext2D,
  selector: LoadedAsset,
  tileX: number,
  tileY: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  terrainProjectionPixels = 0,
): void {
  const frame = selectAtlasFrame(selector.metadata, 'idle', 0)
    ?? selectAtlasFrame(selector.metadata, 'base', 0);
  if (frame === null) return;
  // The selector sheet has authored transparent padding. A 28 px destination
  // makes its visible corners hug a 16 px world tile without clipping them.
  const destinationSize = 28 * scale;
  const destinationInset = 6 * scale;
  context.drawImage(
    selector.image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    Math.round((tileX * 16 - cameraX) * scale - destinationInset),
    Math.round((tileY * 16 - terrainProjectionPixels - cameraY) * scale - destinationInset),
    destinationSize,
    destinationSize,
  );
}
