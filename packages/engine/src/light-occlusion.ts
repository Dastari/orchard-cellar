import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import type { CollisionObstacle } from '@orchard/sim';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { bakedShadowSelection, type AssetPresentation, type LoadedAsset } from '@orchard/ui';
import {
  LIGHT_CLIFF_FACE_BLOCKER,
  LIGHT_HARD_BLOCKER,
  LIGHT_OPEN,
  LIGHT_SOFT_ATTENUATOR,
  LIGHT_SPRITE_BLOCKER,
  LIGHT_TRUNK_BLOCKER,
} from './light-flood.js';
import { selectAtlasFrame, type AtlasFrame } from '@orchard/ui';
import { compareWorldDepthItems, type WorldDepthItem } from './renderer.js';
import {
  plateauLayerPlansAt,
  terrainBaseDatum,
  terrainMaximumElevation,
  terrainMinimumElevation,
  terrainProjectedDepthForElevation,
  terrainProjectionStyle,
} from './terrain-sampling.js';
import type { TerrainArray } from './terrain-array.js';

export interface LightSpriteOccluder {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly opaque: Uint8Array;
  /** Logical terrain plane occupied by this caster. Undefined preserves the
   * legacy plane-zero behaviour for flat/fixed spaces. */
  readonly elevationLayer?: number;
}

export interface LightTrunkOccluder {
  /** Ground-contact footprint used only by column casters. Silhouette casters
   * preserve the authored receiver shape instead. */
  readonly obstacle: CollisionObstacle;
  /** Elevated visible pixels owned by this caster. Its own umbra must never be
   * multiplied back over these pixels. */
  readonly receiver: LightSpriteOccluder | null;
  /** World-space painter depth. The lower foot owns overlapping sprite pixels,
   * matching the world depth queue. */
  readonly footY: number;
  /** Exact visible painter ordering, distinct from the physical shadow foot.
   * Producers should supply the same projected depth/plane/tie as their draw.
   * Older producers retain stable foot ordering until migrated. */
  readonly painterOrder?: Pick<WorldDepthItem,
    'footY' | 'mapY' | 'tie' | 'depthOffset' | 'elevationLayer' | 'depthPhase'>;
  /** Horizontal ground-contact point. Defaults to the collision footprint
   * centre, but authored sprites should provide their painter anchor. */
  readonly footX?: number;
  /** Visible face represented by the receiver artwork. South-facing sprites
   * reject direct light from behind while retaining ambient illumination. */
  readonly receiverFacing?: 'omnidirectional' | 'south';
  /** Silhouette casters retain their authored umbra. Column casters use only
   * the collision base for a long projected shadow. */
  readonly shadowMode?: 'column' | 'silhouette' | 'none';
  readonly occludesLocalLight?: boolean;
  readonly contactEnabled?: boolean;
  readonly elevationLayer?: number;
}

export interface LightOcclusionMap {
  readonly width: number;
  readonly height: number;
  /** World tile of the channels' top-left cell, copied from the terrain
   * window (absent means 0, 0). */
  readonly originX?: number;
  readonly originY?: number;
  readonly hardBlocked: Uint8Array;
  /** Authored south-facing wall artwork is both opaque and a visible receiver.
   * Contiguous face rows share the same surface instead of shadowing one
   * another from a light on the approach side. */
  readonly frontFaces: Uint8Array;
  readonly softObstacles: readonly CollisionObstacle[];
  readonly spriteOccluders: readonly LightSpriteOccluder[];
  readonly trunkOccluders: readonly LightTrunkOccluder[];
  /** Nested cliff faces in projected screen-world coordinates. Presence of
   * this channel replaces the old unprojected whole-tile terrain mask. */
  readonly terrainOccluders?: readonly LightSpriteOccluder[];
}

interface LightSpriteMask {
  readonly width: number;
  readonly height: number;
  readonly opaque: Uint8Array;
}

export function resetSpriteLightMasks(): void { spriteMaskCache.clear(); }

