import type { ActorCover, PaintedCover } from './player-cover.js';
import { comparePreparedWorldDepthItems, worldMapY, type WorldItemKind, type WorldItemIdentity } from './painter-depth.js';
import { beginWholePixels, disposeHudDisplayCaches, endWholePixels, hudDisplayCacheDiagnostics, setPixelTextDensity } from '@orchard/ui';
export { WorldItemKind, worldMapY } from './painter-depth.js';
import type { WorldScalePolicy } from './world-pass-present.js';
import { CanvasWorldPassBackend } from './world-pass-canvas.js';
import type { WorldPassBackend } from './world-pass-backend.js';
export { worldPresentLayout, type WorldScalePolicy } from './world-pass-present.js';
import { MIN_WORLD_ZOOM, canvasHostViewport } from './display.js';

export const MAX_WORLD_PASS_WIDTH = 4096;
export const MAX_WORLD_PASS_HEIGHT = 2304;
export const MAX_WORLD_ZOOM = 8;

export interface WorldPassLayout {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly zoom: number;
  readonly deviceZoom: number;
  readonly integerScale: number;
  readonly worldScale: WorldScalePolicy;
  readonly width: number;
  readonly height: number;
}

export interface WorldPassCapacity {
  readonly width: number;
  readonly height: number;
}

const WORLD_PASS_WIDTH_BUCKET = 256;
const WORLD_PASS_HEIGHT_BUCKET = 144;

/**
 * Grows the backing store in coarse buckets and never shrinks it during play.
 * The active source rectangle still follows the eased zoom exactly, but zoom
 * animation no longer reallocates a multi-megabyte canvas every frame.
 */
export function worldPassCapacity(
  requiredWidth: number,
  requiredHeight: number,
  currentWidth = 0,
  currentHeight = 0,
): WorldPassCapacity {
  const bucketedWidth = Math.ceil(Math.max(1, requiredWidth) / WORLD_PASS_WIDTH_BUCKET) * WORLD_PASS_WIDTH_BUCKET;
  const bucketedHeight = Math.ceil(Math.max(1, requiredHeight) / WORLD_PASS_HEIGHT_BUCKET) * WORLD_PASS_HEIGHT_BUCKET;
  return {
    width: Math.min(MAX_WORLD_PASS_WIDTH, Math.max(currentWidth, bucketedWidth)),
    height: Math.min(MAX_WORLD_PASS_HEIGHT, Math.max(currentHeight, bucketedHeight)),
  };
}

export function worldPassLayout(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  zoom: number,
  worldScale: WorldScalePolicy = 'native',
): WorldPassLayout {
  const safeWidth = Math.max(1, Math.floor(cssWidth));
  const safeHeight = Math.max(1, Math.floor(cssHeight));
  const safeDpr = Math.max(1, dpr);
  const safeZoom = Math.max(0.01, zoom);
  const deviceZoom = safeZoom * safeDpr;
  const preferredScale = worldScale === 'native' ? Math.max(1, Math.ceil(deviceZoom)) : worldScale === '2x' ? 2 : 1;
  // Fractional zoom/DPR thresholds can increase ceil(deviceZoom) by one and
  // make the logical pass wider than its capped backing canvas. Limit the
  // integer pass first so the active source rectangle is never clipped.
  const widthScaleLimit = Math.floor(MAX_WORLD_PASS_WIDTH * deviceZoom / (safeWidth * safeDpr));
  const heightScaleLimit = Math.floor(MAX_WORLD_PASS_HEIGHT * deviceZoom / (safeHeight * safeDpr));
  const integerScale = Math.max(1, Math.min(preferredScale, widthScaleLimit, heightScaleLimit));
  return {
    cssWidth: safeWidth,
    cssHeight: safeHeight,
    dpr: safeDpr,
    zoom: safeZoom,
    deviceZoom,
    integerScale,
    worldScale,
    width: Math.ceil(safeWidth * safeDpr * integerScale / deviceZoom),
    height: Math.ceil(safeHeight * safeDpr * integerScale / deviceZoom),
  };
}

