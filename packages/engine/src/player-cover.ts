import type { LoadedAsset } from '@orchard/ui';
import { selectAtlasFrame, type AtlasFrame } from '@orchard/ui';
import { createFrameLightOccluder } from './light-occlusion.js';
import type { WorldDepthItem } from './renderer.js';
import {
  createTerrainCutawayMask, drawWithTerrainCutaway, terrainCutawayOverlapsRect,
  type TerrainCutawayFocus, type TerrainCutawayMask,
} from './terrain-cutaway.js';

/** Height covers, it does not block: the player walks up to the foot of a tree or a house and may vanish behind it. So
 * whatever covers them opens in a small area round them, with the same dissolve that cliffs have (terrain-cutaway.ts).
 *
 * An item that can cover somebody names the picture it is drawn with (`cover`). Once a frame, on the sorted painter
 * queue, the share of the player's body under the opaque pixels of everything drawn later says how far the area opens.
 * Cliffs and painted ground open by themselves in `enqueueRaisedTerrainDepth`. */

/** The picture an item is drawn with, in the coordinates of its own `draw` (before the terrain projection). */
export interface ActorCover {
  readonly asset: LoadedAsset;
  readonly frame: AtlasFrame;
  readonly left: number;
  readonly top: number;
  readonly scale: number;
  readonly flipX?: boolean;
}

/** A finished picture of many things, such as a line of trees (wood-pictures.ts), where it is drawn on the ground as projected. */
export interface PaintedCover {
  readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
  readonly opaque: (x: number, y: number) => boolean;
  /** Draws it open: what touches the opening through the mask, and the rest as ever. Left out, the whole item goes through the mask. */
  readonly open?: (touches: (part: Rect) => boolean, masked: (draw: () => void) => void) => void;
}
type Rect = Parameters<typeof terrainCutawayOverlapsRect>[1];

/** Below the first share nothing opens: behind a barrel the head tells enough. */
export const OPEN_FROM = 0.45;
export const OPEN_FULLY = 0.7;
const FADE_MS = 200;
const BODY_HALF_WIDTH = 5, BODY_HEIGHT = 22;
const COLUMNS = 4, ROWS = 8, SAMPLES = COLUMNS * ROWS;

export function openShare(covered: number): number {
  const t = Math.max(0, Math.min(1, (covered - OPEN_FROM) / (OPEN_FULLY - OPEN_FROM)));
  return t * t * (3 - 2 * t);
}

/** A sprite drawn on its anchor, the way every world sprite is. */
export function spriteCover(asset: LoadedAsset | null | undefined, animation: string, frameIndex: number,
  worldX: number, worldFootY: number, scale = 1, flipX = false): ActorCover | undefined {
  const frame = asset === null || asset === undefined ? null : selectAtlasFrame(asset.metadata, animation, frameIndex);
  if (frame === null) return undefined;
  const anchorX = flipX ? frame.width - asset!.anchor[0] : asset!.anchor[0];
  return { asset: asset!, frame, left: worldX - anchorX * scale, top: worldFootY - asset!.anchor[1] * scale, scale, flipX };
}

const masks = new WeakMap<AtlasFrame, { readonly image: unknown; readonly revision: unknown; readonly opaque: Uint8Array | null }>();
/** Alpha of the native frame, read once. The lighting reads the same pixels through the same cache. */
function opaquePixels(asset: LoadedAsset, frame: AtlasFrame): Uint8Array | null {
  const known = masks.get(frame);
  if (known !== undefined && known.image === asset.image && known.revision === asset.atlasRevision) return known.opaque;
  const opaque = createFrameLightOccluder(asset, frame, 0, 0)?.opaque ?? null;
  masks.set(frame, { image: asset.image, revision: asset.atlasRevision, opaque });
  return opaque;
}

export interface CoverView {
  readonly context: CanvasRenderingContext2D;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly scale: number;
  readonly now: number;
  /** The player's queue name, `player:<identity>`. */
  readonly localTie: string;
}
export interface CoverReport { readonly tests: number; readonly opened: number }

