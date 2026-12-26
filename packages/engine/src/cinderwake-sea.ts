import type { MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import type { AssetFrameSource } from '@orchard/ui';

const CINDERWAKE_SHORE = 'tile_cf_cinder_flow_shelf';
/** Foam of the island's own shore, with a strip of its water. */
export const isCinderwakeShore = (objectId: string, asset: string): boolean => asset === CINDERWAKE_SHORE || objectId.startsWith('summit-surf-');

/** Tiles of a map with a cliff that was laid out in stamps: it stands there without any height of the ground. Undefined where there is none. */
export function cliffStampTiles({ prefabs, objects }: MapObjectConnectionRecords, width: number, height: number): Uint8Array | undefined {
  const cliffs = new Set(prefabs.filter(({ placements }) => placements.some(({ assetName }) => assetName === 'tile_cf_cinder_escarpment')).map(({ id }) => id));
  if (cliffs.size === 0) return undefined;
  const tiles = new Uint8Array(width * height);
  for (const { enabled, prefabId, tileX, tileY } of objects) if (enabled && cliffs.has(prefabId) && tileX >= 0 && tileY >= 0 && tileX < width && tileY < height) tiles[tileY * width + tileX] = 1;
  return tiles;
}

/** The installed summit uses both 4x4 swell patches and individual geology
 * tiles. Only the open sea and the old four-tile shelf can reveal ocean.
 * Ash patches share the swell sheet, and shore/impact masks share geology. */
export function cinderwakeSeaSize(asset: string, frame: number): number {
  if (asset === 'prop_cf_cinder_swell' && (frame < 4 || (frame >= 8 && frame < 16))) return 64;
  if (asset === 'tile_cf_cinder_geology' && (frame < 16 || frame === 35)) return 16;
  return 0;
}

// Revision 15's authored stamp footprint, in half-tile samples. The game
// keeps 32 tiles of chunk margin, so the full 12-tile falloff is resident.
const minX = 608, minY = 48, width = 192 * 2;
const fields = new WeakMap<MapObjectConnectionRecords, Uint8Array>();

const shade = (part: number): number => { const t = Math.min(1, Math.max(0, part)); return Math.round(255 * t * t * (3 - 2 * t)); };
/** A dark round patch that is full inside `core` and gone at `radius`, in half tiles. */
const patch = (core: number, radius: number): Uint8Array => Uint8Array.from({ length: (radius * 2) ** 2 }, (_, i) =>
  shade((radius - Math.hypot(i % (radius * 2) + 0.5 - radius, Math.floor(i / (radius * 2)) + 0.5 - radius)) / (radius - core)));
// Every shore cell darkens a wide shelf of water around it. The outermost reefs stand three tiles from the border, on water as deep as their foam is drawn on.
const SHELF = 24, BORDER = 6;
const shelves = new Map<number, Uint8Array>();
/** The stamps end at the border of the island's square. A shore near it gets a smaller patch, which stays round;
 * what still reaches the border fades out before it, so no straight line shows. */
const reach = (cx: number, cy: number): number => Math.min(SHELF, Math.min(cx, cy, width - cx, width - cy) + 1);
const border = (x: number, y: number): number => shade(Math.min(x, y, width - 1 - x, width - 1 - y) / BORDER);

/** Grow deep water from the authored shoreline, including the small rock
 * islands. Cache per document/window, never per camera or animation tick. */
export function cinderwakeSeaField(records: MapObjectConnectionRecords): Uint8Array {
  const cached = fields.get(records);
  if (cached) return cached;
  const field = new Uint8Array(width * width);
  const coast = new Set(records.prefabs.filter(p => p.placements.some(
    v => v.assetName === CINDERWAKE_SHORE,
  )).map(p => p.id));
  for (const object of records.objects) {
    if (!object.enabled || !coast.has(object.prefabId) || !object.id.startsWith('summit-')) continue;
    const cx = (object.tileX - minX) * 2 + 1, cy = (object.tileY - minY) * 2 + 1;
    const radius = reach(cx, cy);
    let kernel = shelves.get(radius);
    if (!kernel) shelves.set(radius, kernel = patch(Math.max(0, Math.min(4, radius - 8)), radius));
    let i = 0;
    for (let y = cy - radius; y < cy + radius; y++) for (let x = cx - radius; x < cx + radius; x++, i++) {
      if (x < 0 || y < 0 || x >= width || y >= width) continue;
      const index = y * width + x;
      field[index] = Math.max(field[index]!, Math.min(kernel[i]!, border(x, y)));
    }
  }
  fields.set(records, field);
  return field;
}

export function drawCinderwakeSea(
  field: Uint8Array, context: CanvasRenderingContext2D, source: AssetFrameSource, size: number,
  worldX: number, worldY: number, left: number, top: number, scale: number,
  origin?: { readonly x: number; readonly y: number; readonly screenX: number; readonly screenY: number },
): void {
  const sx = (worldX + left) / 8 - minX * 2;
  const sy = (worldY + top) / 8 - minY * 2;
  const edgeX = (localX: number): number => origin
    ? Math.round((worldX + localX - origin.x) * scale) - origin.screenX
    : Math.round(localX * scale);
  const edgeY = (localY: number): number => origin
    ? Math.round((worldY + localY - origin.y) * scale) - origin.screenY
    : Math.round(localY * scale);
  if (sx < 0 || sy < 0 || sx + size / 8 > width || sy + size / 8 > width) {
    const x0 = edgeX(left), y0 = edgeY(top), x1 = edgeX(left + size), y1 = edgeY(top + size);
    if (x1 > x0 && y1 > y0) {
      context.drawImage(source.image, source.x, source.y, size, size, x0, y0, x1 - x0, y1 - y0);
    }
    return;
  }
  const alpha = context.globalAlpha;
  const step = scale >= 0.5 ? 8 : 16;
  for (let y = 0; y < size; y += step) {
    const y0 = edgeY(top + y), y1 = edgeY(top + y + step);
    if (y1 <= y0) continue;
    for (let x = 0; x < size; x += step) {
      const opacity = field[(sy + y / 8) * width + sx + x / 8]! / 255;
      if (opacity === 0) continue;
      const x0 = edgeX(left + x), x1 = edgeX(left + x + step);
      if (x1 <= x0) continue;
      context.globalAlpha = alpha * opacity;
      context.drawImage(source.image, source.x + x, source.y + y, step, step,
        x0, y0, x1 - x0, y1 - y0);
    }
  }
  context.globalAlpha = alpha;
}