const spriteMaskCache = new Map<string, LightSpriteMask | null>();
const maskIdentities = new WeakMap<object, number>();
let maskIdentitySequence = 0;
function maskIdentity(object: object): number {
  let id = maskIdentities.get(object);
  if (id === undefined) { id = ++maskIdentitySequence; maskIdentities.set(object, id); }
  return id;
}

/** Reads the authored sprite alpha once and places that silhouette in world
 * space. Semi-transparent painted shadows are deliberately excluded. */
export function createSpriteLightOccluder(
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  worldX: number,
  worldY: number,
  presentation: AssetPresentation = 'omit-baked-shadow',
): LightSpriteOccluder | null {
  const frame = selectAtlasFrame(asset.metadata, animation, frameIndex);
  if (frame === null) return null;
  return createFrameLightOccluder(asset, frame, worldX, worldY, presentation);
}

/** Uses the exact selected native frame, including animated authored stamps. */
export function createFrameLightOccluder(
  asset: LoadedAsset, frame: AtlasFrame, worldX: number, worldY: number,
  presentation: AssetPresentation = 'omit-baked-shadow',
): LightSpriteOccluder | null {
  const key = `${maskIdentity(asset.image)}:${asset.bakedShadow ? maskIdentity(asset.bakedShadow) : 0}:${asset.atlasRevision}:${frame.x}:${frame.y}:${frame.width}:${frame.height}:${presentation}`;
  let mask = spriteMaskCache.get(key);
  if (mask === undefined) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = frame.width;
      canvas.height = frame.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context === null) return null;
      context.drawImage(
        asset.image, frame.x, frame.y, frame.width, frame.height,
        0, 0, frame.width, frame.height,
      );
      const source = context.getImageData(0, 0, frame.width, frame.height).data;
      const opaque = new Uint8Array(frame.width * frame.height);
      for (let index = 0; index < opaque.length; index += 1) {
        opaque[index] = (source[index * 4 + 3] ?? 0) >= 128 ? 1 : 0;
      }
      const selection = presentation === 'omit-baked-shadow' ? bakedShadowSelection(asset, frame) : undefined;
      if (selection !== undefined) for (let i = 0; i < selection.spans.length; i += 3) {
        const start = selection.spans[i]! * frame.width + selection.spans[i + 1]!;
        opaque.fill(0, start, start + selection.spans[i + 2]!);
      }
      mask = { width: frame.width, height: frame.height, opaque };
    } catch {
      mask = null;
    }
    spriteMaskCache.set(key, mask);
  }
  if (mask === null) return null;
  return {
    left: worldX - asset.anchor[0],
    top: worldY - asset.anchor[1],
    ...mask,
  };
}

const RIDGE = SURVIVAL_BIOMES.indexOf('ridge');

// Animation replaces a few frames at a time but generally preserves painter order.
// Remember only indices. A changed depth, tie or input order must still give the
// exact stable sort, since the index is also the light receiver's owner number.
const trunkOrder = new WeakMap<Uint8Array, number[]>();

function orderedTrunks(trunks: readonly LightTrunkOccluder[], terrain: PreparedLightTerrainOcclusion): LightTrunkOccluder[] {
  const compare = (i: number, j: number): number => {
    const a = trunks[i]!, b = trunks[j]!;
    return compareWorldDepthItems(a.painterOrder ?? { footY: a.footY, tie: '' },
      b.painterOrder ?? { footY: b.footY, tie: '' }) || i - j;
  };
  let order = trunkOrder.get(terrain.hardBlocked);
  if (order?.length !== trunks.length) {
    order = Array.from({ length: trunks.length }, (_, i) => i);
    trunkOrder.set(terrain.hardBlocked, order);
  }
  // The native sort is linear on an already ordered run and repairs local changes.
  return order.sort(compare).map(i => trunks[i]!);
}

/** Builds the durable part of the visible light classification when collision
 * changes. Water remains transparent; only structural terrain is hard. */