export function minimumWorldZoom(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  worldPixels: number,
): number {
  // A finite zone may occupy less than the viewport. The renderer's memory
  // budget—not the map dimensions—sets the zoom-out floor; camera centering
  // exposes the remaining viewport as the out-of-world matte.
  void worldPixels;
  const viewMinimum = MIN_WORLD_ZOOM;
  let zoom = Math.ceil(viewMinimum * 1000) / 1000;
  while (zoom < MAX_WORLD_ZOOM) {
    const layout = worldPassLayout(cssWidth, cssHeight, dpr, zoom);
    if (layout.width <= MAX_WORLD_PASS_WIDTH && layout.height <= MAX_WORLD_PASS_HEIGHT) return zoom;
    zoom = Math.ceil((zoom + 0.001) * 1000) / 1000;
  }
  return MAX_WORLD_ZOOM;
}

export interface RenderFrame {
  readonly world: CanvasRenderingContext2D;
  readonly layout: WorldPassLayout;
}

/** Every non-ground world object supplies this foot/door-line depth. */
export interface WorldDepthItem {
  /** Projected screen-space foot/bottom line. Sorting what is actually drawn
   * prevents an unprojected cliff row from painting over an actor already
   * standing south of its visible wall. */
  readonly footY: number;
  /** Place from back to front on the map, in pixels, before heights lift the picture: the foot of whatever stands, and for ground
   * and rock the first row that may cover somebody. It decides first; see `worldMapY` for items without it. */
  readonly mapY?: number;
  /** Small logical-foot painter tie-break within one elevation/phase. */
  readonly depthOffset?: number;
  /** Integer terrain plane. It decides between items of one row of the map, and lifts items that do not name their row. */
  readonly elevationLayer?: number;
  /** Within one plane: surface, cliff boundary, then world entities. */
  readonly depthPhase?: 'surface' | 'boundary' | 'entity';
  /** Lies over everybody and opens round whoever is under it: crowns over a path, an arch, a gate. The sort does not read it. */
  readonly over?: boolean;
  /** Lies flat on the floor, as a rug or water does, and belongs to it. The sort does not read it. */
  readonly lies?: boolean;
  /** Legacy producers are normalized at the shared painter boundary. */
  readonly tie: string | number;
  readonly debugTie?: string;
  readonly kind?: WorldItemKind;
  readonly sortKey?: number;
  readonly sortRow?: number;
  readonly sortPlane?: number;
  readonly sortDepth?: number;
  readonly sortIdentity?: WorldItemIdentity;
  /** Optional screen-space test for the gameplay painter, after terrain
   * projection is known. Does not affect ordering or caster registration. */
  readonly visibleAtProjection?: (projection: number) => boolean;
  /** The picture this item can cover the player with; see player-cover.ts. */
  readonly cover?: (() => ActorCover | PaintedCover | undefined) | undefined;
  /** Where it stands and how far the terrain lifts it, set at the shared painter boundary. */
  readonly place?: { readonly x: number; readonly projection: number };
  /** This item has been opened round the player in this frame. */
  readonly opened?: boolean;
  readonly draw: () => void;
}

function depthPhaseOrder(phase: WorldDepthItem['depthPhase']): number {
  if (phase === 'surface') return 0;
  if (phase === 'boundary') return 1;
  return 2;
}

function terrainUnderlayOrder(phase: WorldDepthItem['depthPhase']): number {
  return phase === 'surface' ? 0 : 1;
}

export function sortWorldDepthItems<T extends Pick<
  WorldDepthItem,
  'footY' | 'mapY' | 'tie' | 'depthOffset' | 'elevationLayer' | 'depthPhase' | 'debugTie' | 'sortKey' | 'sortRow' | 'sortPlane' | 'sortDepth' | 'sortIdentity'