const sampleX = new Float64Array(COLUMNS), sampleY = new Float64Array(ROWS), depth = new Uint8Array(SAMPLES);

/** Opens what covers the player. Changes the sorted queue in place, before it is drawn. */
export function openCoverRoundPlayer(items: WorldDepthItem[], view: CoverView): CoverReport {
  let at = items.length - 1;
  while (at >= 0 && (items[at]!.place === undefined || items[at]!.debugTie !== view.localTie)) at -= 1;
  if (at < 0) return { tests: 0, opened: 0 };
  const player = items[at]!, { x } = player.place!, foot = player.footY;
  const focus: TerrainCutawayFocus = { worldX: x, projectedFootY: foot, depth: player };
  for (let column = 0; column < COLUMNS; column += 1) sampleX[column] = x - BODY_HALF_WIDTH + (column + 0.5) * BODY_HALF_WIDTH * 2 / COLUMNS;
  for (let row = 0; row < ROWS; row += 1) sampleY[row] = foot - BODY_HEIGHT + (row + 0.5) * BODY_HEIGHT / ROWS;
  depth.fill(0);
  let tests = 0;
  // The area is wider than the body: whatever is above the player and reaches into it opens as well.
  const over: WorldDepthItem[] = [], painted = new Map<WorldDepthItem, PaintedCover>();
  for (let index = at + 1; index < items.length; index += 1) {
    const item = items[index]!;
    if (item.cover === undefined || item.place === undefined) continue;
    const cover = item.cover();
    if (cover === undefined) continue;
    if ('opaque' in cover) {
      if (!terrainCutawayOverlapsRect(focus, cover)) continue;
      tests += 1; over.push(item); painted.set(item, cover);
      for (let row = 0; row < ROWS; row += 1) for (let column = 0; column < COLUMNS; column += 1) if (cover.opaque(sampleX[column]!, sampleY[row]!)) depth[row * COLUMNS + column]! += 1;
      continue;
    }
    const { frame, scale, left } = cover, top = cover.top - item.place.projection;
    if (!terrainCutawayOverlapsRect(focus, { left, top, right: left + frame.width * scale, bottom: top + frame.height * scale })) continue;
    tests += 1; over.push(item);
    const opaque = opaquePixels(cover.asset, frame);
    for (let row = 0; row < ROWS; row += 1) {
      const v = Math.floor((sampleY[row]! - top) / scale);
      if (v < 0 || v >= frame.height) continue;
      for (let column = 0; column < COLUMNS; column += 1) {
        let u = Math.floor((sampleX[column]! - left) / scale);
        if (u < 0 || u >= frame.width) continue;
        if (cover.flipX) u = frame.width - 1 - u;
        if (opaque === null || opaque[v * frame.width + u] !== 0) depth[row * COLUMNS + column]! += 1;
      }
    }
  }
  let covered = 0, layers = 1;
  for (const deep of depth) if (deep > 0) { covered += 1; layers = Math.max(layers, deep); }
  // Eased in time, or a leafy edge would flicker as the player walks along it.
  const identity = player.sortIdentity!, target = openShare(covered / SAMPLES), before = identity.opened ?? 0;
  const step = identity.openedAt === undefined ? 1 : Math.max(0, view.now - identity.openedAt) / FADE_MS;
  const share = before + Math.max(-step, Math.min(step, target - before));
  identity.opened = share; identity.openedAt = view.now;
  if (share <= 0.01) return { tests, opened: 0 };
  let mask: TerrainCutawayMask | undefined;
  for (const item of over) {
    const { draw } = item, cover = painted.get(item);
    (item as { opened?: boolean }).opened = true;
    (item as { draw: () => void }).draw = () => {
      mask ??= createTerrainCutawayMask(view.context, { ...focus, visibility: share, layers }, view.cameraX, view.cameraY, view.scale);
      const masked = (part: () => void): void => { drawWithTerrainCutaway(view.context, mask!, part); };
      if (cover?.open === undefined) masked(draw); else cover.open(rect => terrainCutawayOverlapsRect(focus, rect), masked);
    };
  }
  return { tests, opened: over.length };
}