export function createLightOcclusionMap(
  terrain: TerrainArray,
  softObstacles: readonly CollisionObstacle[] = [],
  spriteOccluders: readonly LightSpriteOccluder[] = [],
  trunkOccluders: readonly LightTrunkOccluder[] = [],
  raisedTerrainAsset?: LoadedAsset,
  preparedTerrain?: PreparedLightTerrainOcclusion,
): LightOcclusionMap {
  const prepared = preparedTerrain ?? prepareLightTerrainOcclusion(terrain, raisedTerrainAsset);
  return {
    ...prepared,
    softObstacles,
    spriteOccluders,
    trunkOccluders: orderedTrunks(trunkOccluders, prepared),
  };
}

export type PreparedLightTerrainOcclusion = Omit<LightOcclusionMap,
  'softObstacles' | 'spriteOccluders' | 'trunkOccluders'>;

/**
 * Reuse of a previous preparation (static world S4f): when a chunk window moves,
 * most of its tiles, and every tile each of them reads, are unchanged.
 * `reusableRuns` is the caller's guarantee that the tiles it lists (half-open
 * world-tile x ranges on row `tileY`, within [minX, maxX)) have exactly the
 * classification and occluders they have in `prepared`, which must come from the
 * same raised-terrain asset (chunkWindowTileReuse proves it from the windows'
 * chunks with a read radius). Every other tile is prepared from scratch, so the
 * result is identical to a full preparation.
 */
export interface LightTerrainReuse {
  readonly prepared: PreparedLightTerrainOcclusion;
  readonly reusableRuns: (tileY: number, minX: number, maxX: number) => readonly (readonly [number, number])[];
}

/** Per-tile occluder offsets of a preparation (tile i owns occluders
 * [starts[i], starts[i + 1])), kept beside it so a later window can reuse them. */
const occluderStarts = new WeakMap<PreparedLightTerrainOcclusion, Uint32Array>();

/** Explicitly prepared static classification. Its owner must invalidate it
 * after terrain edits or an authored raised-terrain asset change. */