>>(
  items: readonly T[],
): T[] {
  const count = items.length;
  if (count <= 1) return [...items];
  if (count < 32) return [...items].sort(compareWorldDepthItems);
  let preparedCount = 0;
  for (let i = 0; i < count; i += 1) {
    if (items[i]!.sortKey !== undefined) preparedCount += 1;
  }
  if (preparedCount === count) return [...items].sort(comparePreparedWorldDepthItems);
  if (preparedCount > 0) return [...items].sort(compareWorldDepthItems);
  // Precompute the 4 numeric sort keys once in O(N) so the O(N log N) sort avoids
  // repeated helper calls and string phase checks on large zoomed-out queues.
  const rows = new Float64Array(count);
  const planes = new Float64Array(count);
  const depths = new Float64Array(count);
  const phases = new Uint8Array(count);
  const indices = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const item = items[i]!;
    const phase = item.depthPhase === 'surface' ? 0 : item.depthPhase === 'boundary' ? 1 : 2;
    rows[i] = worldMapY(item);
    planes[i] = (item.elevationLayer ?? 0) * 2 + (phase === 0 ? 0 : 1);
    depths[i] = item.footY + (item.depthOffset ?? 0);
    phases[i] = phase;
    indices[i] = i;
  }
  indices.sort((a, b) => (
    rows[a]! - rows[b]!
    || planes[a]! - planes[b]!
    || depths[a]! - depths[b]!
    || phases[a]! - phases[b]!
    || String(items[a]!.debugTie ?? items[a]!.tie).localeCompare(String(items[b]!.debugTie ?? items[b]!.tie))
  ));
  const result = new Array<T>(count);
  for (let i = 0; i < count; i += 1) result[i] = items[indices[i]!]!;
  return result;
}

/** Shared painter-order comparison for render effects that must determine
 * whether one drawable will actually cover another without maintaining a
 * second, subtly different depth implementation. */
export function compareWorldDepthItems<T extends Pick<
  WorldDepthItem,
  'footY' | 'mapY' | 'tie' | 'depthOffset' | 'elevationLayer' | 'depthPhase' | 'debugTie' | 'sortKey' | 'sortRow' | 'sortPlane' | 'sortDepth' | 'sortIdentity'
>>(
  left: T,
  right: T,
): number {
  if (left.sortKey !== undefined && right.sortKey !== undefined) {
    return comparePreparedWorldDepthItems(left, right);
  }
  // From back to front on the map: a tree before a cliff covers the cliff, and the hill covers whoever is behind it, however high it is.
  return worldMapY(left) - worldMapY(right)
    || (left.elevationLayer ?? 0) - (right.elevationLayer ?? 0)
    // Within one row the surface and the trim at the foot of a wall lie below whoever stands on them.
    || terrainUnderlayOrder(left.depthPhase) - terrainUnderlayOrder(right.depthPhase)
    || worldDepthY(left) - worldDepthY(right)
    || depthPhaseOrder(left.depthPhase) - depthPhaseOrder(right.depthPhase)
    || String(left.debugTie ?? left.tie).localeCompare(String(right.debugTie ?? right.tie));
}

export function worldDepthY(item: Pick<WorldDepthItem, 'footY' | 'depthOffset'>): number {
  return item.footY + (item.depthOffset ?? 0);
}

/** Interleaves an impact-depth layer (weather today) around every world drawable. */
export function drawWorldDepthQueue(
  items: readonly WorldDepthItem[],
  cameraY: number,
  scale: number,
  drawDepthRange: (minimumDepth: number, maximumDepth: number) => number,
): number {
  return drawSortedWorldDepthQueue(sortWorldDepthItems(items), cameraY, scale, drawDepthRange);
}

/** Draws an already sorted queue so instrumentation can own sort and draw as
 * disjoint stages without adding a second ordering implementation. */
