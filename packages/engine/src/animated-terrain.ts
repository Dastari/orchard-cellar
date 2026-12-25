import { worldAssetFrameSource } from './world-asset-presentation.js';
import type { LoadedAsset } from '@orchard/ui';
import {
  animatedWaterRockAllowedAt,
  grassTuftAllowedAt,
  terrainBiomeAt,
  terrainDecorationHash,
  terrainElevationCacheRevision,
  waterfallTopLeftAt,
  waterfallUsesRaisedCompositionAt,
  type TerrainArray,
} from './terrain-sampling.js';
import { seaPictureRecord } from './ground-pictures.js';
import { terrainTileBounds } from './terrain-index.js';

export { waterfallUsesRaisedCompositionAt } from './terrain-sampling.js';

const TILE_SIZE_PIXELS = 16;
const ANIMATED_CHUNK_TILES = 16;
const CHUNK_KEY_BIAS = 0x100000;
const CHUNK_KEY_STRIDE = 0x200000;

function animatedChunkKey(chunkX: number, chunkY: number): number {
  return (chunkY + CHUNK_KEY_BIAS) * CHUNK_KEY_STRIDE + (chunkX + CHUNK_KEY_BIAS);
}

const enum AnimatedTileKind {
  Waterfall = 0,
  Ocean = 1,
  Rock = 2,
  Grass = 3,
}

interface AnimatedTileEntry {
  readonly kind: AnimatedTileKind;
  readonly tileX: number;
  readonly tileY: number;
  readonly noise: number;
}

interface AnimatedTerrainCache {
  readonly version: number;
  readonly revision: number;
  readonly chunks: Map<number, readonly AnimatedTileEntry[]>;
}

const animatedTerrainCaches = new WeakMap<TerrainArray, AnimatedTerrainCache>();

function animatedTerrainChunk(
  terrain: TerrainArray,
  cache: AnimatedTerrainCache,
  chunkX: number,
  chunkY: number,
  bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number },
): readonly AnimatedTileEntry[] {
  const key = animatedChunkKey(chunkX, chunkY);
  const existing = cache.chunks.get(key);
  if (existing !== undefined) return existing;
  const startX = Math.max(bounds.minX, chunkX * ANIMATED_CHUNK_TILES);
  const endX = Math.min(bounds.maxX, (chunkX + 1) * ANIMATED_CHUNK_TILES - 1);
  const startY = Math.max(bounds.minY, chunkY * ANIMATED_CHUNK_TILES);
  const endY = Math.min(bounds.maxY, (chunkY + 1) * ANIMATED_CHUNK_TILES - 1);
  const entries: AnimatedTileEntry[] = [];
  for (let tileY = startY; tileY <= endY; tileY += 1) {
    for (let tileX = startX; tileX <= endX; tileX += 1) {
      if (waterfallTopLeftAt(terrain, tileX, tileY)
        && !waterfallUsesRaisedCompositionAt(terrain, tileX, tileY)) {
        entries.push({ kind: AnimatedTileKind.Waterfall, tileX, tileY, noise: 0 });
        continue;
      }
      const waterNoise = terrainDecorationHash(tileX, tileY);
      if (waterNoise % 1_000 < 25 && oceanSurfaceAllowedAt(terrain, tileX, tileY)) {
        entries.push({ kind: AnimatedTileKind.Ocean, tileX, tileY, noise: waterNoise });
      }
      if (animatedWaterRockAllowedAt(terrain, tileX, tileY)) {
        entries.push({ kind: AnimatedTileKind.Rock, tileX, tileY, noise: waterNoise });
      }
      if (grassTuftAllowedAt(terrain, tileX, tileY)) {
        entries.push({ kind: AnimatedTileKind.Grass, tileX, tileY, noise: waterNoise });
      }
    }
  }
  cache.chunks.set(key, entries);
  return entries;
}

function animatedTerrainCacheFor(terrain: TerrainArray): AnimatedTerrainCache {
  const revision = terrainElevationCacheRevision(terrain);
  const cached = animatedTerrainCaches.get(terrain);
  if (cached !== undefined && cached.version === terrain.version && cached.revision === revision) {
    return cached;
  }
  const next: AnimatedTerrainCache = { version: terrain.version, revision, chunks: new Map() };
  animatedTerrainCaches.set(terrain, next);
  return next;
}