export function prepareLightTerrainOcclusion(
  terrain: TerrainArray,
  raisedTerrainAsset?: LoadedAsset,
  reuse?: LightTerrainReuse,
): PreparedLightTerrainOcclusion {
  const hardBlocked = new Uint8Array(terrain.width * terrain.height);
  const frontFaces = new Uint8Array(hardBlocked.length);
  const baseDatum = terrainBaseDatum(terrain);
  const traversalBlocksLight = terrainProjectionStyle(terrain) === 'interior';
  const hasContours = terrainMaximumElevation(terrain) > terrainMinimumElevation(terrain)
    || terrainMaximumElevation(terrain) !== baseDatum;
  const originX = terrain.originX ?? 0;
  const originY = terrain.originY ?? 0;
  // Tiles taken from the previous preparation (1), prepared here otherwise (0).
  const previous = reuse?.prepared;
  const previousStarts = previous === undefined ? undefined : occluderStarts.get(previous);
  const reuseUsable = previous !== undefined && (hasContours
    ? previous.terrainOccluders !== undefined && previousStarts !== undefined
    : previous.terrainOccluders === undefined);
  const reused = reuseUsable ? new Uint8Array(hardBlocked.length) : undefined;
  const previousOriginX = previous?.originX ?? 0, previousOriginY = previous?.originY ?? 0;
  if (reused !== undefined) {
    const minX = Math.max(originX, previousOriginX), maxX = Math.min(originX + terrain.width, previousOriginX + previous!.width);
    const minY = Math.max(originY, previousOriginY), maxY = Math.min(originY + terrain.height, previousOriginY + previous!.height);
    for (let tileY = minY; tileY < maxY && minX < maxX; tileY += 1) {
      for (const [runStart, runEnd] of reuse!.reusableRuns(tileY, minX, maxX)) {
        const start = Math.max(runStart, minX), end = Math.min(runEnd, maxX);
        if (start >= end) continue;
        const index = (tileY - originY) * terrain.width + start - originX;
        const from = (tileY - previousOriginY) * previous!.width + start - previousOriginX;
        hardBlocked.set(previous!.hardBlocked.subarray(from, from + end - start), index);
        frontFaces.set(previous!.frontFaces.subarray(from, from + end - start), index);
        reused.fill(1, index, index + end - start);
      }
    }
  }
  for (let index = 0; index < hardBlocked.length; index += 1) {
    if (reused !== undefined && reused[index] === 1) continue;
    const solid = traversalBlocksLight && (terrain.blocked[index] ?? 0) !== 0;
    if (solid) hardBlocked[index] = 1;
    // Interior rock cannot receive a front face. On classified terrain only
    // ridges block light or cast faces, so test the local biome byte once.
    if (solid || !hasContours) continue;
    const classified = terrain.raisedTerrainCollisionClassified === true;
    if (classified && terrain.biomes[index] !== RIDGE) continue;
    const plans = plateauLayerPlansAt(terrain, originX + index % terrain.width, originY + Math.floor(index / terrain.width));
    if (classified || plans.some(({ plan }) => plan.blocksLight)) hardBlocked[index] = 1;
    if (plans.some(({ plan }) => plan.faceLayers.some(face => face.direct && face.blocksLight))) frontFaces[index] = 1;
  }
  const terrainOccluders: LightSpriteOccluder[] | undefined =
    hasContours ? [] : undefined;
  const starts = terrainOccluders === undefined ? undefined : new Uint32Array(hardBlocked.length + 1);
  if (terrainOccluders !== undefined) {
    for (let index = 0; index < hardBlocked.length; index += 1) {
      starts![index] = terrainOccluders.length;
      if (frontFaces[index] !== 1) continue;
      const tileX = originX + index % terrain.width;
      const tileY = originY + Math.floor(index / terrain.width);
      if (reused !== undefined && reused[index] === 1) {
        // The previous preparation's occluders for this very tile, in order.
        const from = (tileY - previousOriginY) * previous!.width + tileX - previousOriginX;
        for (let occluder = previousStarts![from]!; occluder < previousStarts![from + 1]!; occluder += 1) {
          terrainOccluders.push(previous!.terrainOccluders![occluder]!);
        }
        continue;
      }
      for (const { contourLevel, plan } of plateauLayerPlansAt(terrain, tileX, tileY)) {
        const projection = terrainProjectedDepthForElevation(
          terrain,
          contourLevel,
        );
        for (const face of plan.faceLayers) {
          if (!face.direct || !face.blocksLight) continue;
          const authored = raisedTerrainAsset === undefined ? null : createSpriteLightOccluder(
            raisedTerrainAsset,
            'base',
            face.frame,
            tileX * 16 + 8,
            (tileY + 1) * 16 - 1 - projection,
          );
          terrainOccluders.push({
            ...(authored ?? {
              left: tileX * 16,
              top: tileY * 16 - projection,
              width: 16,
              height: 16,
              opaque: new Uint8Array(16 * 16).fill(1),
            }),
            elevationLayer: contourLevel - 1,
          });
        }
      }
    }
    starts![hardBlocked.length] = terrainOccluders.length;
  }
  const prepared: PreparedLightTerrainOcclusion = {
    width: terrain.width,
    height: terrain.height,
    ...(terrain.originX === undefined ? {} : { originX: terrain.originX }),
    ...(terrain.originY === undefined ? {} : { originY: terrain.originY }),
    hardBlocked,
    frontFaces,
    ...(terrainOccluders === undefined ? {} : { terrainOccluders }),
  };
  if (starts !== undefined) occluderStarts.set(prepared, starts);
  return prepared;
}