export function drawSortedWorldDepthQueue(
  sortedItems: readonly WorldDepthItem[],
  cameraY: number,
  scale: number,
  drawDepthRange: (minimumDepth: number, maximumDepth: number) => number,
): number {
  let draws = 0;
  let previousDepth = Number.NEGATIVE_INFINITY;
  for (const item of sortedItems) {
    const depth = (worldDepthY(item) - cameraY) * scale;
    if (depth >= previousDepth) {
      draws += drawDepthRange(previousDepth, depth);
      previousDepth = depth;
    }
    item.draw();
  }
  return draws + drawDepthRange(previousDepth, Number.POSITIVE_INFINITY);
}

/** Owns display sizing and the only world-to-display composite. */
export class UnifiedRenderer {
  private readonly displayContext: CanvasRenderingContext2D;
  private backend: WorldPassBackend;
  beforeWorldFrame: (() => void) | undefined;
  afterWorldFrame: (() => void) | undefined;
  worldBackendFailure: ((error: unknown) => boolean) | undefined;
  private dprValue = 1;
  private cssWidthValue = 1;
  private cssHeightValue = 1;
  private frameLayout: WorldPassLayout | null = null;
  private worldPassInProgressValue = false;
  private worldScaleValue: WorldScalePolicy = 'native';

  constructor(readonly canvas: HTMLCanvasElement) {
    const displayContext = canvas.getContext('2d', { alpha: false });
    if (displayContext === null) throw new Error('Canvas 2D unavailable');
    this.displayContext = displayContext;
    this.backend = new CanvasWorldPassBackend();
    this.assertNearestNeighbour();
  }

  get cssWidth(): number { return this.cssWidthValue; }
  get cssHeight(): number { return this.cssHeightValue; }
  get dpr(): number { return this.dprValue; }
  get worldScale(): WorldScalePolicy { return this.worldScaleValue; }
  get activeWorldPixels(): number { return this.frameLayout === null ? 0 : this.frameLayout.width * this.frameLayout.height; }
  get presentBytes(): number { return this.backend.presentBytes; }
  get hudCacheDiagnostics(): ReturnType<typeof hudDisplayCacheDiagnostics> { return hudDisplayCacheDiagnostics(this.canvas); }
  setWorldScale(policy: WorldScalePolicy): void {
    if (policy === this.worldScaleValue) return;
    this.worldScaleValue = policy;
    this.reserveWorldPass();
  }
  get worldWidth(): number { return this.backend.width; }
  get worldHeight(): number { return this.backend.height; }
  get worldPassBackend(): WorldPassBackend['kind'] { return this.backend.kind; }
  get worldPassInProgress(): boolean { return this.worldPassInProgressValue; }

  /** The client calls this only at a frame boundary, or before restarting a
   * failed frame. A candidate must reserve successfully before replacing Canvas. */
  replaceWorldBackend(candidate: WorldPassBackend): Error | undefined {
    if (candidate === this.backend) return undefined;
    try { this.reserveBackend(candidate); }
    catch (error) { candidate.dispose(); throw error; }
    const previous = this.backend;
    this.backend = candidate; this.frameLayout = null; this.worldPassInProgressValue = false;
    let cleanupFailure: Error | undefined;
    try { previous.dispose(); }
    catch (error) { cleanupFailure = error instanceof Error ? error : new Error(String(error)); }
    this.assertNearestNeighbour();
    return cleanupFailure;
  }

  resize(cssWidth?: number, cssHeight?: number, dpr = devicePixelRatio): void {
    const hostViewport = canvasHostViewport(this.canvas);
    this.cssWidthValue = Math.max(1, Math.floor(cssWidth ?? hostViewport.width));
    this.cssHeightValue = Math.max(1, Math.floor(cssHeight ?? hostViewport.height));
    this.dprValue = Math.max(1, dpr);
    const backingWidth = Math.max(1, Math.round(this.cssWidthValue * this.dprValue));
    const backingHeight = Math.max(1, Math.round(this.cssHeightValue * this.dprValue));
    if (this.canvas.width !== backingWidth) this.canvas.width = backingWidth;
    if (this.canvas.height !== backingHeight) this.canvas.height = backingHeight;
    // Shown at exactly its own pixels: a size in between would make the browser stretch the picture.
    this.canvas.style.width = `${backingWidth / this.dprValue}px`;
    this.canvas.style.height = `${backingHeight / this.dprValue}px`;
    this.reserveWorldPass();
    this.assertNearestNeighbour();
  }

