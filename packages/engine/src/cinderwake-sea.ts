import type { MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import type { AssetFrameSource } from '@orchard/ui';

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

// Each shore cell contributes an opaque core and a smooth falloff. Near
// the old square boundary shorten the radius so even isolated reefs taper
// to zero before the stamps end. Reuse the small kernels across windows.
const kernels = new Map<number, Uint8Array>();
function shelfKernel(radius: number): Uint8Array {
  const cached = kernels.get(radius);
  if (cached) return cached;
  const side = radius * 2;
  const kernel = Uint8Array.from({ length: side * side }, (_, i) => {
    const distance = Math.hypot(i % side + 0.5 - radius, Math.floor(i / side) + 0.5 - radius);
    const t = Math.min(1, Math.max(0, (radius - distance) / (radius - 4)));
    return Math.round(255 * t * t * (3 - 2 * t));
  });
  kernels.set(radius, kernel);
  return kernel;
}

/** Grow deep water from the authored shoreline, including the small rock
 * islands. Cache per document/window, never per camera or animation tick. */
export function cinderwakeSeaField(records: MapObjectConnectionRecords): Uint8Array {
  const cached = fields.get(records);
  if (cached) return cached;
  const field = new Uint8Array(width * width);
  const coast = new Set(records.prefabs.filter(p => p.placements.some(
    v => v.assetName === 'tile_cf_cinder_flow_shelf',
  )).map(p => p.id));
  for (const object of records.objects) {
    if (!object.enabled || !coast.has(object.prefabId) || !object.id.startsWith('summit-')) continue;
    const cx = (object.tileX - minX) * 2 + 1, cy = (object.tileY - minY) * 2 + 1;
    const radius = Math.min(24, cx - 1, cy - 1, width - cx - 1, width - cy - 1);
    if (radius <= 4) continue;
    const kernel = shelfKernel(radius);
    let i = 0;
    for (let y = cy - radius; y < cy + radius; y++) {
      for (let x = cx - radius; x < cx + radius; x++) {
        const index = y * width + x;
        field[index] = Math.max(field[index]!, kernel[i++]!);
      }
    }
  }
  fields.set(records, field);
  return field;
}

export function drawCinderwakeSea(
  field: Uint8Array, context: CanvasRenderingContext2D, source: AssetFrameSource, size: number,
  worldX: number, worldY: number, left: number, top: number, scale: number,
): void {
  const sx = (worldX + left) / 8 - minX * 2;
  const sy = (worldY + top) / 8 - minY * 2;
  if (sx < 0 || sy < 0 || sx + size / 8 > width || sy + size / 8 > width) {
    context.drawImage(source.image, source.x, source.y, size, size, left * scale, top * scale, size * scale, size * scale);
    return;
  }
  const alpha = context.globalAlpha;
  const step = scale >= 0.5 ? 8 : 16;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const opacity = field[(sy + y / 8) * width + sx + x / 8]! / 255;
      if (opacity === 0) continue;
      context.globalAlpha = alpha * opacity;
      context.drawImage(source.image, source.x + x, source.y + y, step, step,
        (left + x) * scale, (top + y) * scale, step * scale, step * scale);
    }
  }
  context.globalAlpha = alpha;
}
