/** Authored map-object presentation: sprite draws, point lights and light
 * occluders for placed prefab objects.
 *
 * Everything here reads plain object records (objects, the prefab revisions
 * they refer to, and the layer stack) rather than a whole map document, so the
 * same presentation can later be fed from chunk records. Terrain is sampled
 * through an injected sampler for the same reason.
 *
 * Import boundary: this module must not import the island generator, the map
 * compiler, the map document module, `terrain.ts` or `live-map-runtime.ts`,
 * and must not take values from the `@orchard/sim` barrel (which re-exports
 * the generator). `map-object-presentation.test.ts` enforces this. The
 * document-based API in `live-map-runtime.ts` is a thin adapter over this. */
import { outsideWorldCircle, type VisibleWorldCircle } from './camera.js';
import type {
  ContentRegistry,
  MapContentLayerDefinition,
  MapObjectInstance,
  MapPoint,
  MapPrefabDocumentV2,
  MapStampVisual,
  ObjectContentDefinition,
  ResolvedObjectAppearance,
  ResolvedObjectLight,
  StateValues,
} from '@orchard/sim';
import { resolveObjectLight } from '@orchard/sim/behaviour/data-graph';
import { connectedObjectIsTall, mapObjectConnectionMasks, type MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import { NATURAL_OBJECT_ASSET_ALIASES } from '@orchard/sim/content/natural-object';
import { resolveObjectDefinitionAppearance } from '@orchard/sim/content/object-archetype';
import { HOUSE_STOREY } from '@orchard/sim/house-set';
import { mapHouses } from '@orchard/sim/map-houses';
import { authoredMapContentPainterTie, mapObjectCollisionCells, mapObjectPrefab } from '@orchard/sim/map-object-records';
import { objectBounds } from '@orchard/sim/object-bounds';
import { resolveObjectAppearance } from '@orchard/sim/object-presentation';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { standIn } from '@orchard/sim/hiding-places';
import { isClockLampAsset, STREETLAMP_ASSET, streetlampState } from '@orchard/sim/streetlamp';
import { TOWN_BELL } from './town-bell.js';
import { VILLAGE_SAW } from './village-saw.js';
import { litHouseLightComponents, litHousePicture, windowHour } from './window-lights.js';
import { emissiveFrameSpans, loadGeneratedAsset, selectAtlasFrame, type AssetFrameSource, type AtlasFrame, type LoadedAsset } from '@orchard/ui';
import { isCinderwakeShore, cinderwakeSeaField, cinderwakeSeaSize, drawCinderwakeSea } from './cinderwake-sea.js';
import { cinderwakeTerrainOverrideSource, isCinderwakeBridgePost } from './cinderwake-terrain.js';
import { columnFrame, connectedObjectPicture, drawConnectedObject, preloadConnectedObjectArt, slantColumns, type PictureColumn } from './connected-objects.js';
import { tileFrame } from './tile-frame.js';
import { groundSpriteSource, hasGroundSpriteSource } from './ground-light-source.js';
import type { ActorCover } from './player-cover.js';
import { createFrameLightOccluder, type LightTrunkOccluder } from './light-occlusion.js';
import { placeablePointLight } from './light-sources.js';
import type { PointLight } from './lighting.js';
import { enqueueMapHouses, mapHouseShape, mapHouseSheets } from './map-houses.js';
import { mapShadowContacts } from './map-shadow-contacts.js';
import { highFires } from './high-fires.js';
import { receiverFrameSource } from './receiver-frame-source.js';
import type { WorldDepthItem } from './renderer.js';
import type { MapPiece } from './deck-view.js';
import { wetSkinsOf } from './wet-skins.js';
import { TransformedLightSpriteCache } from './transformed-light-sprite.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';

/** The records map-object presentation reads. A whole `MapDocumentV3`
 * satisfies this structurally; chunk records can supply the same lists.
 * Retained caches (layer ranks, connection topology, shadow casters) are keyed
 * by the identity of this object, so pass the same object for one revision.
 * From `MapObjectConnectionRecords`: `id` (scopes connected-object topology),
 * `prefabs` (the revisions objects refer to) and `objects` (document order). */
export interface MapObjectRecords extends MapObjectConnectionRecords {
  /** Persisted layer stack; ranks the final painter tie-break. */
  readonly layers: readonly Pick<MapContentLayerDefinition, 'id' | 'order'>[];
}

/** Terrain queries light occluders need. `TerrainArray` is sampled by the
 * adapter in `live-map-runtime.ts`; a chunk window can supply its own. */
export interface MapObjectTerrainSampler<Terrain> {
  readonly elevationAtWorldFoot: (terrain: Terrain, worldX: number, worldFootY: number) => number;
  readonly projectedDepthAtFoot: (terrain: Terrain, worldX: number, worldFootY: number) => number;
  readonly projectedElevationAtFoot: (terrain: Terrain, worldX: number, worldFootY: number) => number;
  readonly projectedSortOffset: (elevation: number) => number;
}

/** Any terrain whose revision is tracked by a version number. */
export interface MapObjectTerrain {
  readonly version: number;
}

const assets = new Map<string, LoadedAsset>();
const pendingAssets = new Map<string, Promise<void>>();
let assetReadinessRevision = 0;

/** Changes only when a native map sprite becomes available. Consumers that
 * retain alpha-derived lighting must include this in their invalidation key.
 * This is first-load readiness, not atlas hot-replacement tracking. Failed
 * requests retain the loader's existing page-reload recovery policy. */
export function mapObjectAssetReadinessRevision(): number {
  return assetReadinessRevision;
}

function requestAsset(assetName: string): Promise<void> {
  const existing = pendingAssets.get(assetName);
  if (existing !== undefined) return existing;
  if (assets.has(assetName)) return Promise.resolve();
  const pending = loadGeneratedAsset(assetName, 'summer')
    .then((asset) => {
      assets.set(assetName, asset);
      assetReadinessRevision += 1;
    })
    .catch((error: unknown) => { console.warn(`Live map object asset failed: ${assetName}`, error); });
  pendingAssets.set(assetName, pending);
  return pending;
}

function loadedAsset(assetName: string): LoadedAsset | null {
  const existing = assets.get(assetName);
  if (existing !== undefined) return existing;
  void requestAsset(assetName);
  return null;
}

/** Resolves the generated sprite sheets referenced by a map before an
 * invalidation-driven editor render. Gameplay can keep using lazy lookup;
 * Studio awaits this promise and requests one repaint when the assets land. */
export async function preloadMapObjectAssets(records: MapObjectRecords): Promise<void> {
  const assetNames = new Set<string>();
  for (const object of records.objects) {
    const prefab = mapObjectPrefab(records, object);
    if (prefab === null) continue;
    for (const placement of prefab.placements) assetNames.add(resolveObjectAppearance(placement,prefab.presentation,object.state).placement.assetName);
  }
  for (const sheet of mapHouseSheets(records)) assetNames.add(sheet);
  const families=new Set([...mapObjectConnectionMasks(records).values()].map(entry=>entry.family));
  await Promise.all([...assetNames].map(requestAsset).concat([...families].map(family=>preloadConnectedObjectArt(family).catch(()=>undefined))));
}

const readyRecords = new WeakSet<MapObjectRecords>();

export function mapObjectAssetsReady(records: MapObjectRecords): boolean {
  if (readyRecords.has(records)) return true;
  for (const object of records.objects) {
    const prefab = mapObjectPrefab(records, object);
    if (prefab === null) continue;
    for (const placement of prefab.placements) {
      if (!assets.has(resolveObjectAppearance(placement,prefab.presentation,object.state).placement.assetName)) return false;
    }
  }
  for (const sheet of mapHouseSheets(records)) if (!assets.has(sheet)) return false;
  readyRecords.add(records);
  return true;
}

function visualFrame(asset: LoadedAsset, visual: MapStampVisual, timeMs: number): AtlasFrame | null {
  if (visual.kind !== 'animation') return selectAtlasFrame(asset.metadata, visual.name, visual.frameIndex);
  const frames = asset.metadata.animations[visual.name] ?? [];
  if (frames.length === 0) return null;
  const fps = asset.metadata.animationMeta?.[visual.name]?.fps ?? 6;
  return frames[Math.floor(timeMs * fps / 1_000) % frames.length] ?? frames[0] ?? null;
}

/** A piece at rest: its own picture for that, or else the first one of its movement. */
const restingFrame = (asset: LoadedAsset, visual: MapStampVisual): AtlasFrame | null =>
  selectAtlasFrame(asset.metadata, VILLAGE_SAW.resting) ?? visualFrame(asset, visual, 0);

function transformedDelta(
  tileX: number,
  tileY: number,
  prefab: MapPrefabDocumentV2,
  object: MapObjectInstance,
): MapPoint {
  let deltaX = tileX - prefab.pivot.tileX;
  const deltaY = tileY - prefab.pivot.tileY;
  if (object.flipX) deltaX = -deltaX;
  const transformed = object.quarterTurns === 0 ? { tileX: deltaX, tileY: deltaY }
    : object.quarterTurns === 1 ? { tileX: -deltaY, tileY: deltaX }
      : object.quarterTurns === 2 ? { tileX: -deltaX, tileY: -deltaY }
        : { tileX: deltaY, tileY: -deltaX };
  const objectScale = object.scale ?? 1;
  return { tileX: transformed.tileX * objectScale, tileY: transformed.tileY * objectScale };
}

export interface MapObjectRenderOptions {
  /** Size in canvas coordinates, after applying the gameplay scale. */
  readonly viewport?: { readonly width: number; readonly height: number };
  /** Projected world-space disc. Only the sprite is culled, never its light or shadow. */
  readonly visibleCircle?: VisibleWorldCircle;
  /** Optional padded world-space bounds matching `visible`, enabling spatial
   * bucket lookup instead of scanning every stamp in `records`. */
  readonly visibleBounds?: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
  /** Optional terrain vertical projection (world pixels) at a stamp's foot.
   * When paired with `viewport`, stamps whose projected destination misses the
   * viewport are culled before `enqueue`, while huge sprite overhangs reaching
   * the viewport remain included even if their foot lies outside `visible`. */
  readonly projectionAt?: (worldX: number, worldFootY: number) => number;
  /** Optional min/max terrain projection range (world pixels) across the active
   * terrain, used to bound spatial lookup for overhanging sprites. */
  readonly projectionRange?: { readonly min: number; readonly max: number };
  readonly contentRegistry?: ContentRegistry;
  /** Full topology source when the caller culls visible objects. */
  readonly connectionDocument?: MapObjectConnectionRecords;
  /** Gameplay draws authoritative placeables; editor/offline previews use auto. */
  readonly materializedStreetlamps?: boolean;
  readonly calendarTick?: bigint;
  /** The picture of the town's bell while it swings (town-bell.ts); without one it hangs still. */
  readonly bellPicture?: number | null;
  /** A piece that moves, but not now: the sawmill of the village while nobody works there (village-saw.ts). Asked only for moving pieces in sight. */
  readonly standsStill?: (assetName: string, tileX: number, tileY: number) => boolean;
  readonly context: CanvasRenderingContext2D;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly scale: number;
  readonly timeMs: number;
  readonly visible: (worldX: number, worldY: number) => boolean;
  /** Optional per-object filter (e.g. layer visibility or live replacements) so callers can pass the original cached `records` object. */
  readonly includeObject?: (object: Pick<MapObjectInstance, 'id' | 'layer'>) => boolean;
  /** Objects of the map that something else shows now. */
  readonly replaced?: (assetName: string, tileX: number, tileY: number, frame: number) => boolean;
  /** The ground has a painted sea here: water that was laid out in stamps stays away. */
  readonly seaPainted?: (tileX: number, tileY: number) => boolean;
  readonly enqueue: (worldX: number, worldFootY: number, item: WorldDepthItem, piece?: MapPiece) => void;
  /** How far a thing of this height is lifted that stands on a deck there (deck-view.ts); undefined on the ground. */
  readonly deckLift?: ((elevation: number, worldX: number, worldFootY: number) => number | undefined) | undefined;
}

const SPATIAL_CELL_PIXELS = 256;
const SPATIAL_CELL_BIAS = 0x100000;
const SPATIAL_CELL_STRIDE = 0x200000;
function spatialCellKey(cellX: number, cellY: number): number {
  return (cellY + SPATIAL_CELL_BIAS) * SPATIAL_CELL_STRIDE + (cellX + SPATIAL_CELL_BIAS);
}

// Resolve authored state and transforms once per immutable map/window. Keep
// clocks, asset readiness, connections and camera-dependent work per frame.
interface DrawStamp {
  tie?: string;
  fixed?: StampFrame;
  readonly order: number;
  readonly object: MapObjectInstance;
  readonly appearance: ReturnType<typeof resolveObjectAppearance>;
  readonly worldX: number;
  readonly worldFootY: number;
}
interface StampSpatialIndex {
  readonly stamps: readonly DrawStamp[];
  readonly cells: ReadonlyMap<number, readonly DrawStamp[]>;
  readonly minCellX: number;
  readonly maxCellX: number;
  readonly minCellY: number;
  readonly maxCellY: number;
  readiness: number;
  maxExtentLeft: number;
  maxExtentRight: number;
  maxExtentUp: number;
  maxExtentDown: number;
}
const stampIndexes = new WeakMap<MapObjectRecords, StampSpatialIndex>();

// Both revisions are immutable. Keep only a boolean for stamps actually drawn,
// without keeping a retired registry or a discarded map window alive.
const receiverFlags = new WeakMap<ContentRegistry, WeakMap<DrawStamp, boolean>>();
function registryReceiverFlags(registry: ContentRegistry): WeakMap<DrawStamp, boolean> {
  let flags = receiverFlags.get(registry);
  if (!flags) {
    flags = new WeakMap();
    receiverFlags.set(registry, flags);
  }
  return flags;
}
function stampReceivesGlobal(
  stamp: DrawStamp,
  registry: ContentRegistry | undefined,
  flags: WeakMap<DrawStamp, boolean> | undefined,
): boolean {
  if (!registry || !flags) return true;
  const cached = flags.get(stamp);
  if (cached !== undefined) return cached;
  const { placement } = stamp.appearance;
  const receives = boundMapAppearance(registry, placement.assetName, placement.visual.name, stamp.object.state)
    ?.appearance.lighting.receivesGlobal ?? true;
  flags.set(stamp, receives);
  return receives;
}

function rotateQuarter(x: number, y: number, turns: number): readonly [number, number] {
  return turns === 0 ? [x, y] : turns === 1 ? [-y, x] : turns === 2 ? [-x, -y] : [y, -x];
}

function stampBasis(
  object: MapObjectInstance,
  placement: DrawStamp['appearance']['placement'],
  objectScale: number,
): readonly [number, number, number, number] {
  const vector = (x: number, y: number): readonly [number, number] => {
    const [px, py] = rotateQuarter(placement.flipX ? -x : x, y, placement.quarterTurns);
    return rotateQuarter(px * (object.flipX ? -objectScale : objectScale), py * objectScale, object.quarterTurns);
  };
  const [a, b] = vector(1, 0);
  const [c, d] = vector(0, 1);
  return [a, b, c, d];
}

function transformedLocalBounds(
  object: MapObjectInstance,
  placement: DrawStamp['appearance']['placement'],
  asset: LoadedAsset,
  drawWidth: number,
  drawHeight: number,
  groundTopOffset: number,
  objectScale: number,
  aligned: boolean,
): { readonly minLocalX: number; readonly maxLocalX: number; readonly minLocalY: number; readonly maxLocalY: number } {
  const x0 = -asset.anchor[0];
  const x1 = drawWidth - asset.anchor[0];
  const y0 = -asset.anchor[1] + groundTopOffset;
  const y1 = drawHeight - asset.anchor[1] + groundTopOffset;
  if (aligned) return { minLocalX: x0, maxLocalX: x1, minLocalY: y0, maxLocalY: y1 };
  const [a, b, c, d] = stampBasis(object, placement, objectScale);
  return {
    minLocalX: Math.min(a * x0, a * x1) + Math.min(c * y0, c * y1),
    maxLocalX: Math.max(a * x0, a * x1) + Math.max(c * y0, c * y1),
    minLocalY: Math.min(b * x0, b * x1) + Math.min(d * y0, d * y1),
    maxLocalY: Math.max(b * x0, b * x1) + Math.max(d * y0, d * y1),
  };
}

function updateStampExtents(index: StampSpatialIndex): void {
  if (index.readiness === assetReadinessRevision) return;
  let maxLeft = 64;
  let maxRight = 64;
  let maxUp = 64;
  let maxDown = 64;
  for (const stamp of index.stamps) {
    const { object, appearance } = stamp;
    const { placement } = appearance;
    const asset = assets.get(placement.assetName);
    if (asset === undefined) continue;
    const objectScale = (object.scale ?? 1) * appearance.scalePermille / 1000;
    const aligned = objectScale === 1 && !object.flipX && !placement.flipX
      && object.quarterTurns === 0 && placement.quarterTurns === 0;
    const visual = placement.visual;
    // Both drawings of a lamp, and of a house whose windows are lit in the evening.
    const lamp = isClockLampAsset(placement.assetName) || litHousePicture(placement.assetName, 12) !== null;
    const frames: AtlasFrame[] = [];
    if (lamp) {
      const base = selectAtlasFrame(asset.metadata, 'base', visual.frameIndex);
      const on = selectAtlasFrame(asset.metadata, 'on', visual.frameIndex);
      if (base) frames.push(base);
      if (on) frames.push(on);
    } else if (visual.kind === 'animation') {
      for (const frame of asset.metadata.animations[visual.name] ?? []) frames.push(frame);
    } else {
      const frame = selectAtlasFrame(asset.metadata, visual.name, visual.frameIndex);
      if (frame) frames.push(frame);
    }
    for (const frame of frames) {
      const groundTopOffset = object.layer === 'ground' && asset.name.startsWith('tile_')
        && frame.width === 16 && frame.height === 16 ? asset.anchor[1] - 16 : 0;
      const seaSize = object.layer === 'ground' && object.id.startsWith('summit-') && visual.kind === 'variant'
        ? cinderwakeSeaSize(asset.name, visual.frameIndex) : 0;
      const bounds = transformedLocalBounds(
        object, placement, asset, seaSize || frame.width, seaSize || frame.height,
        groundTopOffset, objectScale, aligned,
      );
      if (-bounds.minLocalX > maxLeft) maxLeft = -bounds.minLocalX;
      if (bounds.maxLocalX > maxRight) maxRight = bounds.maxLocalX;
      if (-bounds.minLocalY > maxUp) maxUp = -bounds.minLocalY;
      if (bounds.maxLocalY > maxDown) maxDown = bounds.maxLocalY;
    }
  }
  index.maxExtentLeft = maxLeft;
  index.maxExtentRight = maxRight;
  index.maxExtentUp = maxUp;
  index.maxExtentDown = maxDown;
  index.readiness = assetReadinessRevision;
}

function stampSpatialIndex(records: MapObjectRecords): StampSpatialIndex {
  const cached = stampIndexes.get(records);
  if (cached) return cached;
  const stamps: DrawStamp[] = [];
  const cells = new Map<number, DrawStamp[]>();
  let minCellX = Number.POSITIVE_INFINITY;
  let maxCellX = Number.NEGATIVE_INFINITY;
  let minCellY = Number.POSITIVE_INFINITY;
  let maxCellY = Number.NEGATIVE_INFINITY;
  const houses = mapHouses(records);
  for (const object of records.objects) {
    // A painted house is drawn as a whole (map-houses.ts).
    if (!object.enabled || houses.tiles.has(object.id) || houses.parts.has(object.id)) continue;
    const prefab = mapObjectPrefab(records, object);
    if (!prefab) continue;
    for (const original of prefab.placements) {
      const appearance = resolveObjectAppearance(original, prefab.presentation, object.state);
      const { placement } = appearance;
      const delta = transformedDelta(placement.tileX, placement.tileY, prefab, object);
      // Preserve look-ahead loading even for stamps outside this frame.
      if (!assets.has(placement.assetName)) void requestAsset(placement.assetName);
      const worldX = (object.tileX + delta.tileX) * 16 + 8;
      const worldFootY = (object.tileY + delta.tileY + 1) * 16;
      const stamp: DrawStamp = { order: stamps.length, object, appearance, worldX, worldFootY };
      stamps.push(stamp);
      const cellX = Math.floor(worldX / SPATIAL_CELL_PIXELS);
      const cellY = Math.floor(worldFootY / SPATIAL_CELL_PIXELS);
      if (cellX < minCellX) minCellX = cellX;
      if (cellX > maxCellX) maxCellX = cellX;
      if (cellY < minCellY) minCellY = cellY;
      if (cellY > maxCellY) maxCellY = cellY;
      const key = spatialCellKey(cellX, cellY);
      let bucket = cells.get(key);
      if (bucket === undefined) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push(stamp);
    }
  }
  const index: StampSpatialIndex = {
    stamps,
    cells,
    minCellX,
    maxCellX,
    minCellY,
    maxCellY,
    readiness: -1,
    maxExtentLeft: 64,
    maxExtentRight: 64,
    maxExtentUp: 64,
    maxExtentDown: 64,
  };
  stampIndexes.set(records, index);
  return index;
}

function querySpatialBuckets<T extends { readonly order: number }>(
  all: readonly T[],
  cells: ReadonlyMap<number, readonly T[]>,
  minCellX: number,
  maxCellX: number,
  minCellY: number,
  maxCellY: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
): readonly T[] {
  if (all.length === 0) return all;
  const startX = Math.max(minCellX, Math.floor(left / SPATIAL_CELL_PIXELS));
  const endX = Math.min(maxCellX, Math.floor(right / SPATIAL_CELL_PIXELS));
  const startY = Math.max(minCellY, Math.floor(top / SPATIAL_CELL_PIXELS));
  const endY = Math.min(maxCellY, Math.floor(bottom / SPATIAL_CELL_PIXELS));
  if (startX > endX || startY > endY) return [];
  if (startX === minCellX && endX === maxCellX && startY === minCellY && endY === maxCellY) return all;
  let singleBucket: readonly T[] | null = null;
  let matched: T[] | null = null;
  let ordered = true;
  let lastOrder = -1;
  for (let cellY = startY; cellY <= endY; cellY += 1) {
    for (let cellX = startX; cellX <= endX; cellX += 1) {
      const bucket = cells.get(spatialCellKey(cellX, cellY));
      if (bucket === undefined) continue;
      if (singleBucket === null && matched === null) {
        singleBucket = bucket;
        lastOrder = bucket[bucket.length - 1]!.order;
        continue;
      }
      if (matched === null) {
        matched = singleBucket!.slice();
        singleBucket = null;
      }
      if (bucket[0]!.order < lastOrder) ordered = false;
      for (let i = 0; i < bucket.length; i += 1) matched.push(bucket[i]!);
      lastOrder = bucket[bucket.length - 1]!.order;
    }
  }
  if (singleBucket !== null) return singleBucket;
  if (matched === null) return [];
  if (!ordered) matched.sort((a, b) => a.order - b.order);
  return matched;
}

interface StampFrame {
  readonly asset: LoadedAsset;
  readonly frame: AtlasFrame;
  readonly groundTopOffset: number;
  readonly objectScale: number;
  readonly seaSize: number;
  readonly aligned: boolean;
  readonly minLocalX: number;
  readonly maxLocalX: number;
  readonly minLocalY: number;
  readonly maxLocalY: number;
}

function resolveStampFrame(stamp: DrawStamp, options: MapObjectRenderOptions): StampFrame | null {
  const { object, appearance } = stamp;
  const placement = appearance.placement;
  // Atlas assets are installed once per session. Retry missing sheets and
  // keep timed animations and calendar-driven streetlamps live.
  const asset = loadedAsset(placement.assetName);
  if (asset === null) return null;
  const windows = placement.visual.name !== 'base' ? null : litHousePicture(placement.assetName, windowHour(options.calendarTick ?? 0n), options.calendarTick ?? 0n);
  const lamp = windows === null && isClockLampAsset(placement.assetName);
  if (options.materializedStreetlamps && placement.assetName === STREETLAMP_ASSET) return null;
  const bell = placement.assetName === TOWN_BELL.asset, swing = bell ? options.bellPicture ?? null : null;
  const visual = swing !== null ? { ...placement.visual, kind: 'variant' as const, name: TOWN_BELL.ringing, frameIndex: swing } : windows !== null
    ? { ...placement.visual, name: windows }
    : lamp
      ? { ...placement.visual, name: streetlampState('{}', options.calendarTick ?? 0n).lit ? 'on' : 'base' }
      : placement.visual.kind === 'variant'
        ? { ...placement.visual, frameIndex: tileFrame(asset.name, placement.visual.frameIndex, object.tileX, object.tileY) } : placement.visual;
  const still = visual.kind === 'animation' && options.standsStill?.(placement.assetName, object.tileX, object.tileY) === true;
  const frame = still ? restingFrame(asset, visual) : visualFrame(asset, visual, options.timeMs);
  if (frame === null) return null;
  // Ground tile stamps cover their logical cell. Sprite feet anchors
  // otherwise shift native 16px tiles down one pixel and expose old ground.
  const groundTopOffset = object.layer === 'ground' && asset.name.startsWith('tile_')
    && frame.width === 16 && frame.height === 16 ? asset.anchor[1] - 16 : 0;
  const objectScale = (object.scale ?? 1)*appearance.scalePermille/1000;
  const seaSize = object.layer === 'ground' && object.id.startsWith('summit-') && visual.kind === 'variant'
    ? cinderwakeSeaSize(asset.name, visual.frameIndex) : 0;
  const aligned = objectScale === 1 && !object.flipX && !placement.flipX
    && object.quarterTurns === 0 && placement.quarterTurns === 0;
  const local = transformedLocalBounds(
    object, placement, asset, seaSize || frame.width, seaSize || frame.height,
    groundTopOffset, objectScale, aligned,
  );
  const result: StampFrame = {
    asset, frame, groundTopOffset, objectScale, seaSize, aligned,
    minLocalX: local.minLocalX, maxLocalX: local.maxLocalX,
    minLocalY: local.minLocalY, maxLocalY: local.maxLocalY,
  };
  if (!lamp && !bell && windows === null && visual.kind !== 'animation') stamp.fixed = result;
  return result;
}

export function enqueueMapObjects(
  records: MapObjectRecords | null,
  options: MapObjectRenderOptions,
): number {
  if (records === null) return 0;
  const index = stampSpatialIndex(records), houses = enqueueMapHouses(records, options, loadedAsset);
  if (index.stamps.length === 0) return houses;
  const connections = mapObjectConnectionMasks(options.connectionDocument ?? records);
  const flags = options.contentRegistry ? registryReceiverFlags(options.contentRegistry) : undefined;
  const { viewport, scale, projectionAt, visibleBounds } = options;
  const cullBeforeEnqueue = viewport !== undefined && projectionAt !== undefined;
  let candidates: readonly DrawStamp[];
  if (cullBeforeEnqueue) {
    updateStampExtents(index);
    const minProj = options.projectionRange?.min ?? 0;
    const maxProj = options.projectionRange?.max ?? 0;
    const invScale = 1 / scale;
    // Intersect before expanding for sprite overhang and elevation. Connected
    // tiles still use their padded neighbour bounds below.
    const circle = options.visibleCircle;
    const right = options.cameraX + viewport.width * invScale;
    const bottom = options.cameraY + viewport.height * invScale;
    let queryLeft = (circle ? Math.max(options.cameraX, circle.x - circle.radius) : options.cameraX)
      - index.maxExtentRight - 2;
    let queryRight = (circle ? Math.min(right, circle.x + circle.radius) : right)
      + index.maxExtentLeft + 2;
    let queryTop = (circle ? Math.max(options.cameraY, circle.y - circle.radius) : options.cameraY)
      - index.maxExtentDown + minProj - 2;
    let queryBottom = (circle ? Math.min(bottom, circle.y + circle.radius) : bottom)
      + index.maxExtentUp + maxProj + 2;
    if (visibleBounds !== undefined && connections.size > 0) {
      if (visibleBounds.left < queryLeft) queryLeft = visibleBounds.left;
      if (visibleBounds.right > queryRight) queryRight = visibleBounds.right;
      if (visibleBounds.top < queryTop) queryTop = visibleBounds.top;
      if (visibleBounds.bottom > queryBottom) queryBottom = visibleBounds.bottom;
    }
    candidates = querySpatialBuckets(
      index.stamps, index.cells, index.minCellX, index.maxCellX, index.minCellY, index.maxCellY,
      queryLeft, queryTop, queryRight, queryBottom,
    );
  } else if (visibleBounds !== undefined) {
    candidates = querySpatialBuckets(
      index.stamps, index.cells, index.minCellX, index.maxCellX, index.minCellY, index.maxCellY,
      visibleBounds.left, visibleBounds.top, visibleBounds.right, visibleBounds.bottom,
    );
  } else {
    candidates = index.stamps;
  }
  let count = houses;
  for (const stamp of candidates) {
    const { worldX, worldFootY, object } = stamp;
    if (options.includeObject && !options.includeObject(object)) continue;
    if (options.replaced?.(stamp.appearance.placement.assetName, object.tileX, object.tileY, stamp.appearance.placement.visual.frameIndex)) continue;
    const connection = connections.get(object.id);
    if (!cullBeforeEnqueue || connection !== undefined) {
      if (!options.visible(worldX, worldFootY)) continue;
    }
    const sprite = stamp.fixed ?? resolveStampFrame(stamp, options);
    if (sprite === null || ((sprite.seaSize > 0 || isCinderwakeShore(object.id, stamp.appearance.placement.assetName)) && options.seaPainted?.(object.tileX, object.tileY) === true)) continue;
    const screenX = Math.round((worldX - options.cameraX) * scale);
    const screenY = Math.round((worldFootY - options.cameraY) * scale);
    if (cullBeforeEnqueue && connection === undefined) {
      if (screenX + sprite.minLocalX * scale >= viewport.width
        || screenX + sprite.maxLocalX * scale <= 0) continue;
      const circle = options.visibleCircle;
      if (circle && (worldX + sprite.maxLocalX < circle.x - circle.radius
        || worldX + sprite.minLocalX > circle.x + circle.radius)) continue;
      const projection = options.deckLift?.(object.elevation, worldX, worldFootY) ?? projectionAt(worldX, worldFootY);
      const top = screenY + (sprite.minLocalY - projection) * scale;
      const bottom = screenY + (sprite.maxLocalY - projection) * scale;
      if (top >= viewport.height || bottom <= 0) continue;
      if (circle && outsideWorldCircle(circle,
        worldX + sprite.minLocalX, worldFootY + sprite.minLocalY - projection,
        worldX + sprite.maxLocalX, worldFootY + sprite.maxLocalY - projection,
      )) continue;
    }
    // The pier of a wall can carry a lamp, which burns by the same clock as any other.
    const joinedPicture = connection !== undefined && isClockLampAsset(stamp.appearance.placement.assetName)
      && streetlampState('{}', options.calendarTick ?? 0n).lit ? 'on' : 'base';
    const draw = (column?: PictureColumn) => {
      const { groundTopOffset, objectScale, seaSize, aligned } = sprite;
      const { placement } = stamp.appearance;
      // Planks lie flat and take the light of the ground, so they are drawn like every other flat piece, with the picture that fits their neighbours.
      const flat = connection !== undefined && object.layer === 'ground' ? connectedObjectPicture(connection.family, connection.mask, worldX, worldFootY) : null;
      const joined = flat && selectAtlasFrame(flat.asset.metadata, 'base', flat.frame);
      const asset = flat && joined ? flat.asset : sprite.asset, frame = joined ?? sprite.frame;
      if (connection && !joined && drawConnectedObject(options.context,connection.family,connection.mask,worldX,worldFootY,options.cameraX,options.cameraY,options.scale,undefined,joinedPicture,...(column ? [column] as const : []))) return;
      const flatLighting = hasGroundSpriteSource(options.context);
      // Upright receivers already carry their lighting in the source. Place
      // untransformed stamps directly in the caller's projected coordinates.
      // Sea masks and flat light callbacks still use sprite-local coordinates.
      const direct = !flatLighting && !seaSize && aligned;
      if (!direct) {
        options.context.save();
        options.context.translate(screenX, screenY);
        options.context.rotate(object.quarterTurns * Math.PI / 2);
        options.context.scale(object.flipX ? -objectScale : objectScale, objectScale);
        options.context.rotate(placement.quarterTurns * Math.PI / 2);
        options.context.scale(placement.flipX ? -1 : 1, 1);
      }
      let groundTransform:((source:AssetFrameSource)=>AssetFrameSource)|undefined;
      if (flatLighting && object.layer === 'ground') {
        const vector=(x:number,y:number):readonly[number,number]=>{
          const [px,py]=rotateQuarter(placement.flipX?-x:x,y,placement.quarterTurns);
          return rotateQuarter(px*(object.flipX?-objectScale:objectScale),py*objectScale,object.quarterTurns);
        };
        const [a,b]=vector(1,0),[c,d]=vector(0,1),[left,top]=vector(-asset.anchor[0],-asset.anchor[1]+groundTopOffset);
        groundTransform=original=>groundSpriteSource(options.context,original,worldX+left,worldFootY+top,{a,b,c,d});
      }
      const receivesGlobal = stampReceivesGlobal(stamp, options.contentRegistry, flags);
      const cinderwakeOverride = seaSize === 0
        ? cinderwakeTerrainOverrideSource(
          options.connectionDocument ?? records,
          asset.name,
          placement.visual.frameIndex,
          object.layer,
          object.id,
          Math.floor(worldX / 16),
          Math.floor((worldFootY - 1) / 16),
          (name) => assets.get(name),
        )
        : null;
      const source = cinderwakeOverride !== null
        ? (receivesGlobal
          ? receiverFrameSource(options.context, groundTransform ? groundTransform(cinderwakeOverride) : cinderwakeOverride)
          : cinderwakeOverride)
        : worldAssetFrameSource(options.context, asset, frame, receivesGlobal ? groundTransform : undefined, receivesGlobal)!;
      if (seaSize) {
        drawCinderwakeSea(cinderwakeSeaField(options.connectionDocument ?? records), options.context, source, seaSize, worldX, worldFootY,
          -asset.anchor[0], -asset.anchor[1] + groundTopOffset, options.scale,
          aligned ? { x: options.cameraX, y: options.cameraY, screenX, screenY } : undefined);
      } else options.context.drawImage(
        source.image,
        source.x,
        source.y,
        frame.width,
        frame.height,
        (direct ? screenX : 0) - asset.anchor[0] * options.scale,
        (direct ? screenY : 0) + (-asset.anchor[1] + groundTopOffset) * options.scale,
        frame.width * options.scale,
        frame.height * options.scale,
      );
      if (!seaSize) wetSkinsOf(options.context)?.draw(options.context, asset, frame, (direct ? screenX : 0) - asset.anchor[0] * options.scale, (direct ? screenY : 0) + (-asset.anchor[1] + groundTopOffset) * options.scale, options.scale, object.tileX * 911 + object.tileY * 13);
      if (!direct) options.context.restore();
    };
    const tie = stamp.tie ??= authoredMapContentPainterTie(
      records, object.layer, 'object', object.id, stamp.appearance.placement.id,
    );
    const depthPhase = object.layer === 'ground' ? 'surface' : 'entity';
    // What lies flat or on its side hides nobody, and a fence or hedge reaches to the waist, and who stands in a bush wants to be covered.
    // A tall wall does cover people, with the picture that it takes from its neighbours.
    const cover = connection !== undefined ? !connectedObjectIsTall(connection.family) ? undefined : (column?: PictureColumn): ActorCover | undefined => {
      const picture = connectedObjectPicture(connection.family, connection.mask, worldX, worldFootY);
      const frame = picture && selectAtlasFrame(picture.asset.metadata, joinedPicture, picture.frame);
      if (!frame) return undefined;
      const part = column === undefined ? { frame, shift: 0 } : columnFrame(picture.asset, frame, column);
      return part.frame.width > 0 ? { asset: picture.asset, frame: part.frame, left: worldX - picture.asset.anchor[0] + part.shift, top: worldFootY - picture.asset.anchor[1], scale: 1 } : undefined;
    } : depthPhase === 'surface' || standIn(sprite.asset.name) !== null || object.quarterTurns + stamp.appearance.placement.quarterTurns !== 0 ? undefined : (): ActorCover => ({
      asset: sprite.asset, frame: sprite.frame, left: worldX + sprite.minLocalX, top: worldFootY + sprite.minLocalY,
      scale: sprite.objectScale, flipX: object.flipX !== stamp.appearance.placement.flipX,
    });
    const piece: MapPiece | undefined = options.deckLift === undefined ? undefined : { elevation: object.elevation,
      left: worldX + sprite.minLocalX, right: worldX + sprite.maxLocalX, top: worldFootY + sprite.minLocalY, bottom: worldFootY + sprite.maxLocalY };
    const columns = connection && slantColumns(connection.mask);
    if (columns) {
      columns.forEach(([column, foot], index) => {
        options.enqueue(worldX, worldFootY, {
          footY: worldFootY, depthOffset: foot, depthPhase, tie: `${tie}:${index}`,
          ...(cover && { cover: () => (cover as (part?: PictureColumn) => ActorCover | undefined)(column) }), draw: () => { draw(column); },
        }, piece);
      });
      count += 1;
      continue;
    }
    // Two pieces on one row that overlap: the pier of a gate stands before the end of the wall.
    const front = connection === undefined && objectBounds(stamp.appearance.placement.assetName)?.front === true ? { depthOffset: 0.5 } : {};
    // The broad visibility margin admits tall sprites and raised ground.
    // Only skip the receiver pass when the actual destination misses the
    // viewport. Connected art can substitute a different frame and anchor.
    if (!cullBeforeEnqueue && viewport && sprite.aligned && !connection) {
      options.enqueue(worldX, worldFootY, {
        footY: worldFootY, ...front, depthPhase, tie, ...(cover && { cover }),
        visibleAtProjection: (projection: number) => {
          const left = screenX + sprite.minLocalX * scale;
          const top = screenY + (sprite.minLocalY - projection) * scale;
          return left < viewport.width && top < viewport.height &&
            screenX + sprite.maxLocalX * scale > 0 && screenY + (sprite.maxLocalY - projection) * scale > 0;
        },
        draw: () => { draw(); },
      }, piece);
    } else {
      options.enqueue(worldX, worldFootY, { footY: worldFootY, ...front, depthPhase, tie, ...(cover && { cover }), draw: () => { draw(); } }, piece);
    }
    count += 1;
  }
  return count;
}

/** Bind native map art to authored object semantics. Revisions own this cache;
 * animation choice is part of identity, so an unlit frame never borrows a lit
 * frame's emitter. Ambiguous matches remain unbound. */
interface BoundMapAppearance { readonly definition: ObjectContentDefinition; readonly appearance: ResolvedObjectAppearance; readonly state: StateValues }
const mapAppearanceBindings = new WeakMap<ContentRegistry, ReadonlyMap<string, BoundMapAppearance>>();
function boundMapAppearance(registry: ContentRegistry, assetName: string, visualName: string, state?: StateValues) {
  let bindings = mapAppearanceBindings.get(registry);
  if (bindings === undefined) {
    const candidates = new Map<string, BoundMapAppearance>();
    const ambiguous = new Set<string>();
    for (const definition of registry.objects.values()) {
      if (definition.retired === true) continue;
      const states = [definition.components.states?.lit?.type === 'bool' ? { lit: true } : {},
        ...(definition.components.overrides ?? []).map(o => o.when)];
      for (const [index, state] of states.entries()) {
        const appearance = resolveObjectDefinitionAppearance(definition, state);
        if (appearance.sprite === null) continue;
        const visual = index === 0 ? definition.components.sprite?.animationByState?.default ?? 'base' : appearance.sprite.animation;
        const assets = [appearance.sprite.asset, NATURAL_OBJECT_ASSET_ALIASES[appearance.sprite.asset]].filter((name): name is string => name !== undefined);
        for (const asset of assets) {
          const key = `${asset}/${visual}`;
          const previous = candidates.get(key);
          if (previous !== undefined && previous.definition.id !== definition.id
            && JSON.stringify(previous.appearance) !== JSON.stringify(appearance)) ambiguous.add(key);
          else if (previous === undefined) candidates.set(key, { definition, appearance, state });
        }
      }
    }
    for (const key of ambiguous) candidates.delete(key);
    bindings = candidates;
    mapAppearanceBindings.set(registry, bindings);
  }
  const binding = bindings.get(`${assetName}/${visualName}`) ?? null;
  if (binding === null || state === undefined) return binding;
  const declared = Object.fromEntries(Object.entries(state).filter(([key]) => binding.definition.components.states?.[key] !== undefined));
  return { ...binding, appearance: resolveObjectDefinitionAppearance(binding.definition, { ...binding.state, ...declared }) };
}
function isLavaAsset(asset: LoadedAsset): boolean {
  return asset.name === 'tile_cf_volcano_design_sheet' || asset.name === 'tile_cf_cinder_geology'
    || asset.name === 'prop_cf_cinder_lavafall_flow' || asset.name === 'prop_cf_cinder_flow_lavafall';
}

/** Lava art carries exact selected-frame emission masks. Explicit content
 * lights still take precedence. Sparse ground seeds keep a broad field bounded. */
function nativeLavaLight(asset:LoadedAsset,frame:AtlasFrame,ground:boolean):(ResolvedObjectLight & {offsetX?:number})|null {
  if (!isLavaAsset(asset)) return null;
  const spans=emissiveFrameSpans(asset,frame);if(!spans?.length)return null;
  let weightedX=0,weightedY=0,pixels=0;
  for(let i=0;i<spans.length;i+=3){const count=spans[i+2]!;weightedX+=(spans[i+1]!+count/2)*count;weightedY+=(spans[i]!+.5)*count;pixels+=count;}
  if(pixels===0||(ground&&pixels<128))return null;
  return {enabled:true,color:[251,107,29],radiusTiles:ground?5:4,profile:'steady',intensityPerMille:ground?450:700,
    // Asymmetric curtains can land half a tile off the placement axis.
    offsetX:asset.name==='prop_cf_cinder_flow_lavafall'?weightedX/pixels-asset.anchor[0]:0,
    offsetY:weightedY/pixels-asset.anchor[1]+(ground&&frame.height===16?asset.anchor[1]-16:0)};
}
/** Lights follow the same loaded native placements as the map renderer. */
/** `stands`: the foot and the height of a thing that is not at the height 0, which say whether it belongs to a deck. */
export interface MapObjectPointLight extends PointLight {readonly terrainContactX:number;readonly stands?:{readonly footY:number;readonly elevation:number}}
interface AnimatedVisual {
  readonly asset: LoadedAsset;
  readonly visual: MapStampVisual;
}
interface MapEmitter extends AnimatedVisual {
  readonly order: number;
  readonly component: (ResolvedObjectAppearance['light'] & { offsetX?: number; facing?: PointLight['facing'] }) | null;
  readonly ground: boolean;
  readonly schedule: 'always' | 'lamp' | 'window';
  readonly seed: bigint;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly placement: MapPrefabDocumentV2['placements'][number];
  readonly object: MapObjectInstance;
}
interface MapLightingIndex {
  readonly registry: ContentRegistry;
  readonly readiness: number;
  readonly emitters: MapEmitter[];
  readonly emitterCells: Map<number, MapEmitter[]>;
  minEmitterCellX: number;
  maxEmitterCellX: number;
  minEmitterCellY: number;
  maxEmitterCellY: number;
  maxEmitterReachPx: number;
  readonly animations: AnimatedVisual[];
  readonly casters: {
    readonly object: MapObjectInstance;
    readonly prefab: MapPrefabDocumentV2;
    readonly animations: AnimatedVisual[];
  }[];
}
let lightingIndexes = new WeakMap<MapObjectRecords, MapLightingIndex>();

/** Pixels south of the foot of a wall from where the lamp on it lights the ground: clear of the wall, which would keep the light to itself. */
const DOOR_LAMP_BEFORE_WALL = 6;

// Resolve the immutable part of each placement once per loaded window. Keep
// animation clocks, flicker and materialized streetlamp ownership live.
function mapLightingIndex(records: MapObjectRecords, registry: ContentRegistry): MapLightingIndex {
  const readiness = mapObjectAssetReadinessRevision();
  const previous = lightingIndexes.get(records);
  if (previous?.registry === registry && previous.readiness === readiness) return previous;

  const index: MapLightingIndex = {
    registry, readiness, emitters: [], emitterCells: new Map(),
    minEmitterCellX: Number.POSITIVE_INFINITY, maxEmitterCellX: Number.NEGATIVE_INFINITY,
    minEmitterCellY: Number.POSITIVE_INFINITY, maxEmitterCellY: Number.NEGATIVE_INFINITY,
    maxEmitterReachPx: 0, animations: [], casters: [],
  };
  const prefabs = new Map<string, MapPrefabDocumentV2>(), houses = mapHouses(records);
  for (const object of records.objects) {
    if (!object.enabled) continue;
    let prefab = prefabs.get(object.prefabId);
    if (prefab?.revision !== object.prefabRevision) {
      prefab = mapObjectPrefab(records, object) ?? undefined;
      if (!prefab) continue;
      prefabs.set(object.prefabId, prefab);
    }
    const ground = object.layer === 'ground';
    const firstAnimation = index.animations.length;
    for (const original of prefab.placements) {
      const { placement, scalePermille } = resolveObjectAppearance(original, prefab.presentation, object.state);
      const { visual, assetName } = placement;
      const asset = loadedAsset(assetName);
      if (!asset) continue;
      const binding = boundMapAppearance(registry, assetName, visual.name, object.state);
      const appearance = binding?.appearance;
      if (!ground && placement.layer !== 'ground' && visual.kind === 'animation') {
        const components = binding?.definition.components;
        const explicit = components?.lighting !== undefined || components?.overrides?.some(o => o.lighting !== undefined);
        const excluded = explicit ? appearance?.lighting.castsShadow === 'none' && !appearance.lighting.occludesLight
          : appearance?.light != null && !appearance.lighting.occludesLight;
        if (!excluded) index.animations.push({ asset, visual });
      }
      const windows = visual.name === 'base' ? litHouseLightComponents(assetName) : [];
      let component: MapEmitter['component'] = windows.length > 0 ? null : appearance?.light ?? null;
      if (windows.length === 0 && !component && (!isLavaAsset(asset) || (ground && (object.tileX % 4 !== 0 || object.tileY % 4 !== 0)))) continue;
      if (windows.length === 0 && visual.kind !== 'animation') {
        const frame = visualFrame(asset, visual, 0);
        if (!frame) continue;
        component ??= nativeLavaLight(asset, frame, ground);
        if (!component) continue;
      }
      let seed = 0n;
      for (const character of `${object.id}/${placement.id}`) seed = (seed * 31n + BigInt(character.charCodeAt(0))) & 0xffffffffffffffffn;
      const delta = transformedDelta(placement.tileX, placement.tileY, prefab, object);
      const part = houses.parts.get(object.id);
      const x = (object.tileX + delta.tileX) * 16 + 8 + (part?.shift ?? 0);
      const y = (object.tileY + delta.tileY + 1) * 16;
      // The lamp of a painted house hangs at the height of its storey.
      if (part !== undefined && component !== null) component = { ...component, offsetY: (component.offsetY ?? 0) - (part.storey - 1) * HOUSE_STOREY - part.raise };
      const scale = (object.scale ?? 1) * scalePermille / 1000;
      // Window lights, authored content lights and fires high on a tall building all share this emitter index.
      const own = component;
      const fires: readonly MapEmitter['component'][] = windows.length > 0
        ? windows
        : own === null ? [own]
          : [own, ...highFires(assetName).map(([offsetX, offsetY, radiusTiles]) => ({ ...own, offsetX, offsetY, radiusTiles })),
            // The house stands in the light of the lamp on its own wall. So a lamp on the ground floor shines a second time from just before the wall, and lights the way to the door.
            ...part?.storey === 1 && part.raise === 0 ? [{ ...own, offsetY: DOOR_LAMP_BEFORE_WALL }] : []];
      const schedule: MapEmitter['schedule'] = windows.length > 0
        ? 'window'
        : isClockLampAsset(assetName) ? 'lamp' : 'always';
      for (const [partIndex, lit] of fires.entries()) {
        const emitter: MapEmitter = {
          order: index.emitters.length,
          asset, visual, component: lit, ground, schedule,
          seed: seed + BigInt(partIndex), kind: binding?.definition.id ?? 'native.lava', placement, object,
          x, y, scale,
        };
        index.emitters.push(emitter);
        const cellX = Math.floor(x / SPATIAL_CELL_PIXELS);
        const cellY = Math.floor(y / SPATIAL_CELL_PIXELS);
        if (cellX < index.minEmitterCellX) index.minEmitterCellX = cellX;
        if (cellX > index.maxEmitterCellX) index.maxEmitterCellX = cellX;
        if (cellY < index.minEmitterCellY) index.minEmitterCellY = cellY;
        if (cellY > index.maxEmitterCellY) index.maxEmitterCellY = cellY;
        const key = spatialCellKey(cellX, cellY);
        let bucket = index.emitterCells.get(key);
        if (bucket === undefined) {
          bucket = [];
          index.emitterCells.set(key, bucket);
        }
        bucket.push(emitter);
        const radiusPx = ((lit?.radiusTiles ?? (ground ? 5 : 4)) + 1) * 16;
        const offsetPx = lit !== null
          ? Math.hypot(lit.offsetX ?? 0, lit.offsetY ?? 0) * scale
          : Math.max(asset.anchor[0], asset.anchor[1], 64) * scale;
        const reachPx = radiusPx + offsetPx + 16;
        if (reachPx > index.maxEmitterReachPx) index.maxEmitterReachPx = reachPx;
      }
    }
    // The walls of a bridge reach to the waist: the light of the lanterns on them falls over, and their shadow is part of the picture.
    if (!ground && !prefab.tags.includes('bridge')) index.casters.push({ object, prefab, animations: index.animations.slice(firstAnimation) });
  }
  lightingIndexes.set(records, index);
  return index;
}

function rotateLight(x: number, y: number, turns: number): readonly [number, number] {
  return turns === 0 ? [x, y] : turns === 1 ? [-y, x] : turns === 2 ? [-x, -y] : [y, -x];
}

export function mapObjectPointLights(
  records: MapObjectRecords | null,
  registry: ContentRegistry,
  authorityTick: bigint,
  materializedStreetlamps = false,
  visibleBounds?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  /** The time of day, which an administrator can move away from the authority clock. */
  calendarTick = authorityTick,
): MapObjectPointLight[] {
  if (!records) return [];
  const index = mapLightingIndex(records, registry);
  if (index.emitters.length === 0) return [];
  const candidates = visibleBounds === undefined
    ? index.emitters
    : querySpatialBuckets(
      index.emitters, index.emitterCells,
      index.minEmitterCellX, index.maxEmitterCellX,
      index.minEmitterCellY, index.maxEmitterCellY,
      visibleBounds.left - index.maxEmitterReachPx,
      visibleBounds.top - index.maxEmitterReachPx,
      visibleBounds.right + index.maxEmitterReachPx,
      visibleBounds.bottom + index.maxEmitterReachPx,
    );
  if (candidates.length === 0) return [];
  const lights: MapObjectPointLight[] = [];
  const timeMs = Number(authorityTick % 1_000_000n) * 50;
  const hour = windowHour(calendarTick);
  const lampsLit = streetlampState('{}', calendarTick).lit;
  for (const source of candidates) {
    if (source.schedule === 'window') {
      if (litHousePicture(source.placement.assetName, hour, calendarTick) !== 'on') continue;
    } else if (source.schedule === 'lamp' && (!lampsLit
      || (materializedStreetlamps && source.placement.assetName === STREETLAMP_ASSET))) continue;
    const { asset, visual, seed, kind, x, y, placement, object, scale } = source;
    let component = source.component;
    if (visual.kind === 'animation') {
      const frame = visualFrame(asset, visual, timeMs);
      if (!frame) continue;
      component ??= nativeLavaLight(asset, frame, source.ground);
    }
    if (!component) continue;
    const authored = resolveObjectLight(component, { lit: true });
    const light = placeablePointLight({ id: seed, kind, tileX: 0, tileY: 0 }, authorityTick, authored);
    if (!light) continue;
    const [px, py] = rotateLight((component.offsetX ?? 0) * (placement.flipX ? -1 : 1), authored.offsetY ?? 0, placement.quarterTurns);
    const [dx, dy] = rotateLight(px * (object.flipX ? -scale : scale), py * scale, object.quarterTurns);
    // A lamp lights what stands south of its foot. A lantern on the far wall of a bridge hangs over the way, and lights the near wall too.
    const from = placement.assetName.startsWith('prop_bridge_lantern_') ? y + dy : y;
    lights.push({
      ...light,
      ...(component.facing === undefined ? {} : { facing: component.facing }),
      worldX: x + dx, worldY: y + dy, receiverDirectionWorldY: from, terrainContactX: x, ...(object.elevation !== 0 && { stands: { footY: y, elevation: object.elevation } }),
    });
  }
  return lights;
}

const mapShadowMaskCache=new TransformedLightSpriteCache();
interface RetainedMapShadows {
  readonly terrain:MapObjectTerrain;
  readonly terrainVersion:number;
  readonly sampler:MapObjectTerrainSampler<never>;
  readonly registry:ContentRegistry;
  readonly readiness:number;
  readonly objects:Map<MapObjectInstance,{readonly frameKey:string;readonly casters:readonly LightTrunkOccluder[]}>;
}
let retainedMapShadows=new WeakMap<MapObjectRecords,RetainedMapShadows>();


/** Release retained lighting data when switching to Basic or tearing down the world. */
export function clearMapObjectShadowCaches():void{
  mapShadowMaskCache.clear();
  lightingIndexes = new WeakMap();
  shadowFrameKeys = new WeakMap();
  retainedMapShadows=new WeakMap();
}

/** Collects every loaded authored visual, without viewport-anchor culling.
 * `timeMs` must match the visible animation clock when retaining this result. */
export function mapObjectLightOccluders<Terrain extends MapObjectTerrain>(records:MapObjectRecords|null,terrain:Terrain,sampler:MapObjectTerrainSampler<Terrain>,registry:ContentRegistry,timeMs:number):LightTrunkOccluder[]{
  if(!records)return [];
  let retained=retainedMapShadows.get(records);
  const readiness=mapObjectAssetReadinessRevision();
  if(!retained||retained.terrain!==terrain||retained.terrainVersion!==terrain.version
    ||retained.sampler!==sampler||retained.registry!==registry||retained.readiness!==readiness){
    retained={terrain,terrainVersion:terrain.version,sampler,registry,readiness,objects:new Map()};
    retainedMapShadows.set(records,retained);
  }
  const result:LightTrunkOccluder[]=[],houses=mapHouses(records);
  for (const { object, prefab, animations } of mapLightingIndex(records, registry).casters) {
    const frameKey = animations.length === 0 ? '' : animations.map(animation => shadowFrameKey(animation, timeMs)).join(':');
    const previous=retained.objects.get(object);
    if(previous?.frameKey===frameKey){result.push(...previous.casters);continue;}
    const objectStart=result.length;
    const visuals=[];
    const house=houses.tiles.has(object.id)||houses.parts.has(object.id),shape=house?mapHouseShape(records,object.id,loadedAsset):null;
    // A window lies on its wall, which has cast the shadow already.
    if(house&&shape===null){retained.objects.set(object,{frameKey,casters:[]});continue;}
    for(const originalPlacement of prefab.placements){
      const mapAppearance=resolveObjectAppearance(originalPlacement,prefab.presentation,object.state);
      const placement=mapAppearance.placement;
      if(placement.layer==='ground')continue;
      // Luminous bodies must not terminate their own light seed.
      const binding=boundMapAppearance(registry,placement.assetName,placement.visual.name,object.state);
      const appearance=binding?.appearance;
      const explicitLighting=binding?.definition.components.lighting!==undefined||binding?.definition.components.overrides?.some(o=>o.lighting!==undefined)===true;
      const explicitOcclusion=explicitLighting||binding?.definition.components.collision?.occludesLight!==undefined;
      if(explicitLighting ? appearance?.lighting.castsShadow==='none'&&!appearance.lighting.occludesLight
        : appearance?.light != null && !appearance.lighting.occludesLight)continue;
      const asset=loadedAsset(placement.assetName);
      if(!asset)continue;
      const frame=visualFrame(asset,placement.visual,timeMs);
      if(!frame)continue;
      if(!explicitLighting&&nativeLavaLight(asset,frame,false)!==null)continue;
      const native=shape??createFrameLightOccluder(asset,frame,0,0);
      if(!native)continue;
      const delta=transformedDelta(placement.tileX,placement.tileY,prefab,object);
      const x=(object.tileX+delta.tileX)*16+8,y=(object.tileY+delta.tileY+1)*16;
      const rotate=(x:number,y:number,t:number):readonly[number,number]=>t===0?[x,y]:t===1?[-y,x]:t===2?[-x,-y]:[y,-x];
      const vector=(x:number,y:number):readonly[number,number]=>{
        const [px,py]=rotate(placement.flipX?-x:x,y,placement.quarterTurns),scale=(object.scale??1)*mapAppearance.scalePermille/1000;
        return rotate(px*(object.flipX?-scale:scale),py*scale,object.quarterTurns);
      };
      const [a,b]=vector(1,0),[c,d]=vector(0,1);
      const mask=mapShadowMaskCache.transform(native,{a,b,c,d},x,y);
      const level=sampler.elevationAtWorldFoot(terrain,x,y);
      visuals.push({placement,appearance,explicitOcclusion,x,y,mask,level,tie:authoredMapContentPainterTie(records,object.layer,'object',object.id,placement.id)});
    }
    // Contact allocation uses physical terrain planes, just like visible art.
    const collisionCells=mapObjectCollisionCells(records,object);
    const contacts=mapShadowContacts(collisionCells.map(cell=>({...cell,
      elevation:sampler.elevationAtWorldFoot(terrain,cell.tileX*16+8,(cell.tileY+1)*16)})),
    visuals.map(v=>({id:v.placement.id,tie:v.tie,footX:v.x,footY:v.y,elevation:v.level,left:v.mask.left,right:v.mask.left+v.mask.width})));
    for(const visual of visuals){
      const {x,y,mask,level,tie,placement}=visual;
      const contact=contacts.get(placement.id);
      const column=visual.appearance?.lighting.castsShadow==='column'&&contact?.rectangularBase!=null;
      const base=(column?contact!.rectangularBase:contact?.contact)??{left:x*FIXED_UNITS_PER_PIXEL,right:x*FIXED_UNITS_PER_PIXEL,top:y*FIXED_UNITS_PER_PIXEL,bottom:y*FIXED_UNITS_PER_PIXEL};
      const projection=sampler.projectedDepthAtFoot(terrain,x,y),sortElevation=sampler.projectedElevationAtFoot(terrain,x,y);
      const bridgePost = isCinderwakeBridgePost(records, placement.assetName, object.id, Math.floor(x / 16), Math.floor((y - 1) / 16));
      result.push({footX:x,footY:y-projection,elevationLayer:level,
        receiver:{...mask,top:mask.top-projection,elevationLayer:level},
        obstacle:{...base,top:base.top-projection*FIXED_UNITS_PER_PIXEL,bottom:base.bottom-projection*FIXED_UNITS_PER_PIXEL},
        contactEnabled:contact!==undefined,receiverFacing:'south',shadowMode:bridgePost||isFenceRunSouth(placement.assetName)?'none':visual.appearance?.lighting.castsShadow==='none'?'none':column?'column':'silhouette',
        occludesLocalLight:bridgePost?false:visual.explicitOcclusion?visual.appearance?.lighting.occludesLight??true:collisionCells.length>0,
        painterOrder:{footY:y-projection,depthOffset:sampler.projectedSortOffset(sortElevation),
          elevationLayer:Math.ceil(Math.max(0,sortElevation-.001)),depthPhase:'entity',tie}});
    }
    retained.objects.set(object,{frameKey,casters:result.slice(objectStart)});
  }
  return result;
}

/** A post of a white picket fence that goes on to the south (bit 4 of its number). Its shadow would fall on nothing but the next post
 * of the same fence, which turned every side of a fence grey beside its white front. It still stands in the way of lamp light. */
export const isFenceRunSouth=(assetName:string):boolean=>(Number(/^prop_cf_willow_boundary_picket_(\d+)$/u.exec(assetName)?.[1]??0)&4)!==0;

// A colour-only animation must not invalidate the whole window's lighting.
// Compare each frame with its animation's first frame once, using the same
// binary mask as the caster. Lava also depends on per-frame emissive spans.
let shadowFrameKeys = new WeakMap<LoadedAsset, Map<string, Map<AtlasFrame, string>>>();

function shadowFrameKey({ asset, visual }: AnimatedVisual, timeMs: number): string {
  const frame = visualFrame(asset, visual, timeMs);
  if (!frame) return 'missing';
  let animations = shadowFrameKeys.get(asset);
  if (!animations) shadowFrameKeys.set(asset, animations = new Map());
  let keys = animations.get(visual.name);
  if (!keys) animations.set(visual.name, keys = new Map());
  const cached = keys.get(frame);
  if (cached !== undefined) return cached;

  const first = asset.metadata.animations[visual.name]?.[0];
  let canonical = frame;
  if (first && first !== frame && first.width === frame.width && first.height === frame.height && !isLavaAsset(asset)) {
    const a = createFrameLightOccluder(asset, first, 0, 0);
    const b = createFrameLightOccluder(asset, frame, 0, 0);
    if (a && b && a.opaque.every((value, index) => value === b.opaque[index])) canonical = first;
  }
  const key = `${canonical.x},${canonical.y},${canonical.width},${canonical.height}`;
  keys.set(frame, key);
  return key;
}

/** Retained masks advance only when image availability or a selected animation
 * frame changes. The owning caller also keys record/terrain revisions. */
export function mapObjectLightFrameKey(records:MapObjectRecords|null,registry:ContentRegistry,timeMs:number):string{
  const parts=[String(mapObjectAssetReadinessRevision())];
  if(!records)return parts[0]!;
  for (const animation of mapLightingIndex(records, registry).animations) parts.push(shadowFrameKey(animation, timeMs));
  return parts.join(':');
}