function rasterizeSpriteBlocker(
  target: Uint8Array,
  width: number,
  height: number,
  originPixelX: number,
  originPixelY: number,
  maxWorldX: number,
  maxWorldY: number,
  texelPixels: number,
  occluder: LightSpriteOccluder,
  blocker: number,
): void {
  if (occluder.left >= maxWorldX || occluder.left + occluder.width <= originPixelX
    || occluder.top >= maxWorldY || occluder.top + occluder.height <= originPixelY) return;
  const minX = Math.max(0, Math.floor((occluder.left - originPixelX) / texelPixels));
  const minY = Math.max(0, Math.floor((occluder.top - originPixelY) / texelPixels));
  const maxX = Math.min(width - 1, Math.ceil((occluder.left + occluder.width - originPixelX) / texelPixels) - 1);
  const maxY = Math.min(height - 1, Math.ceil((occluder.top + occluder.height - originPixelY) / texelPixels) - 1);
  if (minX > maxX || minY > maxY) return;
  const occWidth = occluder.width, occHeight = occluder.height, opaque = occluder.opaque;
  const occLeft = occluder.left, occTop = occluder.top;
  for (let y = minY; y <= maxY; y += 1) {
    const worldTop = originPixelY + y * texelPixels;
    const sourceTop = Math.max(0, Math.floor(worldTop - occTop));
    const sourceBottom = Math.min(occHeight, Math.ceil(worldTop + texelPixels - occTop));
    if (sourceTop >= sourceBottom) continue;
    const dstRow = y * width;
    for (let x = minX; x <= maxX; x += 1) {
      const worldLeft = originPixelX + x * texelPixels;
      const sourceLeft = Math.max(0, Math.floor(worldLeft - occLeft));
      const sourceRight = Math.min(occWidth, Math.ceil(worldLeft + texelPixels - occLeft));
      if (sourceLeft >= sourceRight) continue;
      let opaquePixels = 0;
      const sampledPixels = (sourceBottom - sourceTop) * (sourceRight - sourceLeft);
      for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
        const row = sourceY * occWidth;
        for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
          opaquePixels += opaque[row + sourceX]!;
        }
      }
      if (opaquePixels * 4 < sampledPixels) continue;
      const index = dstRow + x;
      if (blocker === LIGHT_SPRITE_BLOCKER
        && (target[index] === LIGHT_HARD_BLOCKER || target[index] === LIGHT_CLIFF_FACE_BLOCKER)) continue;
      target[index] = blocker;
    }
  }
}

/** Rasterizes tile blockers and fixed-point collision footprints into the
 * current lightmap window. The destination buffer is reused each frame. */
