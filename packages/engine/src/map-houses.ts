/** Draws the houses of a map that are painted tile by tile (sim: map-houses.ts, house-set.ts). Each tile of a house is a
 * map object, but its pictures follow from the whole house, so they are drawn here and not with the other objects. */
import { HOUSE_LAYERS } from '@orchard/sim/house-set';
import { authoredMapContentPainterTie } from '@orchard/sim/map-object-records';
import { mapHouses, type MapHousePiece } from '@orchard/sim/map-houses';
import { streetlampState } from '@orchard/sim/streetlamp';
import { selectAtlasFrame, type AtlasFrame, type LoadedAsset } from '@orchard/ui';
import { outsideWorldCircle } from './camera.js';
import { createFrameLightOccluder, type LightSpriteOccluder } from './light-occlusion.js';
import type { MapObjectRecords, MapObjectRenderOptions } from './map-object-presentation.js';
import type { ActorCover } from './player-cover.js';
import { wetSkinsOf } from './wet-skins.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';

/** A sheet by its name, or null while it is on its way. */
export type HouseSheets = (assetName: string) => LoadedAsset | null;

/** Every sheet that the houses of these records need. */
export const mapHouseSheets = (records: MapObjectRecords): ReadonlySet<string> => new Set(mapHouses(records).pieces.map(piece => piece.sheet));

const frameOf = (asset: LoadedAsset, piece: MapHousePiece, night: boolean): AtlasFrame | null => (
  selectAtlasFrame(asset.metadata, night ? piece.shine ?? 'base' : 'base', piece.frame));

/** Puts every picture of the houses into the queue. All pictures of one row share the foot line of that row; which of them
 * lies over the other is said by their place in the list. */
export function enqueueMapHouses(records: MapObjectRecords, options: MapObjectRenderOptions, sheets: HouseSheets): number {
  const topology = options.connectionDocument ?? records, { pieces } = mapHouses(topology);
  if (pieces.length === 0) return 0;
  // An editor hands over only the objects it wants to see, and the whole map beside them.
  const wanted = topology === records ? null : new Set(records.objects.map(object => object.id));
  const night = streetlampState('{}', options.calendarTick ?? 0n).lit, { context, cameraX, cameraY, scale, viewport, projectionAt, visibleCircle: circle } = options, ties = new Map<string, string>();
  let count = 0;
  for (const [order, piece] of pieces.entries()) {
    if (wanted !== null && !wanted.has(piece.objectId)) continue;
    if (options.includeObject && !options.includeObject({ id: piece.objectId, layer: piece.objectLayer })) continue;
    const worldX = piece.tileX * 16 + 8, worldFootY = (piece.tileY + 1) * 16;
    // A sheet is asked for as soon as its house is in the records, before it comes into view.
    const asset = sheets(piece.sheet), frame = asset === null ? null : frameOf(asset, piece, night);
    if (asset === null || frame === null) continue;
    const left = worldX + (piece.shift ?? 0) - asset.anchor[0], top = worldFootY - piece.up - asset.anchor[1];
    const misses = (projection: number): boolean => viewport !== undefined && ((left - cameraX) * scale >= viewport.width || (left + frame.width - cameraX) * scale <= 0
      || (top - projection - cameraY) * scale >= viewport.height || (top + frame.height - projection - cameraY) * scale <= 0);
    if (viewport === undefined ? !options.visible(worldX, worldFootY) : projectionAt !== undefined && misses(projectionAt(worldX, worldFootY))) continue;
    if (circle && projectionAt) { const projection = projectionAt(worldX, worldFootY); if (outsideWorldCircle(circle, left, top - projection, left + frame.width, top + frame.height - projection)) continue; }
    let tie = ties.get(piece.objectLayer); if (tie === undefined) { tie = authoredMapContentPainterTie(records, piece.objectLayer, 'object', 'painted-house'); ties.set(piece.objectLayer, tie); }
    options.enqueue(worldX, worldFootY, {
      footY: worldFootY, depthPhase: 'entity', tie: `${tie}:${String(order).padStart(6, '0')}`,
      cover: (): ActorCover => ({ asset, frame, left, top, scale: 1 }),
      ...(viewport !== undefined && projectionAt === undefined ? { visibleAtProjection: (projection: number) => !misses(projection) } : {}),
      draw: () => {
        const source = worldAssetFrameSource(context, asset, frame, undefined, true)!;
        const x = Math.round((worldX - cameraX) * scale) + (left - worldX) * scale, y = Math.round((worldFootY - cameraY) * scale) + (top - worldFootY) * scale;
        context.drawImage(source.image, source.x, source.y, frame.width, frame.height, x, y, frame.width * scale, frame.height * scale);
        wetSkinsOf(context)?.draw(context, asset, frame, x, y, scale, piece.tileX * 911 + piece.tileY * 13 + piece.up);
      },
    });
    count += 1;
  }
  return count;
}

const byObject = new WeakMap<readonly MapHousePiece[], ReadonlyMap<string, readonly MapHousePiece[]>>();
/** The outline of one tile of a house, wall and roof together, measured from the bottom middle of the tile: what light and
 * sun meet. Null for windows and all else that lies on a wall, and for objects that belong to no house. */
export function mapHouseShape(records: MapObjectRecords, objectId: string, sheets: HouseSheets): LightSpriteOccluder | null {
  const { pieces } = mapHouses(records); let index = byObject.get(pieces);
  if (index === undefined) {
    const lists = new Map<string, MapHousePiece[]>();
    for (const piece of pieces) if (piece.layer !== HOUSE_LAYERS.patch && (piece.part === undefined || piece.layer === HOUSE_LAYERS.standing)) { const list = lists.get(piece.objectId); if (list === undefined) lists.set(piece.objectId, [piece]); else list.push(piece); }
    index = lists; byObject.set(pieces, index);
  }
  const shapes: LightSpriteOccluder[] = [];
  for (const piece of index.get(objectId) ?? []) {
    const asset = sheets(piece.sheet), frame = asset === null ? null : frameOf(asset, piece, false), shape = asset === null || frame === null ? null : createFrameLightOccluder(asset, frame, piece.shift ?? 0, -piece.up);
    if (shape !== null) shapes.push(shape);
  }
  if (shapes.length < 2) return shapes[0] ?? null;
  const left = Math.min(...shapes.map(shape => shape.left)), top = Math.min(...shapes.map(shape => shape.top)), width = Math.max(...shapes.map(shape => shape.left + shape.width)) - left, height = Math.max(...shapes.map(shape => shape.top + shape.height)) - top, opaque = new Uint8Array(width * height);
  for (const shape of shapes) for (let y = 0; y < shape.height; y += 1) for (let x = 0; x < shape.width; x += 1) if (shape.opaque[y * shape.width + x] !== 0) opaque[(y + shape.top - top) * width + x + shape.left - left] = 1;
  return { left, top, width, height, opaque };
}