  minimumZoom(worldPixels: number): number {
    return minimumWorldZoom(this.cssWidthValue, this.cssHeightValue, this.dprValue, worldPixels);
  }

  beginWorld(zoom: number): RenderFrame {
    this.beforeWorldFrame?.();
    this.worldPassInProgressValue = true;
    const layout = worldPassLayout(this.cssWidthValue, this.cssHeightValue, this.dprValue, zoom, this.worldScaleValue);
    if (layout.width > this.backend.width || layout.height > this.backend.height) {
      throw new Error('world_pass_capacity_not_reserved');
    }
    this.backend.begin(layout);
    this.frameLayout = layout;
    return { world: this.backend.context, layout };
  }

  compositeWorld(): void {
    if (this.frameLayout === null) throw new Error('beginWorld must precede compositeWorld');
    this.backend.composite(this.displayContext, this.canvas.width, this.canvas.height);
    this.worldPassInProgressValue = false;
    this.afterWorldFrame?.();
  }

  /** Release all world/present surfaces when the owning client is disposed. */
  dispose(): void {
    this.beforeWorldFrame = undefined; this.afterWorldFrame = undefined; this.worldBackendFailure = undefined;
    try { disposeHudDisplayCaches(this.canvas); }
    finally {
      try { this.backend.dispose(); }
      finally { this.frameLayout = null; this.worldPassInProgressValue = false; }
    }
  }

  beginUi(uiScale: number): CanvasRenderingContext2D {
    setPixelTextDensity(uiScale, this.dprValue);
    this.displayContext.save();
    this.displayContext.setTransform(
      this.dprValue * uiScale,
      0,
      0,
      this.dprValue * uiScale,
      0,
      0,
    );
    this.displayContext.imageSmoothingEnabled = false;
    this.displayContext.globalCompositeOperation = 'source-over';
    this.displayContext.globalAlpha = 1;
    beginWholePixels(this.displayContext);
    return this.displayContext;
  }

  endUi(): void {
    endWholePixels(this.displayContext);
    this.displayContext.restore();
    this.displayContext.imageSmoothingEnabled = false;
  }

  private reserveWorldPass(): void {
    try { this.reserveBackend(this.backend); }
    catch (error) {
      if (this.backend.kind !== 'webgl2' || !this.worldBackendFailure?.(error)) throw error;
      this.reserveBackend(this.backend);
    }
  }

  private reserveBackend(backend: WorldPassBackend): void {
    // Fixed policies are largest at minimum zoom. Native's ceil(deviceZoom)
    // may approach dpr + 1/minZoom at a threshold; reserve that upper bound.
    const density = this.worldScaleValue === 'native' ? this.dprValue + 1 / MIN_WORLD_ZOOM
      : (this.worldScaleValue === '2x' ? 2 : 1) / MIN_WORLD_ZOOM;
    const capacity = worldPassCapacity(Math.ceil(this.cssWidthValue * density),
      Math.ceil(this.cssHeightValue * density), backend.width, backend.height);
    backend.reserve(capacity.width, capacity.height,
      this.worldScaleValue !== 'native' ? this.canvas.width : 0,
      this.worldScaleValue !== 'native' ? this.canvas.height : 0);
  }

  private assertNearestNeighbour(): void {
    this.displayContext.imageSmoothingEnabled = false;
    this.backend.context.imageSmoothingEnabled = false;
  }
}