export interface AnimatedTerrainArt {
  readonly waterfallFlow: LoadedAsset;
  readonly waterRockFlow: LoadedAsset;
  readonly grassTuft: LoadedAsset;
  readonly oceanSurfaceDecorations: readonly LoadedAsset[];
}

export function oceanSurfaceAllowedAt(terrain: TerrainArray, tileX: number, tileY: number): boolean {
  for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      if (terrainBiomeAt(terrain, tileX + offsetX, tileY + offsetY) !== 'water') return false;
    }
  }
  return true;
}

export function loopingAnimationFrame(nowMs: number, fps: number, frameCount: number): number {
  if (frameCount <= 0) return 0;
  return Math.floor(Math.max(0, nowMs) * Math.max(0.01, fps) / 1_000) % frameCount;
}

export function windGrassFrame(
  nowMs: number,
  fps: number,
  frameCount: number,
  windStrength: number,
  windDirectionX: number,
  phase: number,
): number {
  if (frameCount <= 1 || windStrength < 0.3) return 0;
  const base = loopingAnimationFrame(nowMs, fps * (0.55 + windStrength * 1.1), frameCount);
  const phased = (base + phase) % frameCount;
  return windDirectionX < 0 ? frameCount - 1 - phased : phased;
}

function drawAnimationFrame(
  context: CanvasRenderingContext2D,
  asset: LoadedAsset,
  animation: string,
  frameIndex: number,
  tileX: number,
  tileY: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportScreenWidth: number,
  viewportScreenHeight: number,
): boolean {
  const frames = asset.metadata.animations[animation] ?? [];
  const selected = frames[frameIndex % Math.max(1, frames.length)];
  if (!selected) return false;
  const destX = Math.round((tileX * TILE_SIZE_PIXELS - cameraX) * scale);
  const destY = Math.round((tileY * TILE_SIZE_PIXELS - cameraY) * scale);
  const destWidth = selected.width * scale;
  const destHeight = selected.height * scale;
  if (destX + destWidth <= 0 || destX >= viewportScreenWidth
    || destY + destHeight <= 0 || destY >= viewportScreenHeight) {
    return false;
  }
  const frame = worldAssetFrameSource(context, asset, selected)!;
  context.drawImage(
    frame.image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    destX,
    destY,
    frame.width * scale,
    frame.height * scale,
  );
  return true;
}