export function rasterizeLightOcclusion(
  target: Uint8Array,
  width: number,
  height: number,
  minTileX: number,
  minTileY: number,
  texelsPerTile: number,
  map: LightOcclusionMap | null,
  trunkOwners: Uint16Array | null = null,
  receiverOwners: Uint16Array | null = null,
  trunkCellIndices: Uint32Array | null = null,
  relitReceiverOwners: Uint16Array | null = null,
  elevationLayer = 0,
): number {
  target.fill(LIGHT_OPEN);
  trunkOwners?.fill(0);
  receiverOwners?.fill(0);
  relitReceiverOwners?.fill(0);
  let trunkCellCount = 0;
  if (map === null) return trunkCellCount;

  const tileWidth = Math.ceil(width / texelsPerTile);
  const tileHeight = Math.ceil(height / texelsPerTile);
  const mapOriginX = map.originX ?? 0;
  const mapOriginY = map.originY ?? 0;
  if (map.terrainOccluders === undefined) for (let localTileY = 0; localTileY < tileHeight; localTileY += 1) {
    const tileY = minTileY + localTileY;
    if (tileY < mapOriginY || tileY >= mapOriginY + map.height) continue;
    // Per-frame hot loop: the row base is hoisted instead of calling
    // terrainIndexAt per tile; the column test below completes the window check.
    const rowBase = (tileY - mapOriginY) * map.width - mapOriginX;
    for (let localTileX = 0; localTileX < tileWidth; localTileX += 1) {
      const tileX = minTileX + localTileX;
      const tileIndex = rowBase + tileX;
      if (tileX < mapOriginX || tileX >= mapOriginX + map.width || map.hardBlocked[tileIndex] !== 1) continue;
      const blocker = map.frontFaces[tileIndex] === 1
        ? LIGHT_CLIFF_FACE_BLOCKER
        : LIGHT_HARD_BLOCKER;
      const startX = localTileX * texelsPerTile;
      const startY = localTileY * texelsPerTile;
      for (let offsetY = 0; offsetY < texelsPerTile && startY + offsetY < height; offsetY += 1) {
        const row = (startY + offsetY) * width;
        for (let offsetX = 0; offsetX < texelsPerTile && startX + offsetX < width; offsetX += 1) {
          target[row + startX + offsetX] = blocker;
        }
      }
    }
  }

  const texelPixels = 16 / texelsPerTile;
  const originPixelX = minTileX * 16;
  const originPixelY = minTileY * 16;
  const maxWorldX = originPixelX + width * texelPixels;
  const maxWorldY = originPixelY + height * texelPixels;
  const terrainOccluders = map.terrainOccluders;
  if (terrainOccluders !== undefined) {
    for (let i = 0; i < terrainOccluders.length; i += 1) {
      const occluder = terrainOccluders[i]!;
      if ((occluder.elevationLayer ?? 0) !== elevationLayer) continue;
      rasterizeSpriteBlocker(
        target,
        width,
        height,
        originPixelX,
        originPixelY,
        maxWorldX,
        maxWorldY,
        texelPixels,
        occluder,
        LIGHT_CLIFF_FACE_BLOCKER,
      );
    }
  }
  const softObstacles = map.softObstacles;
  for (let i = 0; i < softObstacles.length; i += 1) {
    const obstacle = softObstacles[i]!;
    const left = obstacle.left / FIXED_UNITS_PER_PIXEL;
    const rightExclusive = (obstacle.right + 1) / FIXED_UNITS_PER_PIXEL;
    if (left >= maxWorldX || rightExclusive <= originPixelX) continue;
    const top = obstacle.top / FIXED_UNITS_PER_PIXEL;
    const bottomExclusive = (obstacle.bottom + 1) / FIXED_UNITS_PER_PIXEL;
    if (top >= maxWorldY || bottomExclusive <= originPixelY) continue;
    const minX = Math.max(0, Math.floor((left - originPixelX) / texelPixels));
    const minY = Math.max(0, Math.floor((top - originPixelY) / texelPixels));
    const maxX = Math.min(width - 1, Math.ceil((rightExclusive - originPixelX) / texelPixels) - 1);
    const maxY = Math.min(height - 1, Math.ceil((bottomExclusive - originPixelY) / texelPixels) - 1);
    if (minX > maxX || minY > maxY) continue;
    for (let y = minY; y <= maxY; y += 1) {
      const row = y * width;
      for (let x = minX; x <= maxX; x += 1) {
        const index = row + x;
        if (target[index] === LIGHT_OPEN) target[index] = LIGHT_SOFT_ATTENUATOR;
      }
    }
  }

  const spriteOccluders = map.spriteOccluders;
  for (let i = 0; i < spriteOccluders.length; i += 1) {
    const occluder = spriteOccluders[i]!;
    if ((occluder.elevationLayer ?? 0) !== elevationLayer) continue;
    rasterizeSpriteBlocker(
      target, width, height, originPixelX, originPixelY, maxWorldX, maxWorldY, texelPixels,
      occluder, LIGHT_SPRITE_BLOCKER,
    );
  }

  const trunkOccluders = map.trunkOccluders;
  for (let trunkIndex = 0; trunkIndex < trunkOccluders.length; trunkIndex += 1) {
    const trunk = trunkOccluders[trunkIndex]!;
    if (trunk.occludesLocalLight === false) continue;
    if ((trunk.elevationLayer ?? 0) !== elevationLayer) continue;
    const owner = trunkIndex + 1;
    if (owner > 0xffff) break;
    const receiver = trunk.receiver;
    if (trunk.shadowMode === 'silhouette' && receiver !== null) {
      if (receiver.left >= maxWorldX || receiver.left + receiver.width <= originPixelX
        || receiver.top >= maxWorldY || receiver.top + receiver.height <= originPixelY) continue;
      const receiverMinX = Math.max(0, Math.floor((receiver.left - originPixelX) / texelPixels));
      const receiverMinY = Math.max(0, Math.floor((receiver.top - originPixelY) / texelPixels));
      const receiverMaxX = Math.min(
        width - 1,
        Math.ceil((receiver.left + receiver.width - originPixelX) / texelPixels) - 1,
      );
      const receiverMaxY = Math.min(
        height - 1,
        Math.ceil((receiver.top + receiver.height - originPixelY) / texelPixels) - 1,
      );
      const recWidth = receiver.width, recHeight = receiver.height, recOpaque = receiver.opaque;
      const recLeft = receiver.left, recTop = receiver.top;
      for (let y = receiverMinY; y <= receiverMaxY; y += 1) {
        const worldTop = originPixelY + y * texelPixels;
        const sourceTop = Math.max(0, Math.floor(worldTop - recTop));
        const sourceBottom = Math.min(recHeight, Math.ceil(worldTop + texelPixels - recTop));
        if (sourceTop >= sourceBottom) continue;
        const dstRow = y * width;
        for (let x = receiverMinX; x <= receiverMaxX; x += 1) {
          const worldLeft = originPixelX + x * texelPixels;
          const sourceLeft = Math.max(0, Math.floor(worldLeft - recLeft));
          const sourceRight = Math.min(recWidth, Math.ceil(worldLeft + texelPixels - recLeft));
          if (sourceLeft >= sourceRight) continue;
          let opaquePixels = 0;
          const sampledPixels = (sourceBottom - sourceTop) * (sourceRight - sourceLeft);
          for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
            const row = sourceY * recWidth;
            for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
              opaquePixels += recOpaque[row + sourceX]!;
            }
          }
          if (opaquePixels * 4 < sampledPixels) continue;
          const index = dstRow + x;
          if (target[index] === LIGHT_HARD_BLOCKER) continue;
          if (target[index] !== LIGHT_SPRITE_BLOCKER && trunkCellIndices !== null
            && trunkCellCount < trunkCellIndices.length) {
            trunkCellIndices[trunkCellCount] = index;
            trunkCellCount += 1;
          }
          target[index] = LIGHT_SPRITE_BLOCKER;
          if (trunkOwners !== null) trunkOwners[index] = owner;
          if (receiverOwners !== null) receiverOwners[index] = owner;
          if (relitReceiverOwners !== null && opaquePixels === sampledPixels) {
            relitReceiverOwners[index] = owner;
          }
        }
      }
      continue;
    }
    const obstacle = trunk.obstacle;
    const left = obstacle.left / FIXED_UNITS_PER_PIXEL;
    const rightExclusive = (obstacle.right + 1) / FIXED_UNITS_PER_PIXEL;
    const top = obstacle.top / FIXED_UNITS_PER_PIXEL;
    const bottomExclusive = (obstacle.bottom + 1) / FIXED_UNITS_PER_PIXEL;
    if (left < maxWorldX && rightExclusive > originPixelX && top < maxWorldY && bottomExclusive > originPixelY) {
      const minX = Math.max(0, Math.floor((left - originPixelX) / texelPixels));
      const minY = Math.max(0, Math.floor((top - originPixelY) / texelPixels));
      const maxX = Math.min(width - 1, Math.ceil((rightExclusive - originPixelX) / texelPixels) - 1);
      const maxY = Math.min(height - 1, Math.ceil((bottomExclusive - originPixelY) / texelPixels) - 1);
      const blocker = trunk.shadowMode === 'column' ? LIGHT_SPRITE_BLOCKER : LIGHT_TRUNK_BLOCKER;
      for (let y = minY; y <= maxY; y += 1) {
        const dstRow = y * width;
        for (let x = minX; x <= maxX; x += 1) {
          const index = dstRow + x;
          if (target[index] === LIGHT_HARD_BLOCKER) continue;
          // Column casters still use the ordinary opaque visibility blocker: the
          // obstacle above is only the collision-width trunk base, and symmetric
          // shadowcasting fills the complete umbra between its boundary rays.
          // LIGHT_TRUNK_BLOCKER is the legacy ray-stamped fallback for callers
          // without an explicit shadow mode; routing columns through it produces
          // visibly hollow, parallel shadow lines at oblique light angles.
          if (target[index] === LIGHT_SPRITE_BLOCKER && blocker !== LIGHT_SPRITE_BLOCKER) continue;
          if (target[index] !== blocker && trunkCellIndices !== null
            && trunkCellCount < trunkCellIndices.length) {
            trunkCellIndices[trunkCellCount] = index;
            trunkCellCount += 1;
          }
          target[index] = blocker;
          if (trunkOwners !== null) trunkOwners[index] = owner;
        }
      }
    }
    if (receiver === null || receiverOwners === null) continue;
    if (receiver.left >= maxWorldX || receiver.left + receiver.width <= originPixelX
      || receiver.top >= maxWorldY || receiver.top + receiver.height <= originPixelY) continue;
    const receiverMinX = Math.max(0, Math.floor((receiver.left - originPixelX) / texelPixels));
    const receiverMinY = Math.max(0, Math.floor((receiver.top - originPixelY) / texelPixels));
    const receiverMaxX = Math.min(
      width - 1,
      Math.ceil((receiver.left + receiver.width - originPixelX) / texelPixels) - 1,
    );
    const receiverMaxY = Math.min(
      height - 1,
      Math.ceil((receiver.top + receiver.height - originPixelY) / texelPixels) - 1,
    );
    const recWidth = receiver.width, recHeight = receiver.height, recOpaque = receiver.opaque;
    const recLeft = receiver.left, recTop = receiver.top;
    for (let y = receiverMinY; y <= receiverMaxY; y += 1) {
      const worldTop = originPixelY + y * texelPixels;
      const sourceTop = Math.max(0, Math.floor(worldTop - recTop));
      const sourceBottom = Math.min(recHeight, Math.ceil(worldTop + texelPixels - recTop));
      if (sourceTop >= sourceBottom) continue;
      const dstRow = y * width;
      for (let x = receiverMinX; x <= receiverMaxX; x += 1) {
        const worldLeft = originPixelX + x * texelPixels;
        const sourceLeft = Math.max(0, Math.floor(worldLeft - recLeft));
        const sourceRight = Math.min(recWidth, Math.ceil(worldLeft + texelPixels - recLeft));
        if (sourceLeft >= sourceRight) continue;
        let opaquePixels = 0;
        const sampledPixels = (sourceBottom - sourceTop) * (sourceRight - sourceLeft);
        for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
          const row = sourceY * recWidth;
          for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
            opaquePixels += recOpaque[row + sourceX]!;
          }
        }
        const index = dstRow + x;
        if (opaquePixels * 4 >= sampledPixels) receiverOwners[index] = owner;
        if (relitReceiverOwners !== null && opaquePixels === sampledPixels) {
          relitReceiverOwners[index] = owner;
        }
      }
    }
  }
  return trunkCellCount;
}

export function buildLightOcclusionPrefix(
  target: Uint32Array,
  width: number,
  height: number,
  mask: Uint8Array,
): void {
  const stride = width + 1;
  if (target.length < stride * (height + 1)) return;
  target.fill(0, 0, stride);
  for (let y = 0; y < height; y += 1) {
    let rowCount = 0;
    const maskRow = y * width;
    const prevRow = y * stride;
    const currRow = prevRow + stride;
    target[currRow] = 0;
    for (let x = 0; x < width; x += 1) {
      if (mask[maskRow + x] !== LIGHT_OPEN) rowCount += 1;
      target[currRow + x + 1] = target[prevRow + x + 1]! + rowCount;
    }
  }
}