/** Draws authored terrain animation above cached ground without rebuilding chunks. */
export function drawAnimatedTerrain(
  context: CanvasRenderingContext2D,
  art: AnimatedTerrainArt,
  terrain: TerrainArray,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
  nowMs = performance.now(),
  windStrength = 0,
  windDirectionX = 1,
  /** Tiles ("x:y") without tufts of grass: the ground of a farm that shows its small picture. `all`: a land whose painted ground has its own grass. */
  bare?: ReadonlySet<string> | 'all',
): number {
  // Clamped to the terrain's own tiles (a chunk render window's, S4c).
  const bounds = terrainTileBounds(terrain);
  const minimumTileX = Math.max(bounds.minX, Math.floor(cameraX / TILE_SIZE_PIXELS) - 3);
  const minimumTileY = Math.max(bounds.minY, Math.floor(cameraY / TILE_SIZE_PIXELS) - 5);
  const maximumTileX = Math.min(bounds.maxX, Math.ceil((cameraX + viewportWidth) / TILE_SIZE_PIXELS) + 3);
  const maximumTileY = Math.min(bounds.maxY, Math.ceil((cameraY + viewportHeight) / TILE_SIZE_PIXELS) + 5);
  if (minimumTileX > maximumTileX || minimumTileY > maximumTileY) return 0;
  const waterfallFrames = art.waterfallFlow.metadata.animations['flow'] ?? [];
  const waterfallFps = art.waterfallFlow.metadata.animationMeta?.['flow']?.fps ?? 8;
  const waterfallFrame = loopingAnimationFrame(nowMs, waterfallFps, waterfallFrames.length);
  const rockFrames = art.waterRockFlow.metadata.animations['flow'] ?? [];
  const rockFps = art.waterRockFlow.metadata.animationMeta?.['flow']?.fps ?? 8;
  const rockFrame = loopingAnimationFrame(nowMs, rockFps, rockFrames.length);
  const grassFrames = art.grassTuft.metadata.animations['base'] ?? [];
  const grassFps = art.grassTuft.metadata.animationMeta?.['base']?.fps ?? 8;
  const viewportScreenWidth = viewportWidth * scale;
  const viewportScreenHeight = viewportHeight * scale;
  const cache = animatedTerrainCacheFor(terrain);
  const startChunkX = Math.floor(minimumTileX / ANIMATED_CHUNK_TILES);
  const endChunkX = Math.floor(maximumTileX / ANIMATED_CHUNK_TILES);
  const startChunkY = Math.floor(minimumTileY / ANIMATED_CHUNK_TILES);
  const endChunkY = Math.floor(maximumTileY / ANIMATED_CHUNK_TILES);
  let draws = 0;

  for (let chunkY = startChunkY; chunkY <= endChunkY; chunkY += 1) {
    for (let chunkX = startChunkX; chunkX <= endChunkX; chunkX += 1) {
      const entries = animatedTerrainChunk(terrain, cache, chunkX, chunkY, bounds);
      // Over a painted sea run crests instead (sea-waves.ts).
      const paintedSea = seaPictureRecord(terrain, chunkX, chunkY) !== null;
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i]!;
        if (paintedSea && entry.kind === AnimatedTileKind.Ocean) continue;
        const { tileX, tileY } = entry;
        if (tileX < minimumTileX || tileX > maximumTileX || tileY < minimumTileY || tileY > maximumTileY) continue;
        if (entry.kind === AnimatedTileKind.Waterfall) {
          if (drawAnimationFrame(
            context, art.waterfallFlow, 'flow', waterfallFrame,
            tileX, tileY, cameraX, cameraY, scale, viewportScreenWidth, viewportScreenHeight,
          )) draws += 1;
        } else if (entry.kind === AnimatedTileKind.Ocean) {
          const surfaces = art.oceanSurfaceDecorations;
          const surface = surfaces[Math.floor(entry.noise / 1_000) % Math.max(1, surfaces.length)];
          if (surface !== undefined) {
            const surfaceFrames = surface.metadata.animations['sway'] ?? [];
            const surfaceFps = surface.metadata.animationMeta?.['sway']?.fps ?? 4;
            const surfaceFrame = loopingAnimationFrame(nowMs, surfaceFps, surfaceFrames.length)
              + Math.floor(entry.noise / 17) % Math.max(1, surfaceFrames.length);
            if (drawAnimationFrame(
              context, surface, 'sway', surfaceFrame,
              tileX, tileY, cameraX, cameraY, scale, viewportScreenWidth, viewportScreenHeight,
            )) draws += 1;
          }
        } else if (entry.kind === AnimatedTileKind.Rock) {
          const phase = (tileX * 3 + tileY * 5) % Math.max(1, rockFrames.length);
          if (drawAnimationFrame(
            context, art.waterRockFlow, 'flow', rockFrame + phase,
            tileX, tileY, cameraX, cameraY, scale, viewportScreenWidth, viewportScreenHeight,
          )) draws += 1;
        } else if (bare === undefined || (bare !== 'all' && (bare.size === 0 || !bare.has(`${tileX}:${tileY}`)))) {
          const phase = entry.noise % Math.max(1, grassFrames.length);
          const grassFrame = windGrassFrame(
            nowMs, grassFps, grassFrames.length, windStrength, windDirectionX, phase,
          );
          if (drawAnimationFrame(
            context, art.grassTuft, 'base', grassFrame,
            tileX, tileY, cameraX, cameraY, scale, viewportScreenWidth, viewportScreenHeight,
          )) draws += 1;
        }
      }
    }
  }
  return draws;
}
